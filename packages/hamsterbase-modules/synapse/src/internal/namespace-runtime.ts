import type { LoroDoc, VersionVector } from 'loro-crdt';

import type { AssetMeta, AssetRef, UploadAssetOptions } from '../assets.js';
import type {
  CatalogGroup,
  ItemSummary,
  Namespace,
  NamespaceSyncScope,
  VerifyUploadOptions,
} from '../namespace.js';
import type { ItemId } from '../shared.js';
import type { Logger } from '../shared.js';

import type { InlineBackfillCommit } from './inline-metadata.js';
import { encodedVersion, forkCommittedDocument, sameVersion } from './loro-docs.js';
import { type CatalogDocument, summaryContains } from './models/catalog.js';
import { LocalRepository } from './repositories/local.js';
import { RemoteRepository } from './repositories/remote.js';
import { assertItemId, parseItemSummary, parseNamespaceSyncScope } from './schemas.js';
import { verifyUpload } from './verify-upload.js';
import { hasPendingNotification, SyncEngine } from './sync-engine.js';
import { mapConcurrent } from './sync-utils.js';

const SUMMARY_BATCH_SIZE = 512;

function assertSummarySchemaVersion(version: number): void {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error('summarySchemaVersion must be a positive safe integer');
  }
}

interface SummaryRepair {
  readonly id: ItemId;
  readonly summary: ItemSummary;
  readonly version: string;
  readonly frontiers: ReturnType<LoroDoc['frontiers']>;
  readonly sameFields: boolean;
  readonly missing: boolean;
}

interface CatalogRepairs {
  readonly prefix: string;
  readonly catalog: CatalogDocument;
  readonly repairs: SummaryRepair[];
}

interface RepairedCatalog {
  readonly prefix: string;
  readonly before: VersionVector;
  readonly after: VersionVector;
  readonly fieldsChanged: boolean;
  readonly repairedMissingEntry: boolean;
}

export class NamespaceRuntime implements Namespace {
  private readonly repository: LocalRepository;
  private readonly engine: SyncEngine;
  private readonly repairing = new Map<string, Promise<readonly ItemId[]>>();
  // 升级后投影相同不会重写 Catalog。仅对同一投影、正文和已核实的字段复用这次检查。
  private readonly checked = new WeakMap<
    Parameters<Namespace['fixSummary']>[1],
    Map<string, string>
  >();

  constructor(
    private readonly namespace: string,
    localRepository: LocalRepository,
    private readonly remoteRepository: RemoteRepository,
    logger: Logger | undefined,
    private readonly verifyMarker: (strict?: boolean, onInline?: () => void) => Promise<void>,
    onMissingItem?: () => Promise<void>,
  ) {
    this.repository = localRepository;
    this.engine = new SyncEngine(
      namespace,
      localRepository,
      remoteRepository,
      logger,
      onMissingItem,
    );
  }

  // ------------------------------------------------------------ public API

  getGlobal(): Promise<LoroDoc> {
    return this.repository.loadLocalGlobal();
  }

  async saveGlobal(document: LoroDoc): Promise<void> {
    const owned = forkCommittedDocument(document);
    await this.repository.persistGlobalHead(owned);
  }

  async entry(id: ItemId, options?: { missingFrom: LoroDoc }) {
    assertItemId(id);
    const catalog = await this.repository.loadLocalCatalog(id.slice(0, 2));
    const entry = catalog.entry(id);
    if (!options) return entry;
    if (
      entry &&
      entry.counter > 0 &&
      catalog.matchesSummarySource(entry) &&
      catalog.compareSummarySource(id, options.missingFrom) === -1
    )
      return entry;
    return undefined;
  }

  entries(previous?: readonly CatalogGroup[]): Promise<readonly CatalogGroup[]> {
    return this.repository.catalogGroups(previous);
  }

  uploadAsset(
    bytes: Uint8Array,
    meta?: AssetMeta,
    options?: UploadAssetOptions,
  ): Promise<AssetRef> {
    return this.remoteRepository.uploadAsset(bytes, meta, options);
  }

  readAsset(ref: AssetRef): Promise<Uint8Array> {
    return this.remoteRepository.readAsset(ref, true);
  }

  readAssetChunk(chunk: AssetRef['chunks'][number]) {
    return this.remoteRepository.readAssetChunk(chunk);
  }

  prefetchAssets(refs: readonly AssetRef[]): Promise<void> {
    return this.remoteRepository.prefetchAssets(refs);
  }

  verifyAsset(ref: AssetRef, original?: Uint8Array, existingOnly?: boolean) {
    return this.remoteRepository.verifyAsset(ref, original, existingOnly);
  }

  copyAssetFrom(source: Namespace, ref: AssetRef) {
    return this.remoteRepository.copyAsset(ref, (chunk) => source.readAssetChunk(chunk));
  }

  async verifyUpload({ source, ...options }: VerifyUploadOptions) {
    if (source && !(source instanceof NamespaceRuntime))
      throw new Error('Unverifiable upload source');
    return verifyUpload(
      this.namespace,
      this.repository,
      this.remoteRepository,
      options,
      source && {
        namespace: source.namespace,
        local: source.repository,
        disk: source.remoteRepository,
        refresh: (id) => source.syncItem(id),
      },
    );
  }

  async replicaGeneration(
    mode: 'sync' | 'local' | 'remote',
    options?: Parameters<Namespace['replicaGeneration']>[1],
  ) {
    if (mode === 'local') return (await this.repository.replicaState()).generation;
    if (mode === 'remote') return this.remoteRepository.replicaGeneration(false);
    const recheck = options?.recover ? options.recheck : undefined;
    if (recheck) for (const id of recheck) assertItemId(id);
    let inlineMarker = false;
    const verify =
      options?.verify ??
      (() =>
        this.verifyMarker(false, () => {
          inlineMarker = true;
        }));
    const backfills: InlineBackfillCommit[] = [];
    const parallelVerify =
      this.remoteRepository.supportsBatchPrefetch &&
      (options?.verify === undefined || options.readOnlyVerify === true);
    let value: string | undefined;
    if (parallelVerify) {
      const [verified, peeked] = await Promise.allSettled([
        verify(),
        this.remoteRepository.peekReplicaGeneration(backfills),
      ]);
      if (verified.status === 'rejected') throw verified.reason;
      if (peeked.status === 'rejected') throw peeked.reason;
      value = peeked.value;
    } else {
      await verify();
    }
    if (value === undefined) {
      // 缺失时可能创建实例，不能凭内联标记授权写入，也不能回填预取到的旧版本。
      if (inlineMarker) {
        await this.verifyMarker(true);
        inlineMarker = false;
      }
      backfills.length = 0;
      value = await this.remoteRepository.replicaGeneration(true, backfills);
    }
    if (backfills.length > 0) {
      if (inlineMarker || options?.verify) await this.verifyMarker(true);
      for (const commit of backfills) commit();
    }
    const { generation: previous, pending } = await this.repository.replicaState();
    const changed = previous !== value;
    if (!changed && (!options?.recover || (!pending.length && !recheck?.size))) {
      this.engine.unrecovered = new Set(pending);
      return value;
    }
    const ids = changed
      ? await this.repository.listItemIds()
      : [...new Set([...pending, ...(recheck ?? [])])];
    // 恢复期间先作废旧进度，不提前确认新实例。中断后重开须重新扫描并补传其他条目和全局数据。
    if (changed && previous !== undefined && ids.length && options?.recover) {
      await this.repository.saveReplicaGeneration('recovering', []);
    }
    const results = await mapConcurrent(ids, options?.concurrency ?? 8, async (id) => {
      let recovered: void | false = undefined;
      if (options?.recover) {
        const target = { kind: 'item' as const, namespace: this.namespace, itemId: id };
        const heads = await this.remoteRepository.listHeads(target);
        // 旧版没有实例标识。若已确认的版本仍在远端，不必重新读取正文。
        if (previous === undefined && !recheck?.has(id) && heads.length === 1) {
          const ack = await this.repository.readItemSyncAck(id);
          if (ack && heads[0]!.versionHash === ack.itemVersionHash) return;
        }
        const document = await this.repository.loadLocalItem(id);
        if (document) {
          // 重建目标后别的设备可能已经替换附件。先只读合并当前发布的正文，再决定需要恢复哪些分块。
          if (heads.length) {
            const published = await this.remoteRepository.readPublished(target, heads);
            document.import(published.export({ mode: 'snapshot' }));
          }
          recovered = await options.recover(document, id);
        } else if (!changed) throw new Error('Missing item during recovery: ' + id);
      }
      await this.repository.deleteItemSyncAck(id);
      return recovered;
    });
    const remaining = ids.filter((_, index) => results[index] === false);
    this.engine.unrecovered = new Set(remaining);
    const samePending =
      remaining.length === pending.length && remaining.every((id, index) => id === pending[index]);
    if (changed || !samePending) {
      await this.repository.saveReplicaGeneration(value, remaining);
    }
    return value;
  }

  async hasItemSyncAck(id: ItemId) {
    assertItemId(id);
    return (await this.repository.readItemSyncAck(id)) !== undefined;
  }

  async pendingItemIds() {
    const ids = await this.repository.listItemIds();
    const pending = await mapConcurrent(ids, 8, async (id) => {
      const state = await this.repository.readItemSyncState(id);
      return hasPendingNotification(state.candidates, state.ack, state.pending);
    });
    return ids.filter((_, index) => pending[index]);
  }

  syncItem(id: ItemId) {
    assertItemId(id);
    return this.engine.syncItem(id);
  }

  async sync(scope?: NamespaceSyncScope): Promise<void> {
    await this.engine.request(scope === undefined ? undefined : parseNamespaceSyncScope(scope));
  }

  async fixSummary(
    summarySchemaVersion: number,
    projectSummary: Parameters<Namespace['fixSummary']>[1],
    id?: ItemId,
    guardRemoteWrite?: () => Promise<void>,
  ): Promise<readonly ItemId[]> {
    assertSummarySchemaVersion(summarySchemaVersion);
    if (id !== undefined) assertItemId(id);
    // 两个同分片的投影并发写目录时，双方都可能因对方的未发布修改而跳过上传。
    // 空键代表全量修复。定向修复只等待同一分片及此前的全量，正文和附件仍可并发传输。
    const prefix = id?.slice(0, 2) ?? '';
    const previous =
      id === undefined
        ? this.repairing.values()
        : [this.repairing.get(prefix), this.repairing.get('')];
    const task = Promise.allSettled(previous).then(() =>
      this.repairSummaries(summarySchemaVersion, projectSummary, id, guardRemoteWrite),
    );
    this.repairing.set(prefix, task);
    try {
      return await task;
    } finally {
      if (this.repairing.get(prefix) === task) this.repairing.delete(prefix);
    }
  }

  private async repairSummaries(
    summarySchemaVersion: number,
    projectSummary: Parameters<Namespace['fixSummary']>[1],
    id?: ItemId,
    guardRemoteWrite?: () => Promise<void>,
  ): Promise<readonly ItemId[]> {
    const ids = id === undefined ? await this.repository.listItemIds() : [id];
    let checked = this.checked.get(projectSummary);
    if (!checked) this.checked.set(projectSummary, (checked = new Map()));
    let group: CatalogRepairs | undefined;
    const failedIds: ItemId[] = [];
    const changed: RepairedCatalog[] = [];
    const flush = async () => {
      if (!group) return;
      const result = await this.persistSummaryRepairs(group, summarySchemaVersion);
      if (result) changed.push(result);
    };

    // 内存存储可能只产生微任务，长批次需要让出事件循环，才能回收已处理的 Loro 对象。
    // 提前安排下一轮，磁盘等异步存储可与这段等待重叠。
    let nextTurn: Promise<void> | undefined;
    let batch: Awaited<ReturnType<LocalRepository['listLocalItemHeads']>>[] = [];
    for (const [index, itemId] of ids.entries()) {
      if (index % SUMMARY_BATCH_SIZE === 0) {
        if (nextTurn) await nextTurn;
        if (index + SUMMARY_BATCH_SIZE < ids.length) {
          nextTurn = new Promise((resolve) => setTimeout(resolve, 0));
        }
        // 文件夹按批并行列举文件名，正文读取、投影和目录写入仍按分片有序执行。
        batch = await mapConcurrent(ids.slice(index, index + SUMMARY_BATCH_SIZE), 32, (item) =>
          this.repository.listLocalItemHeads(item),
        );
      }
      const candidates = batch[index % SUMMARY_BATCH_SIZE]!;
      if (candidates.length === 0) continue;
      const prefix = itemId.slice(0, 2);
      // 本地按 key 顺序列举，处理完一个分片即可释放其目录和待写入的摘要。
      if (group?.prefix !== prefix) {
        await flush();
        group = { prefix, catalog: await this.repository.loadLocalCatalog(prefix), repairs: [] };
      }
      let catalog = group.catalog;
      let current = catalog.entry(itemId);
      const fingerprint = current && catalog.verifiedSummaryHash(current);
      let fieldsVerified = fingerprint !== undefined;
      const checkKey =
        fieldsVerified &&
        current?.summaryVersion &&
        current.summarySchemaVersion !== undefined &&
        current.summarySchemaVersion < summarySchemaVersion
          ? [
              summarySchemaVersion,
              current.summarySchemaVersion,
              current.summaryVersion,
              fingerprint,
            ].join('/')
          : undefined;
      // 同一 Schema 约定各端投影规则和字段范围一致，fieldsHash 只校验目录字段。
      // 单 Head 命中时不读正文，同名文件损坏由 getItem() 等实际读取路径处理。
      // 多 Head 必须合并后才能确定实际版本。
      if (
        candidates.length === 1 &&
        current?.summaryVersion === candidates[0]!.versionHash &&
        fieldsVerified &&
        (current.summarySchemaVersion === summarySchemaVersion ||
          (checkKey !== undefined && checked.get(itemId) === checkKey))
      )
        continue;

      let head = await this.repository.loadLocalItemHead(itemId, candidates);
      if (head === undefined) continue;
      // 条目丢失但 Ack 仍在时，先恢复目录和正文，避免旧正文生成的摘要覆盖远端更新。
      if (current === undefined && (await this.repository.readItemSyncAck(itemId))) {
        await flush();
        if (id === undefined) await this.sync();
        else await this.engine.syncItem(itemId, { refreshCatalog: true, guardRemoteWrite });
        // 本次恢复已同步前面落盘的分片。
        changed.length = 0;
        catalog = await this.repository.loadLocalCatalog(prefix);
        group = { prefix, catalog, repairs: [] };
        current = catalog.entry(itemId);
        fieldsVerified = current !== undefined && catalog.matchesSummarySource(current);
        head = await this.repository.loadLocalItemHead(itemId);
        if (head === undefined) continue;
      }
      const { doc: document, versionHash: version } = head;
      const schema = current?.summarySchemaVersion ?? 0;
      if (schema > summarySchemaVersion) continue;
      if (
        current?.summaryVersion === version &&
        schema === summarySchemaVersion &&
        fieldsVerified
      ) {
        continue;
      }
      // 已有发布计数时，先确认本地正文已同步到该计数。
      if (current && current.summaryVersion !== version && current.counter > 0) {
        const ack = await this.repository.readItemSyncAck(itemId);
        if (ack?.itemVersionHash !== version || ack.counter < current.counter) continue;
      }
      // 即使首次发布尚未确认，新目录也可能先于新正文到达。
      const differentSource =
        current?.summaryVersion !== undefined && current.summaryVersion !== version;
      const sourceOrder = differentSource
        ? catalog.compareSummarySource(itemId, document)
        : undefined;
      if (sourceOrder === -1) continue;

      let summary: ItemSummary;
      try {
        const input = forkCommittedDocument(document);
        summary = parseItemSummary(await projectSummary(input));
        if (
          input.getUncommittedOpsAsJson() !== undefined ||
          !sameVersion(encodedVersion(input), encodedVersion(document))
        ) {
          throw new Error('projectSummary must not modify the document');
        }
      } catch {
        // 业务格式不兼容只隔离当前 Item，保留原摘要且不标记为已修复。
        failedIds.push(itemId);
        continue;
      }
      const sameFields = current !== undefined && summaryContains(current.summary, summary);
      if (sameFields && checkKey && current?.summaryVersion === version)
        checked.set(itemId, checkKey);
      else checked.delete(itemId);
      // 并发合并后字段可能不变。只有新正文包含原来源时才推进来源版本。
      if (sameFields && (differentSource ? sourceOrder !== 1 : fieldsVerified)) continue;

      // 只保留投影和版本，批量校验不持有已处理过的正文。
      group.repairs.push({
        id: itemId,
        summary,
        version,
        sameFields,
        missing: current === undefined,
        frontiers: document.frontiers(),
      });
    }
    await flush();
    if (changed.length > 0) {
      if (id === undefined && changed.some((group) => group.fieldsChanged)) {
        await this.sync();
      } else if (id !== undefined && changed.some((group) => group.repairedMissingEntry)) {
        await this.engine.syncItem(id, { guardRemoteWrite });
      } else {
        await this.engine.syncCatalogs(changed, guardRemoteWrite);
      }
    }
    return failedIds;
  }

  private async persistSummaryRepairs(
    group: CatalogRepairs,
    schemaVersion: number,
  ): Promise<RepairedCatalog | undefined> {
    const { prefix, catalog: original, repairs } = group;
    if (repairs.length === 0) return;
    // 投影回调和后续条目的检查都可能让出执行权。只在有修复时按分片复查目录版本。
    const catalog = await this.repository.loadLocalCatalog(prefix, original);
    const before = catalog.doc.version();
    let fieldsChanged = false;
    let repairedMissingEntry = false;
    for (const repair of repairs) {
      if (!catalog.sameEntry(repair.id, original)) continue;
      if (repair.missing) {
        await this.repository.deleteItemSyncAck(repair.id);
        repairedMissingEntry = true;
      }
      const updated = catalog.setSummary(
        repair.id,
        repair.summary,
        repair.version,
        schemaVersion,
        'projection',
        repair.frontiers,
      );
      if (updated && !repair.sameFields) fieldsChanged = true;
    }
    const after = catalog.doc.version();
    if (after.compare(before) === 0) return;
    await this.repository.persistCatalogHead(prefix, catalog.doc);
    return { prefix, before, after, fieldsChanged, repairedMissingEntry };
  }

  /**
   * 优先只读本地；本地没有可读 Head 时才执行该 Item 的定向同步。
   */
  private async loadItemWithFallback(
    id: ItemId,
    guardRemoteWrite?: () => Promise<void>,
  ): Promise<LoroDoc | undefined> {
    const local = await this.repository.loadLocalItem(id);
    if (local !== undefined) {
      return local;
    }

    return (await this.engine.syncItem(id, { guardRemoteWrite }))?.document;
  }

  async getLocalItem(id: ItemId): Promise<LoroDoc | null> {
    assertItemId(id);
    return (await this.repository.loadLocalItem(id)) ?? null;
  }

  async getItem(id: ItemId, guardRemoteWrite?: () => Promise<void>): Promise<LoroDoc | null> {
    assertItemId(id);
    return (await this.loadItemWithFallback(id, guardRemoteWrite)) ?? null;
  }

  async saveItem(
    id: ItemId,
    document: LoroDoc,
    summary: ItemSummary,
    summarySchemaVersion = 1,
  ): Promise<void> {
    assertItemId(id);
    assertSummarySchemaVersion(summarySchemaVersion);
    const ownedSummary = parseItemSummary(summary);
    const ownedDocument = forkCommittedDocument(document);
    const prefix = id.slice(0, 2);
    // Catalog 读取不依赖新的 Item Head；只把两次独立 I/O 的等待重叠起来，
    // Catalog 写入仍严格发生在 Item Head 成功持久化之后。
    const [catalog, itemVersion] = await Promise.all([
      this.repository.loadLocalCatalog(prefix),
      this.repository.persistItemHead(id, ownedDocument),
    ]);
    // 字段值及来源版本都相同时不产生新的 Catalog Head。
    if (
      catalog.setSummary(
        id,
        ownedSummary,
        itemVersion,
        summarySchemaVersion,
        'patch',
        ownedDocument.frontiers(),
      )
    ) {
      await this.repository.persistCatalogHead(prefix, catalog.doc);
    }
  }
}

export function getItemWithRemoteWriteGuard(
  ns: Namespace,
  id: ItemId,
  guardRemoteWrite?: () => Promise<void>,
): Promise<LoroDoc | null> {
  if (ns instanceof NamespaceRuntime) {
    return ns.getItem(id, guardRemoteWrite);
  }
  return ns.getItem(id);
}

export function fixSummaryWithRemoteWriteGuard(
  ns: Namespace,
  summarySchemaVersion: number,
  projectSummary: Parameters<Namespace['fixSummary']>[1],
  id: ItemId,
  guardRemoteWrite?: () => Promise<void>,
): Promise<readonly ItemId[]> {
  if (ns instanceof NamespaceRuntime) {
    return ns.fixSummary(summarySchemaVersion, projectSummary, id, guardRemoteWrite);
  }
  return ns.fixSummary(summarySchemaVersion, projectSummary, id);
}
