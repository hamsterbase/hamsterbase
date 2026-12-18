import { IAccountService, type AccountService } from '@hamsterbase/account';
import {
  buildEbookAnnotation,
  createEbookProgressController,
  ebookCatalogEntry,
  EbookNotDownloadedError,
  importEbookSources,
  isStorageUnavailableError,
  isSupportedEbookFileType,
  isSupportedEbookLayout,
  MissingAssetChunkError,
  OperationQueue,
  sortEbookShelf,
  type DomainProgressCachePort,
  type EbookAnnotation,
  type EbookAnnotationChanges,
  type EbookAnnotationInput,
  type EbookCatalogEntry,
  type EbookEdit,
  type EbookId,
  type EbookProgressController,
  type EbookReadingProgressAnchor,
  type SavedEbook,
} from '@hamsterbase/domain';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { Emitter } from '@hamsterbase/foundation/event';
import type { CacheNamespace } from '@hamsterbase-modules/local-cache';
import { browserLocalStorage } from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import { randomUuid } from '@hamsterbase/base';
import { toSyncError, type EbookDocuments } from '@hamsterbase/library';
import {
  createBytesEbookSource,
  createChunkedEbookSource,
  decodeEbookBytes,
  encodeEbookBytes,
  createEbookCache,
  ebookAssetsBaseUrl,
} from '@/base/ebook-reader/ebookSource';
import { ebookMediaType, ebookErrorMessage, parseEbookFile } from '@/base/ebook-reader/ebookImport';
import {
  IClientIdService,
  type ClientIdService,
} from '@/platform/client-id/common/clientIdService';
import {
  ILocalCacheService,
  type LocalCacheService,
} from '@/platform/local-cache/common/localCacheService';
import {
  IPreferencesService,
  type PreferencesService,
} from '@/platform/preferences/common/preferencesService';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { ensureLibraryCapacity } from '@/services/library/common/freeLibraryLimit';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ISynapseService,
  type SynapseService,
  type SynapseSession,
} from '@/services/synapse/common/synapseService';
import type {
  EbookImportItem,
  EbookService,
  EbookServiceState,
  OpenedEbook,
} from '../common/ebookService';
import { BrowserEbookSettings } from './BrowserEbookSettings';

type EbookSession = Pick<SynapseSession, 'libraryScope' | 'lifecycle' | 'uploadSignal'> & {
  readonly ebooks: EbookDocuments;
};

const browserEbookProgressCache: DomainProgressCachePort = {
  read: (scope, id) => browserLocalStorage().getItem(`hamsterbase.ebookProgress.v1/${scope}/${id}`),
  write: (scope, id, value) =>
    browserLocalStorage().setItem(`hamsterbase.ebookProgress.v1/${scope}/${id}`, value),
  remove: (scope, id) =>
    browserLocalStorage().removeItem(`hamsterbase.ebookProgress.v1/${scope}/${id}`),
};

const MAX_CHUNK_CACHE_BYTES = 32 * 1024 * 1024;

function throwReadError(error: unknown): never {
  // Worker 只保留 String(error)，HTTP 状态码和嵌套的传输错误需要先归类。
  if (isStorageUnavailableError(error) || error instanceof MissingAssetChunkError)
    throw new DOMException(localize('ebook.error.notDownloaded'), 'NetworkError');
  throw toSyncError(error);
}

export class BrowserEbookService extends Disposable implements EbookService {
  readonly _serviceBrand = undefined;
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  private readonly annotationsEmitter = this._register(new Emitter<EbookId>());
  readonly onDidChangeAnnotations = this.annotationsEmitter.event;
  private readonly manualSyncEmitter = this._register(new Emitter<void>());
  readonly onDidManualSync = this.manualSyncEmitter.event;
  readonly assetsBaseUrl = ebookAssetsBaseUrl();
  readonly settings: BrowserEbookSettings;
  private state: EbookServiceState = { phase: 'loading', items: [] };
  private catalogReady = false;
  private session?: EbookSession;
  private stopListening?: () => void;
  private readonly covers = new Map<string, string>();
  private readonly coverLoads = new Map<string, Promise<void>>();
  private progress?: EbookProgressController;
  private operations = new OperationQueue();
  private readonly annotationVersions = new Map<EbookId, string>();
  private readonly chunkCache = new Map<string, { bytes: number; pending: Promise<Uint8Array> }>();
  private chunkCacheBytes = 0;

  constructor(
    @ILibraryService private readonly libraryService: LibraryService,
    @ISynapseService private readonly synapseService: SynapseService,
    @IClientIdService private readonly clientId: ClientIdService,
    @ILocalCacheService private readonly cache: LocalCacheService,
    @IPreferencesService preferences: PreferencesService,
    @IAccountService private readonly accounts: AccountService,
    @IAnalyticsService private readonly analytics: AnalyticsService,
  ) {
    super();
    this.settings = this._register(new BrowserEbookSettings(preferences));
    this._register(
      this.libraryService.onDidChange(() => this.setSession(this.synapseService.getSession())),
    );
    window.addEventListener('pagehide', this.saveProgress);
    this._register(toDisposable(() => window.removeEventListener('pagehide', this.saveProgress)));
    this._register(toDisposable(() => this.setSession(undefined)));
    this.setSession(this.synapseService.getSession());
  }

  getState(): EbookServiceState {
    return this.state;
  }

  get available(): boolean {
    return this.session !== undefined;
  }

  private update(change: Partial<EbookServiceState>) {
    this.state = { ...this.state, ...change };
    if (change.items) {
      const items = change.items.map((entry) => {
        const pending = this.progress?.pending(entry.id);
        if (!pending || pending.updatedAt <= (entry.lastReadAt ?? 0)) return entry;
        return { ...entry, ratio: pending.anchor.ratio, lastReadAt: pending.updatedAt };
      });
      this.state = { ...this.state, items: sortEbookShelf(items) };
      const active = new Set(change.items.map((entry) => entry.coverAsset?.id));
      for (const [id, url] of this.covers) {
        if (active.has(id)) continue;
        URL.revokeObjectURL(url);
        this.covers.delete(id);
      }
    }
    this.changeEmitter.fire();
  }

  private setSession(next: SynapseSession | undefined) {
    if (this.session?.ebooks === next?.ebooks) return;
    const session = next?.ebooks && {
      libraryScope: next.libraryScope,
      ebooks: next.ebooks,
      uploadSignal: next.uploadSignal,
      lifecycle: next.lifecycle,
    };
    this.progress?.dispose();
    this.progress = undefined;
    this.stopListening?.();
    this.stopListening = undefined;
    this.coverLoads.clear();
    this.annotationVersions.clear();
    this.chunkCache.clear();
    this.chunkCacheBytes = 0;
    this.operations = new OperationQueue();
    this.session = session;
    this.catalogReady = false;
    this.update({ phase: 'loading', items: [], error: undefined });
    if (!session) return;
    this.progress = this.createProgress(session);
    const flush = async () => {
      await this.flushReadingProgress();
      await this.operations.flush();
    };
    const unregister = session.lifecycle.register({
      flush,
      afterSync: async () => {
        if (session !== this.session) return;
        await this.refresh(true);
        if (session === this.session) this.manualSyncEmitter.fire();
      },
    });
    const stop = session.ebooks.onDidChange?.((ready) => {
      if (session === this.session) void this.refresh(ready).catch(() => undefined);
    });
    this.stopListening = () => {
      stop?.();
      unregister();
    };
    void this.refresh().then(
      () => {
        if (session === this.session) void this.initializeDocuments().catch(() => undefined);
      },
      (error: unknown) => {
        if (session === this.session)
          this.update({ phase: 'error', error: toSyncError(error).message });
      },
    );
  }

  private requireSession(): EbookSession {
    if (!this.session) throw new Error(localize('error.synapseLibraryNotOpen'));
    return this.session;
  }

  private refresh(ready = false): Promise<void> {
    const session = this.requireSession();
    this.catalogReady ||= ready;
    return this.operations.refresh(async () => {
      if (session !== this.session) return;
      const entries = await session.ebooks.entries();
      if (session !== this.session) return;
      const items = entries
        .map((entry) => ebookCatalogEntry(entry, localize))
        .filter((entry) => !entry.isDeleted);
      const changed: EbookId[] = [];
      for (const entry of entries) {
        const id = entry.id as EbookId;
        const previous = this.annotationVersions.get(id);
        const version = entry.summaryVersion ?? String(entry.counter);
        if (previous !== undefined && previous !== version) changed.push(id);
        this.annotationVersions.set(id, version);
      }
      // 失败后的局部刷新仍可展示缓存。首次扫描成功之前不能用空目录清除错误或替换书籍路由。
      if (this.catalogReady || items.length)
        this.update({ phase: 'ready', items, error: undefined });
      else this.update({ items });
      for (const id of changed) this.annotationsEmitter.fire(id);
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const session = this.requireSession();
    return this.operations.enqueue(async () => {
      if (session !== this.session) throw new Error(localize('error.synapseLibraryNotOpen'));
      return operation();
    });
  }

  private applySaved(session: EbookSession, saved: SavedEbook) {
    if (session !== this.session) return;
    const entry = ebookCatalogEntry(saved, localize);
    const items = this.state.items.filter((item) => item.id !== saved.id);
    if (!entry.isDeleted) items.push(entry);
    this.update({ items });
  }

  private edit(id: EbookId, change: EbookEdit) {
    const session = this.requireSession();
    return this.enqueue(async () => {
      if (change.kind === 'deleted' && !change.value) {
        await ensureLibraryCapacity(this.synapseService, this.accounts, this.analytics, {
          restore: 'ebooks',
          id,
        });
      }
      const saved = await session.ebooks.edit(id, change);
      this.applySaved(session, saved);
    });
  }

  coverUrl(entry: EbookCatalogEntry): string | undefined {
    const coverAsset = entry.coverAsset;
    const session = this.session;
    if (!coverAsset || !session) return undefined;
    const url = this.covers.get(coverAsset.id);
    if (url) return url;
    if (!this.coverLoads.has(coverAsset.id)) {
      const load = this.loadCover(session, entry.id, coverAsset)
        .catch(() => undefined)
        .finally(() => {
          if (this.coverLoads.get(coverAsset.id) === load) this.coverLoads.delete(coverAsset.id);
        });
      this.coverLoads.set(coverAsset.id, load);
    }
    return undefined;
  }

  private async loadCover(
    session: EbookSession,
    id: EbookId,
    coverAsset: NonNullable<EbookCatalogEntry['coverAsset']>,
  ) {
    const space: CacheNamespace = {
      scope: session.libraryScope,
      namespace: 'ebook-cover',
      schemaVersion: 1,
      maxBytes: 64 * 1024 * 1024,
    };
    let bytes = await this.cache
      .get<string>(space, coverAsset.id)
      .then((value) => value && decodeEbookBytes(value))
      .catch(() => undefined);
    if (!bytes || bytes.byteLength !== coverAsset.byteLength) {
      const loaded = await session.ebooks.readCover(id);
      if (!loaded || session !== this.session) return;
      bytes = new Uint8Array(loaded);
      void this.cache.set(space, coverAsset.id, encodeEbookBytes(bytes)).catch(() => undefined);
    }
    if (
      session !== this.session ||
      !this.state.items.some((entry) => entry.coverAsset?.id === coverAsset.id)
    )
      return;
    this.covers.set(
      coverAsset.id,
      URL.createObjectURL(new Blob([bytes], { type: coverAsset.mediaType })),
    );
    this.changeEmitter.fire();
  }

  async importFiles(
    files: readonly File[],
    onItem?: (index: number, item: EbookImportItem) => void,
    source: 'file' | 'upload_dialog' = 'file',
  ): Promise<readonly EbookImportItem[]> {
    const session = this.requireSession();
    const documents = session.ebooks;
    try {
      await documents.ready('import');
    } catch (cause) {
      throw new Error(localize('ebook.loadFailed'), { cause });
    }
    if (session !== this.session) throw new Error(localize('error.synapseLibraryNotOpen'));
    const sources = files.map((file) => ({
      fileName: file.name,
      mediaType: ebookMediaType(file) ?? '',
      bytes: async () => {
        if (!file.size) return new Uint8Array(0);
        return new Uint8Array(await file.arrayBuffer());
      },
      parse: async (hash: string, _signal?: AbortSignal, bytes?: Uint8Array) => {
        const resolved = bytes ?? new Uint8Array(await file.arrayBuffer());
        return parseEbookFile(createBytesEbookSource(hash, file.name, resolved));
      },
    }));
    const toImportItem = (
      item: Awaited<ReturnType<typeof importEbookSources>>[number],
    ): EbookImportItem =>
      item.status === 'error'
        ? {
            fileName: item.fileName,
            status: 'error',
            retryable: item.retryable,
            error: item.retryable
              ? localize('ebook.error.uploadUnavailable')
              : ebookErrorMessage(item.error),
          }
        : {
            fileName: item.fileName,
            status: item.status,
            ebookId: item.ebookId,
          };

    return session.lifecycle.batch(async () => {
      const results = await importEbookSources(documents, sources, {
        waitReady: false,
        uploadSignal: session.uploadSignal,
        translate: localize,
        enqueue: (fn) => this.enqueue(fn),
        ensureCapacity:
          source === 'upload_dialog'
            ? undefined
            : () =>
                ensureLibraryCapacity(this.synapseService, this.accounts, this.analytics, source),
        onRestoredDeleted: (saved) => this.applySaved(session, saved),
        onSaved: (saved) => this.applySaved(session, saved),
        onItem: (index, item) => onItem?.(index, toImportItem(item)),
      });
      return results.map(toImportItem);
    });
  }

  private readCachedChunk(
    session: EbookSession,
    id: EbookId,
    index: number,
    chunkKey: string,
    byteLength: number,
  ): Promise<Uint8Array> {
    if (session !== this.session) return session.ebooks.readChunk(id, index).catch(throwReadError);
    const cached = this.chunkCache.get(chunkKey);
    if (cached) {
      this.chunkCache.delete(chunkKey);
      this.chunkCache.set(chunkKey, cached);
      return cached.pending;
    }
    const pending = session.ebooks.readChunk(id, index).catch(throwReadError);
    if (byteLength <= MAX_CHUNK_CACHE_BYTES) {
      const entry = { bytes: byteLength, pending };
      this.chunkCache.set(chunkKey, entry);
      this.chunkCacheBytes += byteLength;
      pending.catch(() => {
        if (this.chunkCache.get(chunkKey) !== entry) return;
        this.chunkCache.delete(chunkKey);
        this.chunkCacheBytes -= entry.bytes;
      });
      while (this.chunkCacheBytes > MAX_CHUNK_CACHE_BYTES && this.chunkCache.size > 1) {
        const oldestKey = this.chunkCache.keys().next().value;
        if (oldestKey === undefined) break;
        const oldest = this.chunkCache.get(oldestKey);
        this.chunkCache.delete(oldestKey);
        if (oldest) this.chunkCacheBytes -= oldest.bytes;
      }
    }
    return pending;
  }

  async open(id: EbookId): Promise<OpenedEbook> {
    const session = this.requireSession();
    await this.operations.flush();
    const documents = session.ebooks;
    const result = await documents.readEbook(id).catch(throwReadError);
    if (result.status !== 'ready') throw new EbookNotDownloadedError(localize);
    if (
      !isSupportedEbookFileType(result.metadata.fileType) ||
      !isSupportedEbookLayout(result.metadata.layout)
    )
      throw new Error(localize('ebook.error.unsupportedVersion'));
    if (session !== this.session) throw new Error(localize('error.synapseLibraryNotOpen'));
    const readingProgress =
      this.progress?.resolve(id, result.readingProgress) ?? result.readingProgress;
    const chunks = result.fileAsset.chunks;
    const chunkSizes = chunks.map((chunk) => chunk.byteLength);
    let prefetchChunks: number[] | undefined;
    if (result.metadata.fileType === 'pdf' && chunkSizes.length > 0) {
      const targets = [0];
      if (chunkSizes.length > 1) targets.push(chunkSizes.length - 1);
      const ratio = readingProgress?.anchor.ratio;
      if (ratio !== undefined && ratio > 0 && ratio < 1 && chunkSizes.length > 2) {
        const totalBytes = chunkSizes.reduce((sum, value) => sum + value, 0);
        const targetOffset = Math.floor(totalBytes * ratio);
        let offset = 0;
        for (let i = 0; i < chunkSizes.length; i++) {
          offset += chunkSizes[i]!;
          if (targetOffset < offset) {
            if (!targets.includes(i)) targets.push(i);
            break;
          }
        }
      }
      prefetchChunks = targets;
    }
    return {
      id,
      metadata: result.metadata,
      annotations: result.annotations,
      readingProgress,
      readerCache: createEbookCache(this.cache, session.libraryScope),
      source: createChunkedEbookSource({
        id: result.fileAsset.id,
        fileName: result.metadata.fileName || `${id}.${result.metadata.fileType}`,
        chunkSizes,
        prefetchChunks,
        readChunk: (index) => {
          const chunk = chunks[index];
          if (!chunk) return documents.readChunk(id, index).catch(throwReadError);
          return this.readCachedChunk(session, id, index, chunk.id, chunk.byteLength);
        },
      }),
    };
  }

  async readUpdates(id: EbookId) {
    const result = await this.requireSession().ebooks.readEbook(id).catch(throwReadError);
    return result.status === 'ready' ? result : undefined;
  }

  async createAnnotation(id: EbookId, input: EbookAnnotationInput): Promise<EbookAnnotation> {
    const annotation = buildEbookAnnotation(input, { generateId: randomUuid, now: Date.now });
    await this.edit(id, { kind: 'addAnnotation', annotation });
    this.annotationsEmitter.fire(id);
    return annotation;
  }

  async updateAnnotation(id: EbookId, annotationId: string, changes: EbookAnnotationChanges) {
    await this.edit(id, { kind: 'editAnnotation', id: annotationId, changes });
    this.annotationsEmitter.fire(id);
  }

  async deleteAnnotation(id: EbookId, annotationId: string) {
    await this.edit(id, { kind: 'deleteAnnotation', id: annotationId, deleted: true });
    this.annotationsEmitter.fire(id);
    return async () => {
      await this.edit(id, { kind: 'deleteAnnotation', id: annotationId, deleted: false });
      this.annotationsEmitter.fire(id);
    };
  }

  private createProgress(session: EbookSession): EbookProgressController {
    return createEbookProgressController({
      libraryScope: session.libraryScope,
      clientId: this.clientId.clientId,
      progressCache: browserEbookProgressCache,
      save: (id, progress) => this.edit(id, { kind: 'readingProgress', progress }),
      onCached: () => this.update({ items: this.state.items }),
    });
  }

  updateReadingProgress(id: EbookId, anchor: EbookReadingProgressAnchor) {
    this.progress?.record(id, anchor);
  }

  private readonly saveProgress = () => {
    void this.flushReadingProgress().catch(() => undefined);
  };

  async flushReadingProgress() {
    await this.progress?.flush();
  }

  async updateTitle(title: string, id: EbookId) {
    const trimmed = title.trim();
    if (!trimmed) return;
    await this.edit(id, { kind: 'title', value: trimmed });
  }

  async updateFavorite(isFavorite: boolean, id: EbookId) {
    await this.edit(id, { kind: 'favorite', value: isFavorite });
  }

  async deleteEbook(id: EbookId) {
    await this.edit(id, { kind: 'deleted', value: true });
    return async () => {
      await this.edit(id, { kind: 'deleted', value: false });
    };
  }

  async sync() {
    const session = this.session;
    if (session) await this.loadCatalog(session, () => session.lifecycle.sync());
  }

  private async initializeDocuments() {
    const session = this.session;
    if (!session) return;
    await this.operations.flush();
    if (session !== this.session) return;
    await this.loadCatalog(session, async () => {
      await session.ebooks.ready();
      if (session === this.session) await this.refresh(true);
    });
  }

  private async loadCatalog(session: EbookSession, load: () => Promise<void>) {
    if (this.state.phase === 'error') this.update({ phase: 'loading', error: undefined });
    try {
      await load();
    } catch (error) {
      const localized = toSyncError(error);
      if (session === this.session && this.state.phase !== 'ready' && !this.state.items.length)
        this.update({ phase: 'error', error: localized.message });
      throw localized;
    }
  }
}
