import type { LoroDoc } from 'loro-crdt';
import pMap from 'p-map';
import type {
  AssetChunkRef,
  AssetMeta,
  AssetRef,
  CatalogEntry,
  LocalRecordStore,
  Namespace,
} from '../index.js';
import { MissingAssetChunkError, UnsupportedFormatError } from '../index.js';
import { assertItemId, itemIdSchema } from '../internal/schemas.js';
import {
  fixSummaryWithRemoteWriteGuard,
  getItemWithRemoteWriteGuard,
} from '../internal/namespace-runtime.js';
import {
  ItemUnavailableError,
  projectSummary,
  SummaryError,
  SynapseSync,
  type SyncDocuments,
} from '../sync/index.js';
import {
  copyAssets,
  mergedDocument,
  projectAssets,
  summaryProjection,
} from '../sync/projection.js';
import { CacheLimitError } from './cache.js';
import { AssetReader } from './asset-reader.js';
import { verifyFolderAssets, type AssetCache } from './assets.js';
import { Catalog, strictVerifyOf } from './catalog.js';
import { isStorageUnavailableError } from './errors.js';
import {
  ConnectionCheck,
  type DownloadQueue,
  OperationQueue,
  Operations,
  share,
} from './operations.js';
import { Events, onlyItemErrors, Scheduler, settle } from './scheduler.js';

export type ChangeEvent = (
  | { kind: 'items'; ids: readonly string[] }
  | { kind: 'global' }
  | { kind: 'full'; failedIds?: readonly string[] }
) & { source: 'local' | 'sync' };

export interface Entry extends CatalogEntry {
  readonly remoteOnly?: boolean;
}

export type ReadResult<T> =
  | { status: 'ready'; value: T }
  | { status: 'missing' }
  | { status: 'not-downloaded' };

export interface NamespaceOptions {
  /** 只改元数据时允许直接修改云端副本，不将关联文件复制到文件夹。 */
  readonly editRemoteOnly?: boolean;
  /** 连续修改按条目合并发布。手动同步会跳过等待时间。 */
  readonly publishDelay?: number;
  /** 限制频繁的前台刷新。手动、重连及失败后的同步始终执行。 */
  readonly minRefreshInterval?: number;
  /** 兼容已有副本的进度记录位置，默认按 namespace 隔离。 */
  readonly progressDirectory?: (target: string) => string;
}

export interface Replica {
  readonly catalog: Catalog;
  readonly sync: SynapseSync;
  readonly progress: LocalRecordStore;
  readonly generation: string | undefined;
  verify(mode?: 'write' | 'full'): Promise<void>;
}

export interface NamespaceContext {
  readonly signal: AbortSignal;
  readonly scheduler: Scheduler;
  canBackgroundDownload(name: string): boolean;
  requestSync(reuse: boolean): void;
  readonly batching: boolean;
  readonly readonly: boolean;
  readonly downloads: DownloadQueue;
  readonly concurrency: number;
}

/** 后台预取可能首次遇到坏正文。并发任务嵌套的 AggregateError 不能掩盖出错的条目。 */
function transferFailure(error: unknown, known?: Iterable<string>) {
  const ids = new Set(known);
  const other: unknown[] = [];
  const seen = new Set<AggregateError>();
  function collect(cause: unknown) {
    if (cause instanceof SummaryError) {
      for (const id of cause.ids) ids.add(id);
    } else if (cause instanceof AggregateError && cause.errors.length) {
      if (seen.has(cause)) return;
      seen.add(cause);
      cause.errors.forEach(collect);
    } else other.push(cause);
  }
  collect(error);
  const failed = [...ids];
  if (failed.length) other.unshift(new SummaryError(failed));
  return {
    failed,
    error: other.length === 1 ? other[0] : new AggregateError(other, String(other[0])),
  };
}

function recoveryIssues(summary: Set<string>, recovery: ReadonlyMap<string, Error>) {
  const unavailable: Error[] = [];
  for (const [id, error] of recovery) {
    if (error instanceof SummaryError) summary.add(id);
    else unavailable.push(error);
  }
  return { skipped: new Set([...summary, ...recovery.keys()]), unavailable };
}

interface Scan {
  projecting: boolean;
  projected: boolean;
  failed: Set<string>;
  repaired: Set<string>;
}

class RemoteGenerationChangedError extends Error {}

export class RuntimeNamespace {
  private readonly operations = new Operations();
  private readonly folderReads = new OperationQueue();
  private readonly events = new Events<ChangeEvent>();
  private readonly transfers = new Map<string, Promise<void>>();
  private readonly downloads = new Map<string, Promise<boolean>>();
  private readonly reader: AssetReader;
  private readonly coldReads = new Map<
    string,
    Promise<{ doc: LoroDoc | null; failure?: SummaryError }>
  >();
  private readonly pending = new Map<string, symbol>();
  private readonly readbackFailures = new WeakMap<Error, string>();
  private scan?: Scan;
  private lastRefresh?: number;
  private revision = 0;
  private scannedRevision?: number;
  private catalogReady = false;
  private replicaCatalogReady = false;
  private diskSync?: Promise<void>;
  private webGeneration?: string;
  private webVerified?: AbortSignal;
  private recoveryFailures: ReadonlyMap<string, Error>;
  private readonly checkingRemote = new ConnectionCheck();

  constructor(
    readonly name: string,
    private readonly schema: SyncDocuments,
    private readonly primary: Catalog,
    private readonly replica: Replica | undefined,
    private readonly context: NamespaceContext,
    private readonly folder: boolean,
    private readonly options: NamespaceOptions,
    private readonly cache?: AssetCache,
    private readonly cached?: Catalog,
    private readonly prepareStorage?: () => Promise<void>,
  ) {
    this.reader = new AssetReader(
      primary.ns,
      replica &&
        (async (ref) => {
          await replica.verify();
          await primary.ns.copyAssetFrom(replica.catalog.ns, ref);
        }),
    );
    this.recoveryFailures = (replica?.catalog ?? primary).recoveryFailures;
  }

  get summarySchemaVersion() {
    return this.schema.summarySchemaVersion;
  }

  private get ns() {
    return this.primary.ns;
  }
  private get scheduler() {
    return this.context.scheduler;
  }

  private async prepareRemote(mode?: 'full' | 'write') {
    const cache = this.cache;
    if (!cache) return;
    const { signal } = this.context;
    if (!mode && this.webVerified === signal && !this.checkingRemote.current) {
      if ((await cache.pendingChecks()).ids.size === 0) return;
    }
    const strict = mode === 'write' ? strictVerifyOf(this.prepareStorage) : undefined;
    let strictVerifiedInRun = false;
    await this.checkingRemote.run(signal, async () => {
      const previous = this.webGeneration ?? (await this.ns.replicaGeneration('local'));
      if (signal.aborted) throw signal.reason;
      this.webGeneration = undefined;
      this.webVerified = undefined;
      const checks = await cache.pendingChecks();
      this.webGeneration = await this.primary.prepareReplica(cache.namespace, {
        signal,
        verify: strict ?? this.prepareStorage,
        concurrency: this.context.concurrency,
        cacheOnly: true,
        recheck: checks.ids,
      });
      strictVerifiedInRun = !!strict;
      await checks.complete(this.recoveryFailures);
      if (!signal.aborted) this.webVerified = signal;
      // 定向请求也可能第一个发现资料库重建，不能等下一次轮询才发布其余命名空间。
      if (mode !== 'full' && previous !== undefined && previous !== this.webGeneration)
        this.context.requestSync(false);
    });
    // 写前校验可能复用了只看内联标记的全量同步。
    if (strict && !strictVerifiedInRun) await strict();
  }

  onChange(listener: (event: ChangeEvent) => void) {
    return this.events.subscribe(listener);
  }

  private changed(target: string, source: 'sync' | 'local') {
    this.events.emit(
      target === 'full' || target === 'global'
        ? { kind: target, source }
        : { kind: 'items', ids: [target], source },
    );
  }

  private scanned(failedIds: readonly string[]) {
    if (failedIds.length) {
      this.events.emit({ kind: 'full', source: 'sync', failedIds });
    } else this.changed('full', 'sync');
  }

  /** 两侧目录都完成投影前，不能把本轮未检查的条目当作已经修复。 */
  private pendingSummaries(failed: Iterable<string>) {
    const ids = new Set(failed);
    for (const { namespace, error } of this.scheduler.state.errors) {
      if (namespace !== this.name) continue;
      for (const id of transferFailure(error).failed) ids.add(id);
    }
    return [...ids];
  }

  entries(): Promise<Entry[]> {
    return this.operations.track(async () => {
      const catalog = this.replica?.catalog ?? this.cached;
      if (!catalog) return this.primary.entries();
      const [remote, local] = await Promise.all([catalog.entries(), this.primary.entries()]);
      const entries = new Map<string, Entry>();
      for (const entry of remote) entries.set(entry.id, { ...entry, remoteOnly: true });
      for (const entry of local) entries.set(entry.id, entry);
      return [...entries.values()];
    });
  }

  /** 恢复原件时可仅查询有发布计数、来源未合入正文且指纹有效的同 Schema 摘要。普通读取仍优先使用本地目录。 */
  entry(id: string, options?: { missingFrom: LoroDoc }): Promise<Entry | undefined> {
    return this.operations.track(async () => {
      if (options) {
        const catalog = this.replica?.catalog.ns ?? this.ns;
        const entry = await catalog.entry(id, options);
        return entry?.summarySchemaVersion === this.summarySchemaVersion ? entry : undefined;
      }
      const local = await this.ns.entry(id);
      if (local) return local;
      const remote = await (this.replica?.catalog ?? this.cached)?.ns.entry(id);
      return remote && { ...remote, remoteOnly: true };
    });
  }

  getLocal(id: string) {
    return this.operations.track(() => this.ns.getLocalItem(id));
  }

  /** 文件夹自身也是本机数据源。索引和批量查询不应穿透到第二个副本。 */
  getPrimary(id: string) {
    return this.operations.track(() => this.load(id, { primaryOnly: true }));
  }

  get(id: string) {
    return this.operations.track(() => this.load(id));
  }

  /** 读取正文和所需附件。允许仅靠清单展示的条目跳过远端副本下载。 */
  async read<T>(
    id: string,
    project: (doc: LoroDoc) => T | Promise<T>,
    fromEntry?: (entry: Entry) => T | undefined,
  ): Promise<ReadResult<T>> {
    try {
      if (this.folder && fromEntry) {
        const entry = await this.entry(id);
        if (entry?.remoteOnly) {
          const value = fromEntry(entry);
          if (value !== undefined) return { status: 'ready', value };
        }
      }
      const doc = await this.get(id);
      if (doc) {
        this.prefetchItemAssets(id, doc);
        return { status: 'ready', value: await project(doc) };
      }
      const entry = await this.entry(id);
      if (!entry) return { status: 'missing' };
      const value = fromEntry?.(entry);
      return value === undefined ? { status: 'not-downloaded' } : { status: 'ready', value };
    } catch (error) {
      if (
        isStorageUnavailableError(error) ||
        error instanceof MissingAssetChunkError ||
        error instanceof ItemUnavailableError
      )
        return { status: 'not-downloaded' };
      throw error;
    }
  }

  /** 只遍历主存储可见的正文，避免一次批量查询把整个远端副本下载到文件夹。 */
  async mapPrimary<T>(
    ids: readonly string[],
    project: (doc: LoroDoc, id: string) => T | undefined,
  ) {
    const changed = new Set<string>();
    try {
      const values = await pMap(
        ids,
        async (id) => {
          const doc = await this.operations
            .track(() => this.load(id, { primaryOnly: true, changed }))
            .catch((error: unknown) => {
              if (!this.folder && isStorageUnavailableError(error)) return null;
              throw error;
            });
          return doc ? project(doc, id) : undefined;
        },
        { concurrency: this.context.concurrency, stopOnError: false },
      );
      return values.filter((value) => value !== undefined);
    } catch (error) {
      throw error instanceof AggregateError ? transferFailure(error).error : error;
    } finally {
      // 批量索引触发的冷读只通知一次，避免列表订阅者为每个条目重新遍历全库。
      if (changed.size) {
        const updated = Array.from(new Set(ids.filter((id) => changed.has(id))));
        this.events.emit({ kind: 'items', source: 'sync', ids: updated });
      }
    }
  }

  private async load(
    id: string,
    options?: { primaryOnly?: boolean; changed?: Set<string>; prefetch?: boolean },
  ) {
    const local = await this.ns.getLocalItem(id);
    if (local) return local;
    // 主存储查询不能与按需从云端复制的请求混用。
    const key = this.replica && options?.primaryOnly ? 'primary/' + id : id;
    const { doc, failure } = await share(this.coldReads, key, async () => {
      const runColdLoad = async (
        allowSkipPrepare: boolean,
        retryAfterGenerationChange = false,
      ): Promise<{ doc: LoroDoc | null; failure?: SummaryError }> => {
        let guardRemoteWrite: (() => Promise<void>) | undefined;
        let guardError: unknown;
        let hasGuardError = false;
        if (this.cache) {
          const { signal } = this.context;
          if (
            allowSkipPrepare &&
            this.webVerified === signal &&
            this.webGeneration !== undefined &&
            !this.checkingRemote.current &&
            (await this.cache.pendingChecks()).ids.size === 0
          ) {
            const expectedGeneration = this.webGeneration;
            let guardCheck: Promise<void> | undefined;
            guardRemoteWrite = () => {
              guardCheck ??= (async () => {
                try {
                  await this.prepareRemote('write');
                } catch (error) {
                  guardError = error;
                  hasGuardError = true;
                  throw error;
                }
                if (this.webGeneration !== expectedGeneration) {
                  throw new RemoteGenerationChangedError();
                }
              })();
              return guardCheck;
            };
          } else {
            await this.prepareRemote('write');
          }
        }
        let item: LoroDoc | null;
        try {
          item = retryAfterGenerationChange
            ? ((await this.ns.syncItem(id))?.document ?? null)
            : guardRemoteWrite
              ? await getItemWithRemoteWriteGuard(this.ns, id, guardRemoteWrite)
              : await this.ns.getItem(id);
        } catch (error) {
          if (error instanceof RemoteGenerationChangedError) throw error;
          if (hasGuardError && error === guardError) {
            if (await this.ns.getLocalItem(id)) {
              this.scheduler.reportFailure(this.work(id), error);
            }
            throw error;
          }
          // Web 首次合并多个 Head 时会先落盘，再发布正文和目录。写回失败不影响已校验的正文。
          if (!this.cache || error instanceof UnsupportedFormatError) throw error;
          item = await this.ns.getLocalItem(id);
          if (!item) throw error;
          this.scheduler.reportFailure(this.work(id), error);
          if (options?.changed) options.changed.add(id);
          else this.changed(id, 'sync');
          return { doc: item };
        }
        if (item && !this.context.readonly) {
          try {
            if (guardRemoteWrite) {
              const failures = await fixSummaryWithRemoteWriteGuard(
                this.ns,
                this.schema.summarySchemaVersion,
                summaryProjection(this.schema),
                id,
                guardRemoteWrite,
              );
              if (failures.length) throw new SummaryError(failures);
            } else {
              await this.primary.repair(id);
            }
          } catch (error) {
            if (error instanceof RemoteGenerationChangedError) throw error;
            if (hasGuardError && error === guardError) {
              this.scheduler.reportFailure(this.work('full'), error);
              throw error;
            }
            if (error instanceof SummaryError) return { doc: item, failure: error };
            // 已取得的正文可以先读。分片可能已在本地修好，下一次全量同步才能继续写回。
            this.scheduler.reportFailure(this.work('full'), error);
          }
          if (options?.changed) options.changed.add(id);
          else this.changed(id, 'sync');
        }
        if (!item && !options?.primaryOnly && this.replica) {
          try {
            await this.transfer(id);
            this.changed(id, 'sync');
          } catch (error) {
            if (error instanceof ItemUnavailableError) return { doc: null };
            throw error;
          }
          item = await this.ns.getItem(id);
        }
        return { doc: item };
      };

      try {
        return await runColdLoad(true);
      } catch (error) {
        if (error instanceof RemoteGenerationChangedError) {
          return await runColdLoad(false, true);
        }
        throw error;
      }
    });
    // 投影失败不改变正文的可读性。预取将错误交给本轮全量同步汇总，普通读取保留旧摘要。
    if (failure) {
      if (options?.prefetch) throw failure;
      this.scheduler.reportFailure(this.work(id), failure);
    }
    return doc?.fork() ?? null;
  }

  getGlobal() {
    return this.operations.track(() => this.ns.getGlobal());
  }

  private assertWritable() {
    if (this.context.readonly) throw new Error('Library is read-only');
  }

  updateGlobal<T>(mutate: (document: LoroDoc) => T): Promise<T> {
    this.assertWritable();
    return this.operations.write('global', async () => {
      const doc = await this.ns.getGlobal();
      const before = doc.version();
      const result = await mutate(doc);
      doc.commit();
      if (before.compare(doc.version()) !== 0) {
        await this.ns.saveGlobal(doc);
        this.revision++;
        if (this.folder) await this.ns.sync({ kind: 'global' });
        this.saved('global');
      }
      return result;
    });
  }

  private saved(target: string, deferred = false) {
    if (this.replica && target !== 'global' && target !== 'full') {
      this.pending.set(target, Symbol());
      this.scheduler.setRemaining(this.name, this.pending.size);
    }
    this.changed(target, 'local');
    if (!deferred && (!this.folder || this.replica)) {
      const job = this.context.batching
        ? this.schedule('full')
        : this.schedule(target, false, this.options.publishDelay, true);
      void job.catch(() => {});
    }
  }

  private async persist(ns: Namespace, id: string, doc: LoroDoc, batch = false) {
    doc.commit();
    const summary = projectSummary(this.schema, id, doc);
    await ns.saveItem(id, doc, summary, this.schema.summarySchemaVersion);
    this.revision++;
    if (!batch && this.folder && ns === this.ns) await ns.sync({ kind: 'item', id });
    return summary;
  }

  private async savedEntry(ns: Namespace, id: string, summary: Entry['summary']): Promise<Entry> {
    const entry = await ns.entry(id);
    if (!entry) throw new ItemUnavailableError(id);
    return { ...entry, summary, ...(ns !== this.ns ? { remoteOnly: true } : {}) };
  }

  private insert(id: string, document: LoroDoc, batch: boolean) {
    this.assertWritable();
    assertItemId(id);
    const doc = document.fork();
    return this.operations.write(id, async () => {
      const summary = await this.persist(this.ns, id, doc, batch);
      if (!batch) this.saved(id);
      return this.savedEntry(this.ns, id, summary);
    });
  }

  create(id: string, document: LoroDoc): Promise<Entry> {
    return this.insert(id, document, false);
  }

  /** 由宿主在批次结束时调用 flushBatch，将文件夹发布和通知合并为一轮。 */
  createInBatch(id: string, document: LoroDoc) {
    return this.insert(id, document, true);
  }

  async flushBatch() {
    this.assertWritable();
    await this.flush();
    if (this.folder) {
      await this.diskSync?.catch(() => {});
      await this.syncPrimary();
    }
    this.saved('full');
  }

  /** 修改正文时可用回调中的 uploadAsset 向正文实际所在的副本写入新附件。 */
  update(
    id: string,
    mutate: (
      document: LoroDoc,
      uploadAsset: RuntimeNamespace['uploadAsset'],
    ) => void | Promise<void>,
    options?: {
      deferSync?: boolean;
      /** 刷新失败时，只有回调明确允许才使用本地版本。 */
      refreshBeforeWrite?: boolean | ((local: LoroDoc) => boolean);
      /** 重新导入时校验正文引用的附件。提供按内容哈希索引的原件时可补回缺失或损坏的分块。 */
      verifyAssets?: true | ReadonlyMap<string, Uint8Array>;
    },
  ): Promise<Entry> {
    this.assertWritable();
    assertItemId(id);
    return this.operations.write(id, async () => {
      const offline = this.context.signal.aborted;
      const cloud = this.replica?.catalog.ns ?? (this.cache && this.ns);
      // 重开后内存里还没有上次恢复失败的记录。核对或同步可能补齐附件，须在它们之前读取发布确认。
      const unconfirmed =
        options?.verifyAssets && cloud && !offline && !(await cloud.hasItemSyncAck(id));
      // 尚未发布的新文件在云端没有分块。已有云端记录但上传中断的条目仍须合入最新正文。
      const localOnly =
        unconfirmed &&
        this.replica &&
        !this.recoveryFailures.has(id) &&
        !(await this.replica.catalog.ns.entry(id)) &&
        (await this.ns.entry(id)) !== undefined;
      const wasUnrecovered = this.recoveryFailures.has(id) || (unconfirmed && !localOnly);
      let ns = this.ns;
      if (this.replica && this.options.editRemoteOnly && !(await ns.entry(id))) {
        ns = this.replica.catalog.ns;
      }
      let doc: LoroDoc | null | undefined;
      let latest: LoroDoc | undefined;
      const refresh = options?.refreshBeforeWrite;
      // 核对已有附件也要检查远端正文。目录计数未变时，全量扫描不会察觉单个 Head 丢失。
      const checkItem =
        options?.verifyAssets &&
        cloud &&
        ns === this.ns &&
        !offline &&
        !localOnly &&
        !this.recoveryFailures.has(id);
      if (refresh || checkItem || ns !== this.ns) {
        try {
          if (this.cache) await this.prepareRemote('write');
          // 仅云端条目的元数据也要先取最新正文。离线撤销由同一回调判断缓存是否可用。
          if (this.replica && ns !== this.ns) await this.replica.verify('write');
          await ns.sync({ kind: 'item', id });
          if (this.replica && ns === this.ns) {
            // 恢复或删除需要在对端已发布的修改之后执行，不能只刷新本机文件夹。
            await this.replica.verify('write');
            latest = (await this.replica.catalog.ns.syncItem(id))?.document;
          }
        } catch (error) {
          if (error instanceof UnsupportedFormatError) throw error;
          if (
            ns !== this.ns &&
            (typeof refresh !== 'function' || !isStorageUnavailableError(error))
          )
            throw error;
          if (typeof refresh !== 'function' && (refresh || !isStorageUnavailableError(error)))
            throw error;
          doc = await ns.getLocalItem(id);
          if (!doc || (typeof refresh === 'function' && !refresh(doc))) throw error;
        }
      }
      if (doc === undefined) {
        if (ns !== this.ns) {
          doc = await ns.getItem(id);
        } else if (options?.verifyAssets && options.verifyAssets !== true && this.replica) {
          // 携带原件重导修复时，云端分块可能已缺失或损坏，先取回正文再由 verifyFolderAssets 补齐分块。
          doc =
            (await this.load(id, { primaryOnly: true })) ??
            latest?.fork() ??
            (offline
              ? await this.replica.catalog.ns.getLocalItem(id)
              : await this.replica.catalog.ns.getItem(id));
        } else {
          doc = await this.load(id);
        }
      }
      if (!doc) throw new ItemUnavailableError(id);
      const before = doc.version();
      if (latest && this.replica) {
        const merged = mergedDocument(doc, latest);
        if (merged !== doc && (!options?.verifyAssets || options.verifyAssets === true)) {
          // 合入云端正文后两个版本可能立即相同，必须先接收新引用的附件。
          await copyAssets(
            this.replica.catalog.ns,
            ns,
            projectAssets(this.schema, id, merged),
            projectAssets(this.schema, id, doc),
          );
        }
        doc = merged;
      }
      await mutate(doc, (bytes, meta) => this.uploadTo(ns, bytes, meta));
      doc.commit();
      let repaired = false;
      let recheck = false;
      const originals = options?.verifyAssets;
      const changed = before.compare(doc.version()) !== 0;
      const refs = originals ? projectAssets(this.schema, id, doc) : [];
      const deferVerification = async (error: unknown) => {
        if (!isStorageUnavailableError(error)) throw error;
        if (this.cache && originals === true) {
          await this.cache.verifyOffline(refs, error, changed ? id : undefined);
        } else if (this.replica && ns === this.ns) {
          await this.invalidateTransfer(id);
        } else throw error;
        recheck = true;
      };
      if (originals && this.cache) {
        try {
          if (originals !== true || (wasUnrecovered && !offline)) await this.prepareRemote('write');
          repaired = await this.cache.verify(ns, refs, originals);
        } catch (error) {
          await deferVerification(error);
        }
      } else if (originals) {
        ({ repaired, recheck } = await verifyFolderAssets(
          ns,
          ns === this.ns && !localOnly ? this.replica?.catalog.ns : undefined,
          refs,
          originals,
          this.context.signal,
          changed,
        ));
        if (recheck) await this.invalidateTransfer(id);
      }
      const previous = changed ? undefined : await ns.entry(id);
      const summary = previous?.summary ?? (await this.persist(ns, id, doc));
      try {
        // 新正文可能更换了附件引用。先等旧核对结束再复查，避免立即发布复用补传前的失败。
        if (originals && !offline && !recheck && (repaired || this.recoveryFailures.has(id))) {
          if (this.replica) {
            await this.replica.verify();
            if (this.recoveryFailures.has(id)) await this.replica.verify('write');
          } else if (this.cache) {
            // 并行核对可能属于旧连接。它失败时，重新核对当前目标再报告本次补传结果。
            await this.checkingRemote.current?.catch(() => this.prepareRemote('write'));
            if (this.recoveryFailures.has(id)) await this.prepareRemote('write');
          }
        }
      } catch (error) {
        await deferVerification(error);
      } finally {
        // 核对期间断网也必须登记已落盘的改动，重连后才能继续发布。
        const recovered = wasUnrecovered && !this.recoveryFailures.has(id);
        if (!previous || repaired || recovered || (recheck && !this.cache))
          this.saved(id, options?.deferSync);
        if (
          (recovered || (repaired && !recheck)) &&
          !options?.deferSync &&
          !this.context.batching &&
          this.scheduler.state.errors.some((e) => e.namespace === this.name && e.target === 'full')
        )
          this.requestSync(false);
      }
      if (!previous) return this.savedEntry(ns, id, summary);
      return ns === this.ns ? previous : { ...previous, remoteOnly: true };
    });
  }

  uploadAsset(bytes: Uint8Array, meta?: AssetMeta) {
    return this.uploadTo(this.ns, bytes, meta);
  }

  private uploadTo(ns: Namespace, bytes: Uint8Array, meta?: AssetMeta) {
    this.assertWritable();
    return this.operations.track(async () => {
      if (this.cache) await this.prepareRemote('write');
      return ns.uploadAsset(bytes, meta, { repairCorruptChunks: true });
    });
  }

  private prefetchItemAssets(id: string, doc: LoroDoc) {
    if (!this.cache || this.context.signal.aborted) return;
    let assets: readonly AssetRef[];
    try {
      assets = projectAssets(this.schema, id, doc);
    } catch {
      return;
    }
    if (!assets.length) return;
    void this.operations
      .track(() => this.ns.prefetchAssets?.(assets) ?? Promise.resolve())
      .catch(() => undefined);
  }

  /** 在按需读取中发现文件夹缺块后，可同时请求在后台补齐该条目的其余附件。 */
  readAssetChunk(chunk: AssetChunkRef, options?: { downloadItem?: string }): Promise<Uint8Array> {
    return this.operations.track(async () => {
      const item = options?.downloadItem;
      if (item !== undefined) assertItemId(item);
      const { bytes, restored } = await this.reader.chunk(chunk);
      if (restored && item) void this.downloadItem(item).catch(() => {});
      return bytes;
    });
  }

  /** 传入仅云端的目录条目时直接读副本，不将预览资源写入文件夹。true 表示只读本地。 */
  readAsset(
    ref: AssetRef,
    source: boolean | Partial<Pick<Entry, 'id' | 'remoteOnly'>> = false,
  ): Promise<Uint8Array> {
    return this.operations.track(async () => {
      if (source === true) return (this.cache?.namespace ?? this.ns).readAsset(ref);
      if (source && source.remoteOnly && this.replica) {
        await this.replica.verify();
        return this.replica.catalog.ns.readAsset(ref);
      }
      const id = source ? source.id : undefined;
      if (id !== undefined) assertItemId(id);
      const { bytes, restored } = await this.reader.read(ref, this.context.concurrency);
      if (restored && id) this.changed(id, 'sync');
      return bytes;
    });
  }

  private async invalidateTransfer(id: string) {
    if (!this.replica) return;
    await this.replica.progress.delete(id);
    this.pending.set(id, Symbol());
    this.scheduler.setRemaining(this.name, this.pending.size);
  }

  async refreshPending() {
    if (!this.replica) return [];
    const previous = new Map(this.pending);
    const downloadAll = this.context.canBackgroundDownload(this.name);
    const { pending } = await this.replica.sync.overview(downloadAll);
    // 未下载的电子书可能直接在云端副本的本地缓存中修改。它们由云端同步发布，不加入下载队列。
    const edits =
      this.options.editRemoteOnly && !downloadAll
        ? await this.replica.catalog.ns.pendingItemIds()
        : [];
    for (const [id, token] of previous) if (this.pending.get(id) === token) this.pending.delete(id);
    for (const { id } of pending) if (!this.pending.has(id)) this.pending.set(id, Symbol());
    for (const id of edits) if (!this.pending.has(id)) this.pending.set(id, Symbol());
    this.scheduler.setRemaining(this.name, this.pending.size);
    return pending;
  }

  private confirmed(id: string, token: symbol | undefined) {
    if (this.pending.get(id) !== token) return;
    this.pending.delete(id);
    this.scheduler.setRemaining(this.name, this.pending.size);
  }

  private transfer(id: string) {
    return share(this.transfers, id, async () => {
      const replica = this.replica!;
      const token = this.pending.get(id);
      await replica.verify();
      const failure = this.recoveryFailures.get(id);
      if (failure) throw failure;
      try {
        await replica.sync.item(id);
      } catch (error) {
        // 定向发布可能在列举正文时才发现远端已重建，此时才能知道具体的恢复错误。
        if (error instanceof ItemUnavailableError && error.id === id)
          throw this.recoveryFailures.get(id) ?? error;
        throw error;
      }
      this.scheduler.transferredItem();
      this.confirmed(id, token);
    });
  }

  private async downloadItem(id: string, pause?: () => boolean): Promise<void> {
    const completed = await this.operations.track(() =>
      share(this.downloads, id, () =>
        this.context.downloads.run(async () => {
          if (
            pause &&
            (!this.context.canBackgroundDownload(this.name) || pause() || this.scheduler.blocked)
          )
            return false;
          const doc = await this.load(id, { prefetch: !!pause });
          if (!doc) throw new ItemUnavailableError(id);
          const assets = projectAssets(this.schema, id, doc);
          if (this.replica) {
            await this.replica.verify();
            await copyAssets(this.replica.catalog.ns, this.ns, assets);
          } else if (this.cache) {
            await this.cache.download(this.ns, assets);
          } else {
            for (const file of assets) await this.readAsset(file, true);
          }
          this.changed(id, 'sync');
          return true;
        }),
      ),
    );
    // 排队中的预取可能因网络变化跳过。合并进来的显式请求仍要实际下载。
    if (!pause && !completed) await this.downloadItem(id);
  }

  async download(ids: string | readonly string[]) {
    const targets = new Set(typeof ids === 'string' ? [ids] : ids);
    await pMap(targets, (id) => this.downloadItem(id), {
      concurrency: this.context.downloads.limit,
      stopOnError: false,
    }).catch((error: unknown) => {
      throw error instanceof AggregateError ? transferFailure(error).error : error;
    });
  }

  private async prefetch(skip: ReadonlySet<string>, pause: () => boolean) {
    await pMap(
      await this.primary.entries(),
      async ({ id }) => {
        if (
          skip.has(id) ||
          !this.cache?.hasSpace() ||
          !this.context.canBackgroundDownload(this.name) ||
          pause() ||
          this.scheduler.blocked
        )
          return;
        try {
          await this.downloadItem(id, pause);
        } catch (error) {
          // 当前文件放不下时，余下容量仍可能足够缓存其他文件。
          if (!(error instanceof CacheLimitError)) throw error;
        }
      },
      { concurrency: this.context.downloads.limit, stopOnError: false },
    );
  }

  async isDownloaded(id: string) {
    const doc = this.folder ? await this.getPrimary(id) : await this.getLocal(id);
    if (!doc) return false;
    const assets = projectAssets(this.schema, id, doc);
    const local = this.cache?.namespace ?? this.ns;
    try {
      for (const asset of assets)
        for (const chunk of asset.chunks) await local.readAssetChunk(chunk);
      return true;
    } catch (error) {
      if (error instanceof MissingAssetChunkError) return false;
      throw error;
    }
  }

  /** 刷新业务正在读取的数据源。文件夹不需要等待云端往返。 */
  refresh(scope?: { kind: 'item'; id: string } | { kind: 'global' }) {
    if (scope?.kind === 'global') {
      return this.folder
        ? this.operations.track(() => this.ns.sync({ kind: 'global' }))
        : this.syncGlobal();
    }
    return this.folder ? this.syncPrimary(scope?.id) : this.sync(scope?.id);
  }

  syncPrimary(id?: string) {
    return this.operations.track(async () => {
      if (this.cache) await this.prepareRemote(id === undefined ? 'full' : 'write');
      if (id) return this.ns.sync({ kind: 'item', id });
      this.diskSync ??= this.ns
        .sync()
        .then(() => {
          if (this.folder) this.catalogReady = true;
        })
        .finally(() => {
          this.diskSync = undefined;
        });
      await this.diskSync;
    });
  }

  /** 目录已扫描即可使用。单条投影或附件故障由同步状态单独报告。 */
  get initialSyncComplete() {
    return this.catalogReady;
  }

  async ensureInitialSync() {
    if (!this.folder) return this.ready();
    if (!this.initialSyncComplete) await this.syncPrimary();
  }

  fixSummary(id?: string) {
    this.assertWritable();
    return this.operations.track(async () => {
      if (this.cache) await this.prepareRemote('write');
      return this.primary.fixSummary(id);
    });
  }

  private refreshWhileWaiting() {
    if (!this.folder) return;
    // 即使还有并发名额，读取云端目录也可能在等待同一分片的定向发布。
    if (
      this.scheduler.canRefreshOffline ||
      (this.replica &&
        !this.scheduler.blocked &&
        (this.transfers.size > 0 || this.scheduler.scanMayWait(this.name)))
    )
      void this.refreshFolder().catch(() => {});
  }

  /** 等待云端响应时，前台刷新仍应能发现其他进程刚写入的文件。 */
  private refreshFolder() {
    return this.operations.track(() =>
      this.folderReads.refresh(async () => {
        try {
          await this.diskSync?.catch(() => {});
          await this.syncPrimary();
          const failed = await this.primary.fixSummary();
          await this.refreshPending();
          this.scanned(this.replica ? this.pendingSummaries(failed) : failed);
          if (failed.length) throw new SummaryError(failed);
        } catch (error) {
          this.scheduler.reportFailure(this.work('full'), error);
          throw error;
        }
      }),
    );
  }

  private async full(scan: Scan, pause: () => boolean) {
    // 定向发布可能早于投影开始，但只要晚于本轮投影开始完成，就能修正本轮的旧结果。
    if (this.replica) this.scan = scan;
    const { failed, repaired } = scan;
    // 其他进程可直接向文件夹导入。即使云端拒绝访问，也先合并本机目录。
    const before = this.replica && (await this.primary.version());
    await this.syncPrimary();
    if (!this.replica) {
      for (const id of await this.primary.fixSummary()) failed.add(id);
      scan.projected = true;
      this.catalogReady = true;
      const { skipped, unavailable } = recoveryIssues(failed, this.recoveryFailures);
      const download = this.cache && this.context.canBackgroundDownload(this.name);
      if (download || skipped.size) this.scanned([...skipped]);
      await settle(download ? [this.prefetch(skipped, pause)] : [], failed, unavailable);
      return;
    }
    const replica = this.replica;
    const project = async (catalog: Catalog) => {
      for (const id of await catalog.fixSummary()) if (!repaired.has(id)) failed.add(id);
    };
    // 只对本轮新合入的本地目录提前通知。其余情况等云端发布完上一轮写入后再统一投影。
    const imported = before !== (await this.primary.version());
    if (imported) {
      scan.projecting = true;
      await project(this.primary);
      this.scanned(this.pendingSummaries(failed));
    }
    await replica.verify('full');
    await replica.sync.global();
    this.changed('global', 'sync');
    await replica.catalog.ns.sync();
    this.replicaCatalogReady = true;
    scan.projecting = true;
    await settle(
      imported ? [project(replica.catalog)] : [project(this.primary), project(replica.catalog)],
    );
    scan.projected = true;
    const { skipped, unavailable } = recoveryIssues(failed, this.recoveryFailures);
    const pending = (await this.refreshPending()).filter(({ id }) => !skipped.has(id));
    // 排队期间可切换网络并编辑未下载条目。跳过预取时只能移除本轮看到的任务。
    const tokens = new Map(this.pending);
    this.scanned([...skipped]);
    const transfer = async ({ id, remoteOnly }: (typeof pending)[number]) => {
      if (pause()) return;
      this.scheduler.assertReady();
      if (remoteOnly && !this.context.canBackgroundDownload(this.name)) {
        this.confirmed(id, tokens.get(id));
        return;
      }
      const active = this.transfers.get(id);
      if (active) {
        // 旧传输可能已开始上传附件，之后文件夹又被另一进程修改。只复用已覆盖当前版本的结果。
        await active;
        if (await replica.sync.isItemConfirmed(id)) {
          this.confirmed(id, tokens.get(id));
          this.changed(id, 'sync');
          return;
        }
        if (pause()) return;
        this.scheduler.assertReady();
      }
      await this.transfer(id);
      this.changed(id, 'sync');
    };
    // 用户可以在每个文件之间暂停后台下载，本地更改仍可并发发布。
    await settle(
      [
        pMap(
          pending.filter((item) => !item.remoteOnly),
          transfer,
          { concurrency: this.context.concurrency, stopOnError: false },
        ),
        pMap(
          pending.filter((item) => item.remoteOnly),
          (item) => this.context.downloads.run(() => transfer(item)),
          { concurrency: this.context.downloads.limit, stopOnError: false },
        ),
      ],
      failed,
      unavailable,
    );
  }

  private async run(target: string): Promise<void | 'paused'> {
    const scan = this.scan;
    try {
      const replica = this.replica;
      if (replica && target !== 'full') {
        // 中断的上传可能已写入本地目录，却没有发布确认。只有保留确认时，才能靠本次正文列表识别远端重建。
        const confirmed = target !== 'global' && (await replica.catalog.ns.hasItemSyncAck(target));
        await replica.verify(confirmed ? undefined : 'write');
      }
      if (this.cache && target !== 'full') await this.prepareRemote('write');
      const failure = this.recoveryFailures.get(target);
      if (failure) throw failure;
      if (target === 'full') {
        const revision = this.revision;
        const currentScan: Scan = {
          projecting: false,
          projected: false,
          failed: new Set(),
          repaired: new Set(),
        };
        const requests = this.scheduler.state.errors.filter(
          (entry) =>
            entry.namespace === this.name && entry.target !== 'full' && entry.target !== 'global',
        );
        let paused = false;
        try {
          await this.full(currentScan, () => (paused ||= this.scheduler.suspended));
        } catch (error) {
          if (paused) this.requestSync(false);
          if (currentScan.projected && error instanceof SummaryError) throw error;
          const known = currentScan.projected
            ? undefined
            : this.pendingSummaries(currentScan.failed);
          const result = transferFailure(error, known);
          this.scanned(result.failed);
          throw result.error;
        } finally {
          this.scan = undefined;
        }
        if (paused) return 'paused' as const;
        // 目录未变时全量扫描可能完全跳过正文。本地有副本也不能证明失败的远端请求已恢复。
        for (const { target: id, error } of requests) {
          const current = () =>
            this.scheduler.state.errors.some(
              (entry) =>
                entry.namespace === this.name && entry.target === id && entry.error === error,
            );
          if (!current()) continue;
          try {
            if (this.scheduler.suspended) return 'paused';
            this.scheduler.assertReady();
            // 已成功发布，仅发布后的本地回读失败。全量投影已完成，补做回读即可。
            if (this.readbackFailures.get(error) === id && (await this.ns.getLocalItem(id)))
              continue;
            if (!current()) continue;
            await this.run(id);
          } catch (cause) {
            if (current()) this.scheduler.reportFailure(this.work(id), cause);
          }
        }
        this.scannedRevision = revision;
        this.lastRefresh = Date.now();
      } else if (target === 'global') {
        if (replica) await replica.sync.global();
        else await this.ns.sync({ kind: 'global' });
      } else if (replica && this.options.editRemoteOnly && !(await this.ns.entry(target))) {
        const token = this.pending.get(target);
        const published = await replica.catalog.ns.syncItem(target);
        if (!published) {
          const failure = this.recoveryFailures.get(target);
          if (failure) throw failure;
          if (await replica.catalog.ns.entry(target)) throw new ItemUnavailableError(target);
        } else {
          await replica.catalog.repair(target);
        }
        this.confirmed(target, token);
      } else if (replica) {
        // 正在进行的下载可能起始于本次编辑之前，不能将它当作本次发布确认。
        await this.transfers.get(target)?.catch(() => {});
        try {
          await this.transfer(target);
        } catch (error) {
          if (
            !(error instanceof ItemUnavailableError && error.id === target) ||
            this.recoveryFailures.has(target) ||
            (await this.ns.entry(target)) ||
            (await replica.catalog.ns.entry(target))
          )
            throw error;
          this.confirmed(target, this.pending.get(target));
        }
      } else {
        const published = await this.ns.syncItem(target);
        // 定向发布后列表会立即读取本地副本。只有可回读的正文才能报告刷新成功。
        if (published) {
          try {
            if (!(await this.ns.getLocalItem(target))) throw new ItemUnavailableError(target);
          } catch (error) {
            if (error instanceof Error) this.readbackFailures.set(error, target);
            throw error;
          }
        } else if (await this.ns.entry(target)) throw new ItemUnavailableError(target);
        await this.primary.repair(target);
      }
    } catch (error) {
      // 不向订阅者发布无法投影的损坏文档，保留上次可读的摘要。
      if (
        target !== 'full' &&
        !(error instanceof SummaryError || error instanceof ItemUnavailableError)
      )
        this.changed(target, 'sync');
      throw error;
    }
    // 投影可能还在检查下一批条目。只更新定向任务开始时的扫描，不能影响后续轮次。
    if (scan?.projecting && target !== 'global' && target !== 'full') {
      scan.repaired.add(target);
      scan.failed.delete(target);
    }
    this.changed(target, 'sync');
  }

  publishBatch() {
    const full = this.schedule('full');
    this.scheduler.combinePublications(this.name, full);
    void full.catch(() => {});
  }

  private work(target: string, publication = false) {
    return {
      namespace: this.name,
      target,
      publication,
      beforeRun: target === 'full' && this.folder ? () => this.folderReads.flush() : undefined,
      run: () => this.run(target),
    };
  }

  private schedule(target: string, reuse = false, delay = 0, publication = false) {
    return this.scheduler.schedule(this.work(target, publication), reuse, delay);
  }

  /** 已成功扫描过的目录可直接使用。首次调用与打开时的同步共用任务。 */
  async ready() {
    if (this.lastRefresh !== undefined || (!this.folder && this.catalogReady)) return;
    this.scheduler.assertReady();
    try {
      await this.scheduler.wait(this.schedule('full', true));
    } catch (error) {
      // 允许重新导入原件修复坏条目，但目录未取回时不能把空列表当成真实书架。
      if (
        !this.catalogReady ||
        (this.replica && !this.replicaCatalogReady) ||
        !onlyItemErrors(error)
      )
        throw error;
    }
  }

  requestSync(reuse = true, minInterval = 0) {
    if (
      reuse &&
      this.lastRefresh !== undefined &&
      Date.now() - this.lastRefresh < Math.max(minInterval, this.options.minRefreshInterval ?? 0) &&
      !this.scheduler.state.errors.some((error) => error.namespace === this.name)
    )
      return;
    this.refreshWhileWaiting();
    // 文件夹的在途任务可能已完成本地扫描。仅合并尚未开始的下一轮。
    void this.schedule('full', reuse && !this.folder).catch(() => {});
  }

  async sync(ids?: string | readonly string[]) {
    if (ids === undefined && this.folder && this.scheduler.canRefreshOffline)
      await this.refreshFolder();
    this.scheduler.assertReady();
    await this.scheduler.wait(this.flush());
    this.scheduler.assertReady();
    if (ids === undefined) {
      // 本地预读失败也要继续全量同步，隔离坏摘要并确认其余可传输的条目。
      this.refreshWhileWaiting();
      await this.scheduler.waitForWrites(this.name);
      await this.scheduler.wait(this.schedule('full'));
      const failure = this.scheduler.state.errors.find((item) => item.namespace === this.name);
      if (failure) throw failure.error;
      return;
    }
    const unique = new Set(typeof ids === 'string' ? [ids] : ids);
    for (const id of unique) assertItemId(id);
    await this.scheduler.wait(settle(Array.from(unique, (id) => this.schedule(id))));
  }

  async syncGlobal() {
    this.scheduler.assertReady();
    await this.scheduler.wait(this.flush());
    this.scheduler.assertReady();
    return this.scheduler.wait(this.schedule('global'));
  }

  uploadCheck() {
    const { revision, replica } = this;
    const target = replica?.catalog.ns ?? this.ns;
    const generation = replica ? replica.generation : this.webGeneration;
    let checkSource: (() => Promise<boolean>) | undefined;
    let sourceCurrent = true;
    return {
      current: () =>
        sourceCurrent &&
        !this.operations.writing &&
        this.revision === revision &&
        this.scannedRevision === revision &&
        !this.recoveryFailures.size &&
        generation !== undefined &&
        (replica ? replica.generation : this.webGeneration) === generation,
      verify: () =>
        this.operations.track(async () => {
          await target.verifyUpload({
            source: replica ? this.ns : undefined,
            deferSourceCheck: (check) => {
              checkSource = check;
            },
            onAssetFailure: (id) => this.invalidateTransfer(id),
            onItemFailure: async (id, error) => {
              await this.invalidateTransfer(id);
              this.scheduler.reportFailure(this.work(id), error);
            },
            assets: (doc, id) => projectAssets(this.schema, id, doc),
            concurrency: this.context.concurrency,
          });
        }),
      // 其他命名空间可能仍需很久才能核对完。等全部读完后再确认仍在同一远端实例上。
      verifyTarget: () =>
        this.operations.track(async () => {
          if ((await target.replicaGeneration('remote')) !== generation)
            throw new Error('Remote library changed during upload verification');
        }),
      verifySource: () =>
        this.operations.track(async () => {
          sourceCurrent = checkSource !== undefined && (await checkSource());
        }),
    };
  }

  async clearCache() {
    this.assertWritable();
    await this.cache?.clear();
    this.primary.clear();
    this.replica?.catalog.clear();
    const progress = this.replica?.progress;
    if (!progress) return;
    for (const key of await progress.readdir('')) {
      if (itemIdSchema.safeParse(key).success) await progress.delete(key);
    }
  }

  flush() {
    return this.operations.flush();
  }

  async close() {
    this.events.clear();
    await this.operations.close();
  }
}
