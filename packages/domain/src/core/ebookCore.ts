import {
  contentHash,
  CorruptAssetChunkError,
  MissingAssetChunkError,
  type AssetRef,
} from '@hamsterbase-modules/synapse';
import {
  DeferredWrites,
  isStorageUnavailableError,
  ItemUnavailableError,
  OperationQueue,
  type RuntimeNamespace,
  type SyncLifecycle,
} from '@hamsterbase-modules/synapse/runtime';
import {
  defaultGenerateId,
  defaultNow,
  defaultTranslate,
  type DomainClock,
  type DomainProgressCachePort,
  type DomainTranslatePort,
} from '../ports';
import { DomainError } from '../model/errors';
import type { EbookId } from '../model/ids';
import {
  EBOOK_ANNOTATION_VERSION,
  ebookCatalogEntry,
  EbookDocument,
  parseEbookProgress,
  type EbookAnnotation,
  type EbookAnnotationChanges,
  type EbookAnnotationInput,
  type EbookCatalogSummary,
  type EbookInput,
  type EbookMetadata,
  type EbookReadingProgress,
  type EbookReadingProgressAnchor,
  type StoredEbookMetadata,
} from '../model/ebook';
import type { LibraryDocumentEntry } from '../model/webpage';

export type EbookEdit =
  | { kind: 'title'; value: string }
  | { kind: 'deleted'; value: boolean }
  | { kind: 'favorite'; value: boolean }
  | { kind: 'addAnnotation'; annotation: EbookAnnotation }
  | { kind: 'editAnnotation'; id: string; changes: EbookAnnotationChanges }
  | { kind: 'deleteAnnotation'; id: string; deleted: boolean }
  | { kind: 'readingProgress'; progress: EbookReadingProgress };

export interface SavedEbook {
  readonly id: EbookId;
  readonly summary: EbookCatalogSummary;
  readonly remoteOnly?: boolean;
}

export interface StoredEbookInfo extends SavedEbook {
  readonly metadata: StoredEbookMetadata;
  readonly fileAsset: AssetRef;
  readonly annotations: readonly EbookAnnotation[];
  readonly readingProgress?: EbookReadingProgress;
}

export type ReadEbookResult =
  | (StoredEbookInfo & { readonly status: 'ready' })
  | { readonly status: 'not-downloaded' };

export interface EbookFileInput {
  readonly bytes: Uint8Array;
  readonly mediaType: string;
}

/** 指定 ID 表示显式恢复原书。普通导入只允许补齐仍在书架上的记录。 */
export type EbookImportTarget = EbookId | { readonly repairId: EbookId };

export interface ParsedEbookContent {
  readonly metadata: EbookMetadata;
  readonly cover?: EbookFileInput;
}

export interface EbookImportSource {
  readonly fileName: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array | (() => Uint8Array | Promise<Uint8Array>);
  readonly parse: (
    hash: string,
    signal?: AbortSignal,
    bytes?: Uint8Array,
  ) => Promise<ParsedEbookContent>;
}

export type EbookImportCandidateResult =
  | {
      readonly fileName: string;
      readonly status: 'done' | 'restored' | 'ignored';
      readonly ebookId: EbookId;
      readonly saved?: SavedEbook;
    }
  | {
      readonly fileName: string;
      readonly status: 'error';
      readonly retryable: boolean;
      readonly error: unknown;
    };

export type PendingEbookProgress = Omit<EbookReadingProgress, 'sourceId'>;

/** 可跨进程/IPC 序列化的最小电子书仓库端口（Web 直连与 Electron IPC 代理均实现此接口）。 */
export interface EbookRepositoryPort {
  ready(purpose?: 'import'): Promise<void>;
  entries(): Promise<readonly LibraryDocumentEntry[]>;
  readEbook(id: EbookId): Promise<ReadEbookResult>;
  readChunk(id: EbookId, index: number): Promise<Uint8Array>;
  readCover(id: EbookId): Promise<Uint8Array | undefined>;
  restoreEbook(
    id: EbookId,
    fileAssetId: string,
    undelete: boolean,
  ): Promise<SavedEbook | 'ignored' | undefined>;
  importEbook(
    input: EbookInput,
    file: EbookFileInput,
    cover?: EbookFileInput,
    target?: EbookImportTarget,
  ): Promise<SavedEbook>;
  edit(id: EbookId, change: EbookEdit): Promise<SavedEbook>;
  onDidChange(listener: (initialSyncComplete?: boolean) => void): () => void;
}

export interface EbookProgressController {
  record(id: EbookId, anchor: EbookReadingProgressAnchor): void;
  pending(id: EbookId): PendingEbookProgress | undefined;
  resolve(id: EbookId, persisted?: EbookReadingProgress): EbookReadingProgress | undefined;
  flush(): Promise<void>;
  onDidCache(listener: () => void): () => void;
  dispose(): void;
}

export interface EbookDomain extends EbookRepositoryPort {
  onAnyChange(
    listener: (source: 'local' | 'sync', initialSyncComplete?: boolean) => void,
  ): () => void;
  entry(id: EbookId): Promise<LibraryDocumentEntry | undefined>;
  hasLocal(id: EbookId): Promise<boolean>;
  download(id: EbookId): Promise<void>;
  getFileAsset(id: EbookId): Promise<AssetRef>;
  readAsset(asset: AssetRef, localOnly?: boolean): Promise<Uint8Array>;
  importSources(
    sources: readonly EbookImportSource[],
    options?: {
      readonly onRestoredDeleted?: (saved: SavedEbook) => void;
      readonly onSaved?: (saved: SavedEbook) => void;
      readonly onItem?: (index: number, item: EbookImportCandidateResult) => void;
    },
  ): Promise<readonly EbookImportCandidateResult[]>;
  createAnnotation(
    id: EbookId,
    input: EbookAnnotationInput,
  ): Promise<{ readonly ebook: SavedEbook; readonly annotation: EbookAnnotation }>;
  recordReadingProgress(id: EbookId, anchor: EbookReadingProgressAnchor): void;
  pendingReadingProgress(id: EbookId): PendingEbookProgress | undefined;
  resolveReadingProgress(
    id: EbookId,
    persisted?: EbookReadingProgress,
  ): EbookReadingProgress | undefined;
  flushReadingProgress(): Promise<void>;
  onDidCacheReadingProgress(listener: () => void): () => void;
  sync(): Promise<void>;
  dispose(): void;
}

const DEFAULT_PROGRESS_CACHE_DELAY_MS = 1000;
const DEFAULT_PROGRESS_FLUSH_INTERVAL_MS = 3 * 60_000;
const DEFAULT_CLOCK: DomainClock = Object.freeze({
  generateId: defaultGenerateId,
  now: defaultNow,
  translate: defaultTranslate,
});

function needsOriginal(error: unknown): boolean {
  return error instanceof MissingAssetChunkError || error instanceof CorruptAssetChunkError;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new Error('Operation aborted');
}

class DeletedDuringImport extends Error {
  constructor(readonly summary: EbookCatalogSummary) {
    super('Book deleted during import');
  }
}

export function buildEbookAnnotation(
  input: EbookAnnotationInput,
  clock: Pick<DomainClock, 'generateId' | 'now'> = DEFAULT_CLOCK,
): EbookAnnotation {
  const timestamp = clock.now();
  return {
    id: clock.generateId(),
    kind: 'text',
    v: EBOOK_ANNOTATION_VERSION,
    range: input.range,
    text: input.text,
    note: input.note ?? '',
    color: input.color,
    style: input.style,
    page: input.page,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

async function matchEbookImportCandidates(
  repo: Pick<EbookRepositoryPort, 'restoreEbook'>,
  hash: string,
  candidates: readonly EbookId[],
  onRestoredDeleted?: (saved: SavedEbook) => void,
): Promise<{
  readonly duplicate?: EbookId;
  readonly restored?: SavedEbook;
  readonly repairId?: EbookId;
}> {
  let repairId: EbookId | undefined;
  // 多台设备离线重导后，可能有多本书共用同一文件。完整的在架记录优先于缺件修复。
  for (const id of candidates) {
    const match = await repo.restoreEbook(id, hash, false);
    if (match === 'ignored') return { duplicate: id };
    if (!match) repairId ??= id;
    else if (match.summary.isDeleted) onRestoredDeleted?.(match);
    else return { restored: match };
  }
  return { repairId };
}

export async function importEbookSources(
  repo: Pick<EbookRepositoryPort, 'ready' | 'entries' | 'restoreEbook' | 'importEbook'>,
  sources: readonly EbookImportSource[],
  options?: {
    readonly uploadSignal?: () => AbortSignal;
    readonly translate?: DomainTranslatePort;
    readonly waitReady?: boolean;
    readonly enqueue?: <T>(fn: () => Promise<T>) => Promise<T>;
    readonly ensureCapacity?: () => void | Promise<void>;
    readonly onRestoredDeleted?: (saved: SavedEbook) => void;
    readonly onSaved?: (saved: SavedEbook) => void;
    readonly onItem?: (index: number, item: EbookImportCandidateResult) => void;
  },
): Promise<readonly EbookImportCandidateResult[]> {
  const translate = options?.translate ?? defaultTranslate;
  if (options?.waitReady !== false) await repo.ready('import');
  const run = async (): Promise<readonly EbookImportCandidateResult[]> => {
    const existing = new Map<string, EbookId[]>();
    for (const rawEntry of await repo.entries()) {
      const entry = ebookCatalogEntry(rawEntry, translate);
      if (entry.isDeleted) continue;
      const ids = existing.get(entry.fileAssetId);
      if (ids) ids.push(entry.id);
      else existing.set(entry.fileAssetId, [entry.id]);
    }
    const results: EbookImportCandidateResult[] = [];
    for (const [index, source] of sources.entries()) {
      let result: EbookImportCandidateResult;
      try {
        if (!source.mediaType) {
          throw new DomainError('ebook.error.unsupported', undefined, translate);
        }
        const bytes = typeof source.bytes === 'function' ? await source.bytes() : source.bytes;
        if (!bytes.byteLength) {
          throw new DomainError('ebook.error.corrupted', undefined, translate);
        }
        const hash = await contentHash(bytes);
        const match = await matchEbookImportCandidates(
          repo,
          hash,
          existing.get(hash) ?? [],
          options?.onRestoredDeleted,
        );
        if (match.duplicate) {
          result = { fileName: source.fileName, status: 'ignored', ebookId: match.duplicate };
        } else {
          let saved: SavedEbook;
          if (match.restored) {
            saved = match.restored;
          } else {
            if (!match.repairId && options?.ensureCapacity) await options.ensureCapacity();
            // 查重可以离线完成。新书需要上传，断网导致解析器加载失败时不能误报文件格式。
            const signal = options?.uploadSignal?.();
            throwIfAborted(signal);
            const parsed = await source.parse(hash, signal, bytes).catch((error: unknown) => {
              throwIfAborted(signal);
              throw error;
            });
            saved = await repo.importEbook(
              { ...parsed.metadata, fileName: source.fileName },
              { bytes, mediaType: source.mediaType },
              parsed.cover,
              match.repairId ? { repairId: match.repairId } : undefined,
            );
          }
          existing.set(hash, [saved.id]);
          options?.onSaved?.(saved);
          result = {
            fileName: source.fileName,
            status: match.restored || saved.id === match.repairId ? 'restored' : 'done',
            ebookId: saved.id,
            saved,
          };
        }
      } catch (error) {
        result = {
          fileName: source.fileName,
          status: 'error',
          retryable: isStorageUnavailableError(error),
          error,
        };
      }
      results.push(result);
      options?.onItem?.(index, result);
    }
    return results;
  };
  return options?.enqueue ? options.enqueue(run) : run();
}

export function createEbookProgressController(options: {
  readonly libraryScope: string;
  readonly clientId: string;
  readonly clock?: Pick<DomainClock, 'now'>;
  readonly progressCache?: DomainProgressCachePort;
  readonly saveDelayMs?: number;
  readonly cacheDelayMs?: number;
  readonly save: (id: EbookId, progress: EbookReadingProgress) => Promise<unknown>;
  readonly onCached?: () => void;
}): EbookProgressController {
  const now = options.clock?.now ?? defaultNow;
  const cacheListeners = new Set<() => void>();
  let disposed = false;

  const progress = new DeferredWrites<EbookId, PendingEbookProgress>({
    saveDelay: options.saveDelayMs ?? DEFAULT_PROGRESS_FLUSH_INTERVAL_MS,
    cacheDelay: options.cacheDelayMs ?? DEFAULT_PROGRESS_CACHE_DELAY_MS,
    save: (id, pending) => options.save(id, { ...pending, sourceId: options.clientId }),
    cache: options.progressCache && {
      write: (id, { anchor, updatedAt }) => {
        const existing = parseEbookProgress(
          options.progressCache!.read(options.libraryScope, id),
          options.clientId,
        );
        if (existing && existing.updatedAt >= updatedAt) return;
        options.progressCache!.write(
          options.libraryScope,
          id,
          JSON.stringify({
            updatedAt,
            ratio: anchor.ratio ?? null,
            locator: anchor.locator,
          }),
        );
      },
      remove: (id, saved) => {
        const cached = parseEbookProgress(
          options.progressCache!.read(options.libraryScope, id),
          options.clientId,
        );
        if (cached?.updatedAt === saved.updatedAt) {
          options.progressCache!.remove(options.libraryScope, id);
        }
      },
    },
    onCached: () => {
      options.onCached?.();
      for (const listener of cacheListeners) listener();
    },
  });

  async function flush(): Promise<void> {
    if (disposed) return;
    await progress.flush();
  }

  return {
    record(id, anchor) {
      if (disposed) return;
      progress.set(id, { anchor, updatedAt: now() });
    },
    pending(id) {
      return progress.get(id);
    },
    resolve(id, persisted) {
      let readingProgress = persisted;
      const pending = progress.get(id);
      if (pending && pending.updatedAt > (readingProgress?.updatedAt ?? 0)) {
        readingProgress = { ...pending, sourceId: options.clientId };
      }
      if (!options.progressCache) return readingProgress;
      try {
        const cached = parseEbookProgress(
          options.progressCache.read(options.libraryScope, id),
          options.clientId,
        );
        if (cached) {
          // 仅当正文持久化版本已经追上或超过缓存时间戳时才移除缓存；未落盘的同时间戳 pending 仍需保留磁盘恢复依据。
          if (cached.updatedAt <= (persisted?.updatedAt ?? 0)) {
            options.progressCache.remove(options.libraryScope, id);
          } else if (cached.updatedAt > (readingProgress?.updatedAt ?? 0)) {
            readingProgress = cached;
            if (!disposed) {
              progress.set(id, { anchor: cached.anchor, updatedAt: cached.updatedAt });
              void flush().catch(() => undefined);
            }
          }
        }
      } catch {
        // 本机缓存不可用时仍可从文档恢复。
      }
      return readingProgress;
    },
    flush,
    onDidCache(listener) {
      cacheListeners.add(listener);
      return () => {
        cacheListeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      progress.dispose();
      cacheListeners.clear();
    },
  };
}

export class EbookCore implements EbookDomain {
  private readonly files = new Map<EbookId, AssetRef>();
  private readonly importQueue = new OperationQueue();
  private readonly progressController: EbookProgressController;
  private readonly unregisterLifecycle: () => void;

  constructor(
    private readonly namespace: RuntimeNamespace,
    private readonly clock: DomainClock,
    private readonly options: {
      readonly libraryScope: string;
      readonly lifecycle: SyncLifecycle;
      readonly uploadSignal?: () => AbortSignal;
      readonly progressCache?: DomainProgressCachePort;
      readonly clientId?: string;
      readonly progressSaveDelayMs?: number;
      readonly progressCacheDelayMs?: number;
    },
  ) {
    const sourceId = options.clientId ?? clock.generateId();
    this.progressController = createEbookProgressController({
      libraryScope: options.libraryScope,
      clientId: sourceId,
      clock,
      progressCache: options.progressCache,
      saveDelayMs: options.progressSaveDelayMs,
      cacheDelayMs: options.progressCacheDelayMs,
      save: (id, progress) => this.edit(id, { kind: 'readingProgress', progress }),
    });
    this.unregisterLifecycle = options.lifecycle.register({
      flush: async () => {
        await this.importQueue.flush();
        await this.progressController.flush();
      },
    });
  }

  dispose(): void {
    this.unregisterLifecycle();
    this.progressController.dispose();
  }

  onDidChange(listener: (initialSyncComplete?: boolean) => void): () => void {
    return this.namespace.onChange((event) => {
      if (event.source === 'sync' && event.kind !== 'global') {
        listener(this.namespace.initialSyncComplete);
      }
    });
  }

  onAnyChange(
    listener: (source: 'local' | 'sync', initialSyncComplete?: boolean) => void,
  ): () => void {
    return this.namespace.onChange((event) => {
      if (event.kind !== 'global') {
        listener(event.source, this.namespace.initialSyncComplete);
      }
    });
  }

  onDidCacheReadingProgress(listener: () => void): () => void {
    return this.progressController.onDidCache(listener);
  }

  async ready(purpose?: 'import'): Promise<void> {
    await this.namespace.ensureInitialSync();
    if (purpose !== 'import') return;
    // 文件夹可先显示本地书架，联网查重还要等待首次云端扫描。离线时仍可导入到本地。
    try {
      await this.namespace.ready();
    } catch (error) {
      if (!isStorageUnavailableError(error)) throw error;
    }
  }

  entries(): Promise<readonly LibraryDocumentEntry[]> {
    return this.namespace.entries();
  }

  entry(id: EbookId): Promise<LibraryDocumentEntry | undefined> {
    return this.namespace.entry(id);
  }

  async hasLocal(id: EbookId): Promise<boolean> {
    return Boolean(await this.namespace.getLocal(id));
  }

  download(id: EbookId): Promise<void> {
    return this.namespace.download(id);
  }

  readAsset(asset: AssetRef, localOnly?: boolean): Promise<Uint8Array> {
    return this.namespace.readAsset(asset, localOnly);
  }

  private async document(id: EbookId): Promise<EbookDocument> {
    const doc = await this.namespace.get(id);
    if (!doc) throw new DomainError('ebook.error.missing', undefined, this.clock.translate);
    return new EbookDocument(doc, this.clock);
  }

  async readEbook(id: EbookId): Promise<ReadEbookResult> {
    const result = await this.namespace.read(id, (item) => {
      const doc = new EbookDocument(item, this.clock);
      const fileAsset = doc.getFileAsset();
      this.files.set(id, fileAsset);
      return {
        id,
        summary: doc.getSummary(),
        metadata: doc.getMetadata(),
        fileAsset,
        annotations: doc.getAnnotations(),
        readingProgress: doc.getReadingProgress(),
      };
    });
    if (result.status === 'missing') {
      throw new DomainError('ebook.error.missing', undefined, this.clock.translate);
    }
    return result.status === 'ready' ? { status: 'ready', ...result.value } : result;
  }

  async getFileAsset(id: EbookId): Promise<AssetRef> {
    const cached = this.files.get(id);
    if (cached) return cached;
    const fileAsset = (await this.document(id)).getFileAsset();
    this.files.set(id, fileAsset);
    return fileAsset;
  }

  async readChunk(id: EbookId, index: number): Promise<Uint8Array> {
    const chunk = (await this.getFileAsset(id)).chunks[index];
    if (!chunk) throw new MissingAssetChunkError(`${id}#${index}`);
    return this.namespace.readAssetChunk(chunk, { downloadItem: id });
  }

  async readCover(id: EbookId): Promise<Uint8Array | undefined> {
    const entry = await this.namespace.entry(id);
    const coverAsset = entry
      ? ebookCatalogEntry(entry, this.clock.translate).coverAsset
      : undefined;
    return coverAsset ? this.namespace.readAsset(coverAsset, entry) : undefined;
  }

  async restoreEbook(
    id: EbookId,
    fileAssetId: string,
    undelete: boolean,
  ): Promise<SavedEbook | 'ignored' | undefined> {
    try {
      const result = await this.restoreDocument(id, fileAssetId, undelete);
      return undelete ? result : ('ignored' as const);
    } catch (error) {
      if (error instanceof DeletedDuringImport) return { id, summary: error.summary };
      if (error instanceof ItemUnavailableError && error.id === id) {
        // 正文丢失时，定向核对也会刷新目录分片。不能用核对前的在架状态修复已删除的书。
        const entry = await this.namespace.entry(id);
        if (!undelete && entry?.summary.isDeleted) {
          return { id, summary: entry.summary as EbookCatalogSummary };
        }
        return undefined;
      }
      if (needsOriginal(error)) return undefined;
      if (!undelete && isStorageUnavailableError(error)) return 'ignored' as const;
      throw error;
    }
  }

  private async restoreDocument(
    id: EbookId,
    fileAssetId: string,
    undelete: boolean,
    file?: EbookFileInput,
    cover?: EbookFileInput,
  ): Promise<SavedEbook> {
    // 在正文所在的副本核对分块，查重不把云端电子书写入文件夹。
    const originals = file && new Map([[fileAssetId, file.bytes]]);
    if (cover) originals?.set(await contentHash(cover.bytes), cover.bytes);
    let differentCover = false;
    const restore = (mode: 'check' | 'cover' | 'deletion') =>
      this.namespace.update(
        id,
        async (raw, uploadAsset) => {
          const book = new EbookDocument(raw, this.clock);
          if (book.getFileAsset().id !== fileAssetId) {
            throw new DomainError('ebook.error.missing', undefined, this.clock.translate);
          }
          // 对端可能刚删除了书。先判断删除状态，避免附件缺失把普通导入引向原书恢复。
          if (!undelete && !book.isDeleted()) {
            // 云端正文已丢失时，本机可能只补回了旧正文。只采纳来源尚未合入且指纹匹配的删除记录。
            const pending = await this.namespace.entry(id, { missingFrom: raw });
            if (pending?.summary.fileAssetId === fileAssetId && pending.summary.isDeleted === 1) {
              book.setDeleted(true);
            }
          }
          if (mode === 'deletion') return;
          if (!undelete && book.isDeleted()) throw new DeletedDuringImport(book.getSummary());
          if (undelete) book.setDeleted(false);
          const current = book.getCoverAsset();
          differentCover = !!(current && originals && !originals.has(current.id));
          if (mode === 'cover' && differentCover) {
            book.setCoverAsset(
              cover ? await uploadAsset(cover.bytes, { mediaType: cover.mediaType }) : undefined,
            );
          }
          book.commit();
        },
        mode === 'deletion'
          ? { refreshBeforeWrite: true }
          : {
              refreshBeforeWrite: undelete
                ? (local) => new EbookDocument(local, this.clock).isDeleted()
                : undefined,
              verifyAssets: originals ?? true,
            },
      );
    const result = await restore('check').catch(async (error: unknown) => {
      if (error instanceof DeletedDuringImport) {
        // 查重中止了写入，文件夹可能仍保留旧正文。只合入对端状态，不要求旧附件完整。
        const latest = await restore('deletion');
        if (latest.summary.isDeleted) {
          throw new DeletedDuringImport(latest.summary as EbookCatalogSummary);
        }
        // 核对期间对端又撤销了删除，按在架记录重新查重。
        return restore('check');
      }
      // 不同渲染器生成的封面字节可能不同。只在旧封面无法恢复时才替换引用。
      if (differentCover && needsOriginal(error)) return restore('cover');
      throw error;
    });
    return { id, summary: result.summary as EbookCatalogSummary, remoteOnly: result.remoteOnly };
  }

  async importEbook(
    input: EbookInput,
    file: EbookFileInput,
    cover?: EbookFileInput,
    target?: EbookImportTarget,
  ): Promise<SavedEbook> {
    // 解析原件期间另一台设备可能已补回正文，写入前再次核对。
    const restoreId = typeof target === 'object' ? target.repairId : target;
    const entry = restoreId && (await this.namespace.entry(restoreId));
    let previous = entry ? ebookCatalogEntry(entry, this.clock.translate) : undefined;
    if (restoreId) {
      if (!previous || previous.fileAssetId !== (await contentHash(file.bytes))) {
        throw new DomainError('ebook.error.missing', undefined, this.clock.translate);
      }
      try {
        return await this.restoreDocument(
          restoreId,
          previous.fileAssetId,
          typeof target === 'string' && previous.isDeleted,
          file,
          cover,
        );
      } catch (error) {
        if (error instanceof DeletedDuringImport) previous = undefined;
        else if (!(error instanceof ItemUnavailableError && error.id === restoreId)) throw error;
        else if (typeof target === 'object') {
          const current = await this.namespace.entry(restoreId);
          if (!current || current.summary.isDeleted) previous = undefined;
          else previous = ebookCatalogEntry(current, this.clock.translate);
        }
      }
    }
    const fileAsset = await this.namespace.uploadAsset(file.bytes, {
      fileName: previous?.fileName || input.fileName,
      mediaType: file.mediaType,
    });
    const coverAsset = cover
      ? await this.namespace.uploadAsset(cover.bytes, { mediaType: cover.mediaType })
      : undefined;
    const doc = EbookDocument.create(
      input,
      fileAsset,
      coverAsset,
      previous?.importedAt ?? this.clock.now(),
      previous,
      this.clock,
    );
    const id = doc.getId();
    // 有目录但无正文时仍需写入重建的文档，原 ID 和元数据已由 EbookDocument.create 保留。
    const result = await this.namespace.create(id, doc.commit());
    this.files.set(id, fileAsset);
    return { id, summary: result.summary as EbookCatalogSummary, remoteOnly: result.remoteOnly };
  }

  importSources(
    sources: readonly EbookImportSource[],
    options?: {
      readonly onRestoredDeleted?: (saved: SavedEbook) => void;
      readonly onSaved?: (saved: SavedEbook) => void;
      readonly onItem?: (index: number, item: EbookImportCandidateResult) => void;
    },
  ): Promise<readonly EbookImportCandidateResult[]> {
    return importEbookSources(this, sources, {
      ...options,
      uploadSignal: this.options.uploadSignal,
      translate: this.clock.translate,
      enqueue: (fn) => this.importQueue.enqueue(fn),
    });
  }

  async edit(id: EbookId, change: EbookEdit): Promise<SavedEbook> {
    const result = await this.namespace
      .update(
        id,
        (raw) => {
          const doc = new EbookDocument(raw, this.clock);
          switch (change.kind) {
            case 'title':
              doc.updateTitle(change.value);
              break;
            case 'deleted':
              doc.setDeleted(change.value);
              break;
            case 'favorite':
              doc.setFavorite(change.value);
              break;
            case 'addAnnotation':
              doc.addAnnotation(change.annotation);
              break;
            case 'editAnnotation':
              doc.updateAnnotation(change.id, change.changes);
              break;
            case 'deleteAnnotation':
              doc.setAnnotationDeleted(change.id, change.deleted);
              break;
            case 'readingProgress':
              if (doc.updateReadingProgress(change.progress)) doc.commit({ touch: false });
              return;
            default:
              throw new DomainError(
                'error.unknownDocumentOperation',
                undefined,
                this.clock.translate,
              );
          }
          doc.commit();
        },
        {
          deferSync: change.kind === 'readingProgress',
          refreshBeforeWrite:
            change.kind === 'deleted'
              ? (raw) => new EbookDocument(raw, this.clock).isDeleted() !== change.value
              : undefined,
        },
      )
      .catch((error: unknown) => {
        if (error instanceof ItemUnavailableError && error.id === id) {
          throw new DomainError('ebook.error.missing', undefined, this.clock.translate, {
            cause: error,
          });
        }
        throw error;
      });
    return { id, summary: result.summary as EbookCatalogSummary, remoteOnly: result.remoteOnly };
  }

  async createAnnotation(
    id: EbookId,
    input: EbookAnnotationInput,
  ): Promise<{ readonly ebook: SavedEbook; readonly annotation: EbookAnnotation }> {
    const annotation = buildEbookAnnotation(input, this.clock);
    const ebook = await this.edit(id, { kind: 'addAnnotation', annotation });
    return { ebook, annotation };
  }

  recordReadingProgress(id: EbookId, anchor: EbookReadingProgressAnchor): void {
    this.progressController.record(id, anchor);
  }

  pendingReadingProgress(id: EbookId): PendingEbookProgress | undefined {
    return this.progressController.pending(id);
  }

  resolveReadingProgress(
    id: EbookId,
    persisted?: EbookReadingProgress,
  ): EbookReadingProgress | undefined {
    return this.progressController.resolve(id, persisted);
  }

  flushReadingProgress(): Promise<void> {
    return this.progressController.flush();
  }

  sync(): Promise<void> {
    return this.namespace.refresh();
  }
}
