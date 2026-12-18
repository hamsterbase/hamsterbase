import type { VersionVector } from 'loro-crdt';
import type { NamespaceSyncScope, PublishedItem } from '../namespace.js';
import type { ItemId, Logger } from '../shared.js';
import type { FullSyncProgress } from '../sync.js';

import { CatalogDocument } from './models/catalog.js';
import type { MergeHeadsOptions } from './head-sync/index.js';
import { HeadCleanup, loadMergedHeads } from './head-sync/index.js';
import type { DocTarget } from './loro-docs.js';
import type { ItemSyncAck, LocalRepository } from './repositories/local.js';
import type { RemoteRepository } from './repositories/remote.js';
import type { HeadCandidate } from './repositories/index.js';
import type { MutableCounter, MutableProgress } from './sync-utils.js';
import { FullSyncProgressReporter, groupByItemPrefix, mapConcurrent } from './sync-utils.js';

interface ItemWork {
  readonly id: ItemId;
  /** 扫描时已存在及本请求实际尝试发布的版本，不包含其他请求后来写入的标记。 */
  readonly pending: Set<string>;
  /** 本地已有尚未由 Ack 确认的版本，需要保证 Counter 至少再通知一次。 */
  readonly notificationPending: boolean;
}

interface ItemHeadSyncResult extends PublishedItem {
  /** 对远端 repository 发起了新合并 Head 的幂等写入。 */
  readonly remoteWritten: boolean;
}

interface CatalogSyncState {
  readonly catalog: CatalogDocument;
  readonly pendingAcks: Array<{ id: ItemId; ack: ItemSyncAck; notified: string[] }>;
  currentVersionHash: string | undefined;
  /** 已验证且内容已包含在 catalog.doc 中，仅在当前 request 内复用。 */
  readonly incorporatedVersionHashes: Set<string>;
  readonly remoteHeadValidity: Map<string, boolean>;
}

const ITEM_IO_CONCURRENCY = 10;
const CATALOG_IO_CONCURRENCY = 10;

export function hasPendingNotification(
  candidates: readonly HeadCandidate[],
  ack: ItemSyncAck | undefined,
  pending: ReadonlySet<string>,
): boolean {
  return (
    pending.size > 0 ||
    (candidates.length > 0 &&
      (candidates.length !== 1 || ack?.itemVersionHash !== candidates[0]!.versionHash))
  );
}

function candidatesHoldOnlyVersion(
  candidates: readonly HeadCandidate[],
  versionHash: string,
): boolean {
  return (
    candidates.length > 0 && candidates.every((candidate) => candidate.versionHash === versionHash)
  );
}

function catalogAlreadyPublished(
  state: CatalogSyncState,
  localCandidates: readonly HeadCandidate[],
  remoteCandidates: readonly HeadCandidate[],
): boolean {
  const versionHash = state.currentVersionHash;
  return (
    versionHash !== undefined &&
    remoteCandidates.every(({ key }) => state.remoteHeadValidity.get(key) !== false) &&
    candidatesHoldOnlyVersion(localCandidates, versionHash) &&
    candidatesHoldOnlyVersion(remoteCandidates, versionHash)
  );
}

export class SyncEngine {
  unrecovered: ReadonlySet<ItemId> = new Set();

  constructor(
    private readonly namespace: string,
    private readonly repository: LocalRepository,
    private readonly remoteRepository: RemoteRepository,
    private readonly logger: Logger | undefined,
    private readonly onMissingItem?: () => Promise<void>,
  ) {}

  request(scope?: NamespaceSyncScope): Promise<void> {
    const selected: NamespaceSyncScope = scope ?? { kind: 'full' };
    return Promise.resolve().then(async () => {
      if (selected.kind === 'full') {
        if (selected.ifEmpty === true && (await this.repository.hasLocalMetadataHeads())) {
          return;
        }
        await this.runFull(selected.onProgressChange);
      } else if (selected.kind === 'global') {
        await this.syncGlobal();
      } else {
        const item = await this.syncItem(selected.id);
        if (!item && !this.unrecovered.has(selected.id)) {
          // 显式刷新时，缺失的正文可能只剩更新过的目录记录。普通 getItem 仍不额外读取目录。
          await this.syncCatalogPrefix(selected.id.slice(0, 2), undefined, {
            canPublish: () => false,
          });
        }
      }
    });
  }

  private syncRemote(
    options: Omit<MergeHeadsOptions, 'localRepository' | 'remoteRepository' | 'logger'>,
  ) {
    return loadMergedHeads({
      ...options,
      localRepository: this.repository,
      remoteRepository: this.remoteRepository,
      logger: this.logger,
    });
  }

  private async runFull(
    onProgressChange: ((progress: FullSyncProgress) => void) | undefined,
  ): Promise<void> {
    const reporter = new FullSyncProgressReporter(onProgressChange, this.logger, this.namespace);
    const { progress } = reporter;
    const emit = (): void => reporter.emit();
    reporter.emit();

    try {
      const catalogStates = await this.pullAllCatalogPrefixes(progress.catalogs, emit);

      reporter.setPhase('item-scan');
      const work = await this.scanItemWork(catalogStates, progress, emit);

      reporter.setPhase('item-sync');
      const itemProgress = progress.items;
      itemProgress.total = work.length;
      emit();

      const completed = new Set<string>();
      let itemFailure: Error | undefined;
      // 同一 prefix 共享一个短生命周期 Catalog；不同 prefix 有界并发。
      await mapConcurrent(groupByItemPrefix(work), ITEM_IO_CONCURRENCY, async (group) => {
        const first = group[0];
        if (first === undefined || itemFailure !== undefined) return;
        const prefix = first.id.slice(0, 2);
        const state = catalogStates.get(prefix);
        if (state === undefined) {
          throw new Error(`catalog state missing (${prefix})`);
        }
        try {
          await HeadCleanup.run((cleanup) => this.syncFullItemGroup(group, state, cleanup));
          completed.add(prefix);
          itemProgress.succeeded += group.length;
        } catch (error) {
          itemFailure ??=
            error instanceof Error ? error : new Error(String(error), { cause: error });
          itemProgress.failed += group.length;
        }
        emit();
      });

      // 一组失败时仍发布已完成组，避免每次重试都上传成功却始终无法被其他设备发现。
      if (itemFailure && completed.size === 0) throw itemFailure;
      reporter.setPhase('catalog-push');
      // 没有条目变更时，push 与 global 之间无远端写入；并发列举可与 catalog push 合批。
      const globalCandidatesPromise =
        !itemFailure && work.length === 0
          ? this.remoteRepository.listHeads({ kind: 'global', namespace: this.namespace }).then(
              (candidates) => ({ ok: true as const, candidates }),
              (error: unknown) => ({ ok: false as const, error }),
            )
          : undefined;
      await this.pushAllCatalogPrefixes(
        catalogStates,
        progress.catalogs,
        emit,
        itemFailure ? completed : undefined,
      );
      if (itemFailure) throw itemFailure;

      reporter.setPhase('global');
      progress.global.total = 1;
      emit();
      try {
        let preListedGlobal: HeadCandidate[] | undefined;
        if (globalCandidatesPromise) {
          const result = await globalCandidatesPromise;
          if (!result.ok) throw result.error;
          preListedGlobal = result.candidates;
        }
        await this.syncGlobal(preListedGlobal);
        progress.global.succeeded = 1;
        emit();
      } catch (error) {
        progress.global.failed = 1;
        emit();
        throw error;
      }

      reporter.setPhase('complete');
      emit();
    } catch (error) {
      const syncError = error instanceof Error ? error : new Error(String(error), { cause: error });
      throw syncError;
    }
  }

  private async scanItemWork(
    catalogStates: ReadonlyMap<string, CatalogSyncState>,
    progress: MutableProgress,
    emit: () => void,
  ): Promise<readonly ItemWork[]> {
    for (const { catalog } of catalogStates.values()) {
      progress.scan.total += catalog.size;
    }
    emit();
    if (progress.scan.total === 0) return [];

    let localItemIds: readonly ItemId[];
    try {
      localItemIds = await this.repository.listItemIds();
    } catch (error) {
      progress.scan.failed += 1;
      emit();
      throw error;
    }
    const entries = localItemIds.flatMap((id) => {
      if (this.unrecovered.has(id)) return [];
      const counter = catalogStates.get(id.slice(0, 2))?.catalog.counter(id);
      return counter === undefined ? [] : [{ id, counter }];
    });
    progress.scan.succeeded += progress.scan.total - entries.length;
    emit();

    const selected = await mapConcurrent(
      entries,
      ITEM_IO_CONCURRENCY,
      async (entry): Promise<ItemWork | undefined> => {
        try {
          const { candidates, ack, pending } = await this.repository.readItemSyncState(entry.id);

          // full sync 只收敛本地已经物化的 Item；冷 Item 由 getItem() 定向拉取。
          const notificationPending = hasPendingNotification(candidates, ack, pending);
          const shouldSync =
            candidates.length > 0 && (notificationPending || ack?.counter !== entry.counter);
          progress.scan.succeeded += 1;
          if (shouldSync) {
            progress.scan.selected += 1;
          }
          emit();
          return shouldSync ? { id: entry.id, notificationPending, pending } : undefined;
        } catch (error) {
          progress.scan.failed += 1;
          emit();
          throw error;
        }
      },
    );

    return selected.filter((item): item is ItemWork => item !== undefined);
  }

  private async syncFullItemGroup(
    group: readonly ItemWork[],
    state: CatalogSyncState,
    cleanup: HeadCleanup,
  ): Promise<void> {
    const first = group[0];
    if (first === undefined) {
      return;
    }
    const prefix = first.id.slice(0, 2);
    const { catalog } = state;

    let catalogChanged = false;
    // 清除 Ack 也属于分组工作。失败时等已发出的删除结束，避免晚到的删除覆盖重试结果。
    const deletions = await Promise.allSettled(
      group.map((item) => this.repository.deleteItemSyncAck(item.id)),
    );
    for (const deletion of deletions) {
      if (deletion.status === 'rejected') throw deletion.reason;
    }

    for (const item of group) {
      // 只让最后一个 Item 的清理与目录持久化重叠，分组内不积累删除任务。
      const result = await this.syncItemHead(
        item.id,
        item.pending,
        item === group.at(-1) ? cleanup : undefined,
      );
      let counter = catalog.counter(item.id);
      if (result === undefined) {
        if ((counter ?? 0) > 0) {
          throw new Error(`published Item Head missing (${item.id})`);
        }
        continue;
      }
      if (counter === undefined) continue;
      if (result.remoteWritten || item.notificationPending) {
        counter = catalog.increment(item.id);
        catalogChanged = true;
      }
      state.pendingAcks.push({
        id: item.id,
        ack: { counter, itemVersionHash: result.versionHash },
        notified: await this.repository.coveredNotifications(
          item.id,
          item.pending,
          result.versionHash,
          result.document,
        ),
      });
    }

    if (catalogChanged) {
      const versionHash = await this.repository.persistCatalogHead(prefix, catalog.doc);
      state.currentVersionHash = versionHash;
      state.incorporatedVersionHashes.add(versionHash);
    }
  }

  private async pullAllCatalogPrefixes(
    progress: MutableCounter,
    emit: () => void,
  ): Promise<Map<string, CatalogSyncState>> {
    const [localGroups, remoteGroups] = await Promise.all([
      this.repository.listCatalogHeadGroups(),
      this.remoteRepository.listCatalogHeadGroups(),
    ]);
    const prefixes = [...new Set([...localGroups.keys(), ...remoteGroups.keys()])].sort();
    progress.total += prefixes.length;
    emit();
    const states = await mapConcurrent(
      prefixes,
      CATALOG_IO_CONCURRENCY,
      async (prefix): Promise<readonly [string, CatalogSyncState]> => {
        try {
          const state = await this.syncCatalogPrefix(prefix, undefined, {
            localCandidates: localGroups.get(prefix) ?? [],
            remoteCandidates: remoteGroups.get(prefix) ?? [],
          });
          progress.succeeded += 1;
          emit();
          return [prefix, state];
        } catch (error) {
          progress.failed += 1;
          emit();
          throw error;
        }
      },
    );
    return new Map(states);
  }

  private async pushAllCatalogPrefixes(
    states: ReadonlyMap<string, CatalogSyncState>,
    progress: MutableCounter,
    emit: () => void,
    only?: ReadonlySet<string>,
  ): Promise<void> {
    const [localGroups, remoteGroups] = await Promise.all([
      this.repository.listCatalogHeadGroups(),
      this.remoteRepository.listCatalogHeadGroups(),
    ]);
    const prefixes = only
      ? [...only].sort()
      : [...new Set([...localGroups.keys(), ...remoteGroups.keys()])].sort();
    progress.total += prefixes.length;
    emit();
    await mapConcurrent(prefixes, CATALOG_IO_CONCURRENCY, async (prefix) => {
      try {
        const localCandidates = localGroups.get(prefix) ?? [];
        const remoteCandidates = remoteGroups.get(prefix) ?? [];
        const state = states.get(prefix);
        await HeadCleanup.run(async (pendingCleanup) => {
          if (!state || !catalogAlreadyPublished(state, localCandidates, remoteCandidates)) {
            await this.syncCatalogPrefix(prefix, state, {
              localCandidates,
              remoteCandidates,
              pendingCleanup,
            });
          }
          if (state?.currentVersionHash !== undefined) {
            await mapConcurrent(state.pendingAcks, ITEM_IO_CONCURRENCY, ({ id, ack, notified }) =>
              this.repository.persistItemSyncAck(id, ack, notified),
            );
          }
        });
        progress.succeeded += 1;
        emit();
      } catch (error) {
        progress.failed += 1;
        emit();
        throw error;
      }
    });
  }

  async syncCatalogs(
    repairs: readonly { prefix: string; before: VersionVector; after: VersionVector }[],
    guardRemoteWrite?: () => Promise<void>,
  ): Promise<void> {
    await mapConcurrent(repairs, CATALOG_IO_CONCURRENCY, async ({ prefix, before, after }) => {
      await this.syncCatalogPrefix(prefix, undefined, {
        // 目录整体上传。修复前的修改须已发布，修复后也不能混入并发保存的编辑。
        canPublish: (doc, local, remote) =>
          local.every((v) => (after.compare(v) ?? -1) >= 0) &&
          remote.some((v) => (v.compare(before) ?? -1) >= 0) &&
          !new CatalogDocument(doc).hasUnpublishedItems(),
        guardRemoteWrite,
      });
    });
  }

  private async syncCatalogPrefix(
    prefix: string,
    state?: CatalogSyncState,
    options?: Pick<
      MergeHeadsOptions,
      'localCandidates' | 'remoteCandidates' | 'pendingCleanup' | 'canPublish' | 'guardRemoteWrite'
    >,
  ): Promise<CatalogSyncState> {
    const incorporatedVersionHashes = state?.incorporatedVersionHashes ?? new Set<string>();
    const remoteHeadValidity = state?.remoteHeadValidity ?? new Map<string, boolean>();
    const { document, versionHash } = await this.syncRemote({
      target: { kind: 'catalog', namespace: this.namespace, prefix },
      doc: state?.catalog.doc,
      ...options,
      incorporatedVersionHashes,
      remoteHeadValidity,
    });
    if (!state) {
      return {
        catalog: new CatalogDocument(document),
        pendingAcks: [],
        currentVersionHash: versionHash,
        incorporatedVersionHashes,
        remoteHeadValidity,
      };
    }
    state.currentVersionHash = versionHash;
    return state;
  }

  private async syncGlobal(remoteCandidates?: readonly HeadCandidate[]): Promise<void> {
    const target: DocTarget = {
      kind: 'global',
      namespace: this.namespace,
    };
    await this.syncRemote({ target, remoteCandidates });
  }

  async syncItem(
    id: ItemId,
    options?: {
      readonly refreshCatalog?: boolean;
      readonly guardRemoteWrite?: () => Promise<void>;
    },
  ): Promise<PublishedItem | null> {
    return HeadCleanup.run((cleanup) =>
      this.syncItemAndCatalog(id, cleanup, options?.refreshCatalog, options?.guardRemoteWrite),
    );
  }

  private async syncItemAndCatalog(
    id: ItemId,
    pendingCleanup: HeadCleanup,
    refreshCatalog?: boolean,
    guardRemoteWrite?: () => Promise<void>,
  ): Promise<PublishedItem | null> {
    let { candidates, ack, pending } = await this.repository.readItemSyncState(id);
    // 复用此次定向同步本就需要的 LIST。正常编辑不应额外读取库标记和实例标识。
    let remoteCandidates: HeadCandidate[] | undefined;
    if (ack && this.onMissingItem) {
      remoteCandidates = await this.remoteRepository.listHeads({
        kind: 'item',
        namespace: this.namespace,
        itemId: id,
      });
      if (!remoteCandidates.length) {
        await this.onMissingItem();
        // 恢复可能清除了旧实例的确认，也可能合入新的本地正文。
        ({ candidates, ack, pending } = await this.repository.readItemSyncState(id));
        remoteCandidates = undefined;
      }
    }
    // 定向同步也可能刚通过 onMissingItem 发现库已重建。附件未恢复前不得发布缓存正文。
    if (this.unrecovered.has(id)) return null;
    const notificationPending = hasPendingNotification(candidates, ack, pending);
    await this.repository.deleteItemSyncAck(id);
    const prefix = id.slice(0, 2);
    let state =
      notificationPending || refreshCatalog
        ? await this.syncCatalogPrefix(prefix, undefined, { pendingCleanup, guardRemoteWrite })
        : undefined;
    const result = await this.syncItemHead(
      id,
      pending,
      pendingCleanup,
      remoteCandidates,
      guardRemoteWrite,
    );
    if (result === undefined) return null;
    if (
      state === undefined &&
      !result.remoteWritten &&
      ack?.itemVersionHash === result.versionHash
    ) {
      await this.repository.persistItemSyncAck(id, ack);
      return { ...result, counter: ack.counter };
    }

    let confirmed = result;
    if (state === undefined) {
      // 不能把后来读到的新 Counter 与第一次取得的旧 Item 版本配对。
      state = await this.syncCatalogPrefix(prefix, undefined, { guardRemoteWrite });
      await pendingCleanup.wait();
      const confirmation = await this.syncItemHead(
        id,
        pending,
        pendingCleanup,
        undefined,
        guardRemoteWrite,
      );
      if (confirmation === undefined) {
        throw new Error(`Item Head missing during confirmation (${id})`);
      }
      confirmed = confirmation;
    }

    const { catalog } = state;
    const publishing = notificationPending || result.remoteWritten || confirmed.remoteWritten;
    let counter = catalog.counter(id);
    if (publishing && counter !== undefined) {
      counter = catalog.increment(id);
      const hash = await this.repository.persistCatalogHead(prefix, catalog.doc);
      state.incorporatedVersionHashes.add(hash);
    }

    // 本机发布须等目录成功后再确认。纯拉取在确认后复查目录，新增的 Counter 留给下轮。
    // 再次列举同一分片前等完首轮清理。发布成功后，清理旧目录与写 Ack 相互独立。
    await pendingCleanup.wait();
    if (publishing)
      await this.syncCatalogPrefix(prefix, state, { pendingCleanup, guardRemoteWrite });
    if (counter !== undefined) {
      const notified = await this.repository.coveredNotifications(
        id,
        pending,
        confirmed.versionHash,
        confirmed.document,
      );
      await this.repository.persistItemSyncAck(
        id,
        {
          counter,
          itemVersionHash: confirmed.versionHash,
        },
        notified,
      );
    }
    if (!publishing) await this.syncCatalogPrefix(prefix, undefined, { guardRemoteWrite });
    return { ...confirmed, counter };
  }

  /** 对单个 Item 执行本地+远端 Head 归并。 */
  private async syncItemHead(
    id: ItemId,
    pending: Set<string>,
    pendingCleanup?: HeadCleanup,
    remoteCandidates?: readonly HeadCandidate[],
    guardRemoteWrite?: () => Promise<void>,
  ): Promise<ItemHeadSyncResult | undefined> {
    const target: DocTarget = {
      kind: 'item',
      namespace: this.namespace,
      itemId: id,
    };
    const result = await this.syncRemote({
      target,
      pendingCleanup,
      remoteCandidates,
      guardRemoteWrite,
      beforeRemoteWrite: async (head) => {
        await this.repository.markPendingNotification(id, head);
        pending.add(head.versionHash);
      },
    });
    return result.versionHash === undefined
      ? undefined
      : {
          document: result.document,
          versionHash: result.versionHash,
          remoteWritten: result.remoteWritten,
        };
  }
}
