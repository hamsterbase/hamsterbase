import type { LoroDoc } from 'loro-crdt';

import type { NamespaceSyncScope, PublishedItem } from '../namespace.js';
import type { ItemId } from '../shared.js';
import type { Logger } from '../shared.js';
import type { FullSyncProgress } from '../sync.js';

import type { CatalogEntryRecord } from './models/catalog.js';
import { CatalogDocument } from './models/catalog.js';
import type {
  HeadSyncResult,
} from './head-sync/index.js';
import { mergeHeads } from './head-sync/index.js';
import type { DocTarget } from './loro-docs.js';
import { createEmptyDoc } from './loro-docs.js';
import type {
  ItemSyncAck,
  LocalRepository,
} from './repositories/local.js';
import type { RemoteRepository } from './repositories/remote.js';
import type { HeadCandidate } from './repositories/index.js';
import type { MutableCounter, MutableProgress } from './sync-utils.js';
import {
  FullSyncProgressReporter,
  groupByItemPrefix,
  mapConcurrent,
} from './sync-utils.js';

interface ItemWork {
  readonly id: ItemId;
  /** 本地已有尚未由 Ack 确认的版本，需要保证 Counter 至少再通知一次。 */
  readonly notificationPending: boolean;
}

interface ItemHeadSyncResult extends PublishedItem {
  /** 对远端 repository 发起了新合并 Head 的幂等写入。 */
  readonly remoteWritten: boolean;
}

interface CatalogSyncState {
  readonly catalog: CatalogDocument;
  currentVersionHash: string | undefined;
  /** 已验证且内容已包含在 catalog.doc 中，仅在当前 full request 内复用。 */
  readonly incorporatedVersionHashes: Set<string>;
}

const ITEM_IO_CONCURRENCY = 10;
const CATALOG_IO_CONCURRENCY = 10;

function hasPendingNotification(
  candidates: readonly HeadCandidate[],
  ack: ItemSyncAck | undefined,
): boolean {
  return candidates.length > 0 && (
    candidates.length !== 1
    || ack === undefined
    || ack.itemVersionHash !== candidates[0]!.versionHash
  );
}

function candidatesHoldOnlyVersion(
  candidates: readonly HeadCandidate[],
  versionHash: string,
): boolean {
  return candidates.length > 0
    && candidates.every((candidate) => candidate.versionHash === versionHash);
}

function catalogAlreadyPublished(
  state: CatalogSyncState,
  localCandidates: readonly HeadCandidate[],
  remoteCandidates: readonly HeadCandidate[],
): boolean {
  const versionHash = state.currentVersionHash;
  return versionHash !== undefined
    && candidatesHoldOnlyVersion(localCandidates, versionHash)
    && candidatesHoldOnlyVersion(remoteCandidates, versionHash);
}

/** 每次 request 都独立执行，不保留任务或结果状态。 */
export class SyncEngine {
  constructor(
    private readonly namespace: string,
    private readonly repository: LocalRepository,
    private readonly remoteRepository: RemoteRepository,
    private readonly logger: Logger | undefined,
  ) {}

  request(scope?: NamespaceSyncScope): Promise<void> {
    const selected: NamespaceSyncScope = scope ?? { kind: 'full' };
    return Promise.resolve().then(async () => {
      if (selected.kind === 'full') {
        if (
          selected.ifEmpty === true
          && await this.repository.hasLocalMetadataHeads()
        ) {
          return;
        }
        await this.runFull(selected.onProgressChange);
      } else if (selected.kind === 'global') {
        await this.syncGlobal();
      } else {
        await this.syncItem(selected.id);
      }
    });
  }

  private syncRemote(
    target: DocTarget,
    doc: LoroDoc,
    localCandidates?: readonly HeadCandidate[],
    remoteCandidates?: readonly HeadCandidate[],
    incorporatedVersionHashes?: ReadonlySet<string>,
  ): Promise<HeadSyncResult> {
    return mergeHeads({
      target,
      doc,
      localRepository: this.repository,
      remoteRepository: this.remoteRepository,
      ...(localCandidates === undefined ? {} : { localCandidates }),
      ...(remoteCandidates === undefined ? {} : { remoteCandidates }),
      ...(incorporatedVersionHashes === undefined
        ? {}
        : { incorporatedVersionHashes }),
      logger: this.logger,
    });
  }

  private async runFull(
    onProgressChange: ((progress: FullSyncProgress) => void) | undefined,
  ): Promise<void> {
    const reporter = new FullSyncProgressReporter(
      onProgressChange,
      this.logger,
      this.namespace,
    );
    const { progress } = reporter;
    const emit = (): void => reporter.emit();
    reporter.emit();

    try {
      const catalogStates = await this.pullAllCatalogPrefixes(
        progress.catalogs,
        emit,
      );

      reporter.setPhase('item-scan');
      const work = await this.scanItemWork(catalogStates, progress, emit);

      reporter.setPhase('item-sync');
      const itemProgress = progress.items;
      itemProgress.total = work.length;
      emit();

      // 同一 prefix 共享一个短生命周期 Catalog；不同 prefix 有界并发。
      await mapConcurrent(
        groupByItemPrefix(work),
        ITEM_IO_CONCURRENCY,
        async (group) => {
          const first = group[0];
          if (first === undefined) {
            return;
          }
          const prefix = first.id.slice(0, 2);
          const state = catalogStates.get(prefix);
          if (state === undefined) {
            throw new Error(`catalog state missing (${prefix})`);
          }
          await this.syncFullItemGroup(group, state, itemProgress, emit);
        },
      );

      reporter.setPhase('catalog-push');
      await this.pushAllCatalogPrefixes(
        catalogStates,
        progress.catalogs,
        emit,
      );

      reporter.setPhase('global');
      progress.global.total = 1;
      emit();
      try {
        await this.syncGlobal();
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
      const syncError = error instanceof Error
        ? error
        : new Error(String(error), { cause: error });
      throw syncError;
    }
  }

  private async scanItemWork(
    catalogStates: ReadonlyMap<string, CatalogSyncState>,
    progress: MutableProgress,
    emit: () => void,
  ): Promise<readonly ItemWork[]> {
    const entriesById = new Map<string, CatalogEntryRecord>();
    for (const { catalog } of catalogStates.values()) {
      for (const entry of catalog.entries()) {
        entriesById.set(entry.id, entry);
      }
    }
    progress.scan.total = entriesById.size;
    emit();
    if (entriesById.size === 0) {
      return [];
    }

    let localItemIds: readonly ItemId[];
    try {
      localItemIds = await this.repository.listItemIds();
    } catch (error) {
      progress.scan.failed += 1;
      emit();
      throw error;
    }
    const entries = localItemIds.flatMap((id) => {
      const entry = entriesById.get(id);
      return entry === undefined ? [] : [entry];
    });
    progress.scan.succeeded += entriesById.size - entries.length;
    emit();

    const selected = await mapConcurrent(
      entries,
      ITEM_IO_CONCURRENCY,
      async (entry): Promise<ItemWork | undefined> => {
        try {
          const target: DocTarget = {
            kind: 'item',
            namespace: this.namespace,
            itemId: entry.id,
          };
          const [candidates, ack] = await Promise.all([
            this.repository.listHeads(target),
            this.repository.readItemSyncAck(entry.id),
          ]);

          // full sync 只收敛本地已经物化的 Item；冷 Item 由 getItem() 定向拉取。
          const notificationPending = hasPendingNotification(candidates, ack);
          const shouldSync = candidates.length > 0 && (
            notificationPending
            || ack?.counter !== entry.counter
          );
          progress.scan.succeeded += 1;
          if (shouldSync) {
            progress.scan.selected += 1;
          }
          emit();
          return shouldSync
            ? { id: entry.id, notificationPending }
            : undefined;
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
    progress: MutableCounter,
    emit: () => void,
  ): Promise<void> {
    const first = group[0];
    if (first === undefined) {
      return;
    }
    const prefix = first.id.slice(0, 2);
    const { catalog } = state;

    // Ack 是同步完成标记；整组开始前先失效，任一步失败都会令下轮重试。
    await Promise.all(
      group.map((item) => this.repository.deleteItemSyncAck(item.id)),
    );

    const completed: Array<{
      readonly id: ItemId;
      readonly versionHash: string;
    }> = [];
    let catalogChanged = false;
    try {
      for (const item of group) {
        const result = await this.syncItemHead(item.id);
        if (result === undefined) {
          if ((catalog.entry(item.id)?.counter ?? 0) > 0) {
            throw new Error(`published Item Head missing (${item.id})`);
          }
          continue;
        }
        if (
          (result.remoteWritten || item.notificationPending)
          && catalog.entry(item.id) !== undefined
        ) {
          catalog.increment(item.id);
          catalogChanged = true;
        }
        completed.push({ id: item.id, versionHash: result.versionHash });
      }

      if (catalogChanged) {
        const versionHash = await this.repository.persistCatalogHead(
          prefix,
          catalog.doc,
        );
        state.currentVersionHash = versionHash;
        state.incorporatedVersionHashes.add(versionHash);
      }
      await Promise.all(completed.map(({ id, versionHash }) => {
        const entry = catalog.entry(id);
        return entry === undefined
          ? Promise.resolve()
          : this.repository.persistItemSyncAck(id, {
              counter: entry.counter,
              itemVersionHash: versionHash,
            });
      }));
      progress.succeeded += group.length;
      emit();
    } catch (error) {
      progress.failed += group.length;
      emit();
      throw error;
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
    const prefixes = [...new Set([
      ...localGroups.keys(),
      ...remoteGroups.keys(),
    ])].sort();
    progress.total += prefixes.length;
    emit();
    const states = await mapConcurrent(
      prefixes,
      CATALOG_IO_CONCURRENCY,
      async (prefix): Promise<readonly [string, CatalogSyncState]> => {
        try {
          const state = await this.syncCatalogPrefix(
            prefix,
            localGroups.get(prefix) ?? [],
            remoteGroups.get(prefix) ?? [],
          );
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
    states: Map<string, CatalogSyncState>,
    progress: MutableCounter,
    emit: () => void,
  ): Promise<void> {
    const [localGroups, remoteGroups] = await Promise.all([
      this.repository.listCatalogHeadGroups(),
      this.remoteRepository.listCatalogHeadGroups(),
    ]);
    const prefixes = [...new Set([
      ...localGroups.keys(),
      ...remoteGroups.keys(),
    ])].sort();
    progress.total += prefixes.length;
    emit();
    await mapConcurrent(prefixes, CATALOG_IO_CONCURRENCY, async (prefix) => {
      try {
        const localCandidates = localGroups.get(prefix) ?? [];
        const remoteCandidates = remoteGroups.get(prefix) ?? [];
        const state = states.get(prefix);
        if (
          state === undefined
          || !catalogAlreadyPublished(
            state,
            localCandidates,
            remoteCandidates,
          )
        ) {
          const merged = await this.syncCatalogPrefix(
            prefix,
            localCandidates,
            remoteCandidates,
            state,
          );
          states.set(prefix, merged);
        }
        progress.succeeded += 1;
        emit();
      } catch (error) {
        progress.failed += 1;
        emit();
        throw error;
      }
    });
  }

  async syncCatalog(prefix: string): Promise<void> {
    await this.syncCatalogPrefixFresh(prefix);
  }

  private async syncCatalogPrefixFresh(
    prefix: string,
  ): Promise<CatalogDocument> {
    const target: DocTarget = {
      kind: 'catalog',
      namespace: this.namespace,
      prefix,
    };
    const [localCandidates, remoteCandidates] = await Promise.all([
      this.repository.listHeads(target),
      this.remoteRepository.listHeads(target),
    ]);
    return (await this.syncCatalogPrefix(
      prefix,
      localCandidates,
      remoteCandidates,
    )).catalog;
  }

  private async syncCatalogPrefix(
    prefix: string,
    localCandidates: readonly HeadCandidate[],
    remoteCandidates: readonly HeadCandidate[],
    previous?: CatalogSyncState,
  ): Promise<CatalogSyncState> {
    const target: DocTarget = {
      kind: 'catalog',
      namespace: this.namespace,
      prefix,
    };
    const catalog = previous?.catalog
      ?? new CatalogDocument(createEmptyDoc());
    const incorporatedVersionHashes = previous?.incorporatedVersionHashes
      ?? new Set<string>();
    const result = await this.syncRemote(
      target,
      catalog.doc,
      localCandidates,
      remoteCandidates,
      incorporatedVersionHashes,
    );
    if (result.versionHash !== undefined) {
      incorporatedVersionHashes.add(result.versionHash);
    }
    if (previous !== undefined) {
      previous.currentVersionHash = result.versionHash;
      return previous;
    }
    return {
      catalog,
      currentVersionHash: result.versionHash,
      incorporatedVersionHashes,
    };
  }

  private async syncGlobal(): Promise<void> {
    const target: DocTarget = {
      kind: 'global',
      namespace: this.namespace,
    };
    await this.syncRemote(
      target,
      createEmptyDoc(),
    );
  }

  async syncItem(id: ItemId): Promise<PublishedItem | null> {
    const target: DocTarget = {
      kind: 'item',
      namespace: this.namespace,
      itemId: id,
    };
    const [localCandidates, ack] = await Promise.all([
      this.repository.listHeads(target),
      this.repository.readItemSyncAck(id),
    ]);
    const notificationPending = hasPendingNotification(localCandidates, ack);
    await this.repository.deleteItemSyncAck(id);
    const prefix = id.slice(0, 2);
    let catalog: CatalogDocument;
    let confirmed: ItemHeadSyncResult;
    let remoteWritten: boolean;

    if (notificationPending) {
      // 本地已有待发布版本：先取得 Catalog 基线，再合并一次 Item。
      catalog = await this.syncCatalogPrefixFresh(prefix);
      const result = await this.syncItemHead(id);
      if (result === undefined) {
        return null;
      }
      confirmed = result;
      remoteWritten = result.remoteWritten;
    } else {
      // 冷读或原本已确认：先检查 Item，缺失和稳态都不读取 Catalog。
      const result = await this.syncItemHead(id);
      if (result === undefined) {
        return null;
      }
      if (
        !result.remoteWritten
        && ack !== undefined
        && ack.itemVersionHash === result.versionHash
      ) {
        await this.repository.persistItemSyncAck(id, ack);
        return { ...result, counter: ack.counter };
      }

      // 发现变化后，先取得 Catalog 基线，再确认正文。
      // 不能把后来读到的新 Counter 与第一次取得的旧 Item 版本配对。
      catalog = await this.syncCatalogPrefixFresh(prefix);
      const confirmation = await this.syncItemHead(id);
      if (confirmation === undefined) {
        throw new Error(`Item Head missing during confirmation (${id})`);
      }
      confirmed = confirmation;
      remoteWritten = result.remoteWritten || confirmation.remoteWritten;
    }

    const entryBeforeUpdate = catalog.entry(id);

    if (
      (remoteWritten || notificationPending)
      && entryBeforeUpdate !== undefined
    ) {
      catalog.increment(id);
      await this.repository.persistCatalogHead(prefix, catalog.doc);
    }
    const entry = catalog.entry(id);
    if (entry !== undefined) {
      await this.repository.persistItemSyncAck(id, {
        counter: entry.counter,
        itemVersionHash: confirmed.versionHash,
      });
    }
    // 后续合并到的 Counter 不能补进 Ack：它可能对应确认读取之后的新 Item。
    await this.syncCatalogPrefixFresh(prefix);
    return { ...confirmed, counter: entry?.counter };
  }

  /** 对单个 Item 执行本地+远端 Head 归并。 */
  private async syncItemHead(
    id: ItemId,
  ): Promise<ItemHeadSyncResult | undefined> {
    const target: DocTarget = {
      kind: 'item',
      namespace: this.namespace,
      itemId: id,
    };
    const doc = createEmptyDoc();
    const result = await this.syncRemote(target, doc);
    return result.versionHash === undefined
      ? undefined
      : {
          document: doc,
          versionHash: result.versionHash,
          remoteWritten: result.remoteWritten,
        };
  }

}
