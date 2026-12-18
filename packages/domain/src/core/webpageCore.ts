import { contentHash, MissingAssetChunkError, type AssetRef } from '@hamsterbase-modules/synapse';
import {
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
  type DomainTranslatePort,
} from '../ports';
import { DomainError, WebpageNotDownloadedError } from '../model/errors';
import { webpageId, type WebpageId } from '../model/ids';
import {
  SmartViewDocument,
  type ViewData,
  type ViewEdit,
  type WebpageAnnotationCollection,
} from '../model/smartView';
import {
  readTranslationConfig,
  writeTranslationConfig,
  type TranslationConfig,
  type TranslationSettingsUpdate,
} from '../model/translation';
import {
  catalogBookmark,
  catalogEntry,
  collectAssetOwners,
  parseHttpUrl,
  snapshotFileName,
  WebpageDocument,
  type DocumentChangeScope,
  type DocumentSyncScope,
  type LibraryDocumentEntry,
  type ReadWebpageResult,
  type SavedWebpage,
  type StoredSnapshot,
  type StoredWebpageInfo,
  type WebpageAnnotation,
  type WebpageAnnotationInput,
  type WebpageCatalogSummary,
  type WebpageEdit,
  type WebpageInput,
  type WebpageSnapshotFormat,
  type WebpageUrlInput,
} from '../model/webpage';

export interface WebpageDuplicateCheckResult {
  readonly contentId: string;
  readonly duplicate: boolean;
  readonly duplicateWebpageId?: WebpageId;
  readonly restore?: {
    readonly id: WebpageId;
    readonly title: string;
    readonly url: string;
  };
}

export interface SaveUrlOptions {
  readonly maxActiveWebpages?: number;
}

export interface SaveUrlResult {
  readonly id: WebpageId;
  readonly duplicate: boolean;
  readonly restored: boolean;
  readonly webpage: SavedWebpage;
}

export interface SaveCaptureOptions {
  readonly maxActiveWebpages?: number;
  readonly createdAt?: number;
}

export interface SaveCaptureResult {
  readonly id: WebpageId;
  readonly status: 'created' | 'upgraded' | 'restored' | 'duplicate';
  readonly webpage?: SavedWebpage;
}

export interface WebpageSnapshotBytesInput {
  readonly bytes: Uint8Array;
  readonly format: WebpageSnapshotFormat;
  readonly fileName: string;
  readonly mediaType: string;
  readonly title: string;
  readonly url: string;
  readonly createdAt: number;
  readonly isFavorite?: boolean;
  readonly isRead?: boolean;
  readonly tags?: readonly string[];
  readonly annotations?: readonly WebpageAnnotation[];
  readonly expectedContentId?: string;
  readonly legacyBookmarkUrl?: string;
  readonly signal?: AbortSignal;
}

export type WebpageSnapshotBytesResult =
  | { readonly status: 'done'; readonly webpageId: WebpageId }
  | {
      readonly status: 'ignored';
      readonly duplicateWebpageId?: WebpageId;
      readonly reason: 'duplicate-asset';
    };

export interface WebpageBatchImporter {
  existingAssetIds(): Promise<Set<string>>;
  saveWebpage(
    input: WebpageInput,
    bytes: Uint8Array,
    fileName: string,
    mediaType: string,
  ): Promise<SavedWebpage>;
  saveUrl(input: WebpageUrlInput): Promise<SavedWebpage>;
  flush(): Promise<void>;
}

/** 可跨进程/IPC 序列化的最小网页仓库端口（Web 直连与 Electron IPC 代理均实现此接口）。 */
export interface WebpageRepositoryPort {
  ready?(): Promise<void>;
  entries(): Promise<readonly LibraryDocumentEntry[]>;
  entry(id: WebpageId): Promise<LibraryDocumentEntry | undefined>;
  readWebpage(id: WebpageId): Promise<ReadWebpageResult>;
  readWebpageInfo(id: WebpageId): Promise<StoredWebpageInfo>;
  readAllAnnotations(): Promise<readonly WebpageAnnotationCollection[]>;
  snapshot(id: WebpageId, allowDeleted: boolean): Promise<StoredSnapshot>;
  localSnapshot?(id: WebpageId, asset: string): Promise<StoredSnapshot | undefined>;
  importUrl(input: WebpageUrlInput): Promise<SavedWebpage>;
  importWebpage(
    input: WebpageInput,
    bytes: Uint8Array,
    fileName: string,
    mediaType: string,
  ): Promise<SavedWebpage>;
  replaceSnapshot(
    id: WebpageId,
    snapshot: StoredSnapshot,
    restore?: boolean,
  ): Promise<SavedWebpage>;
  edit(id: WebpageId, change: WebpageEdit): Promise<SavedWebpage>;
  download(id: WebpageId): Promise<void>;
  fixSummary(id?: WebpageId): Promise<readonly string[]>;
  sync(scope?: DocumentSyncScope): Promise<void>;
  readTranslationConfig(): Promise<TranslationConfig>;
  saveTranslationConfig(update: TranslationSettingsUpdate): Promise<TranslationConfig>;
  views(): Promise<ViewData>;
  editView(edit: ViewEdit): Promise<{ data: ViewData; created?: string; changed: boolean }>;
}

export interface WebpageDomain extends WebpageRepositoryPort {
  onDocumentsChanged(listener: (scope: DocumentChangeScope) => void): () => void;
  onAnyChange(listener: (scope: DocumentChangeScope, source: 'local' | 'sync') => void): () => void;
  ready(): Promise<void>;
  localSnapshot(id: WebpageId, asset: string): Promise<StoredSnapshot | undefined>;
  getSnapshotAsset(id: WebpageId): Promise<AssetRef | undefined>;
  repairSnapshot(id: WebpageId, bytes: Uint8Array): Promise<SavedWebpage>;
  createAnnotation(
    id: WebpageId,
    input: WebpageAnnotationInput,
  ): Promise<{ readonly webpage: SavedWebpage; readonly annotation: WebpageAnnotation }>;
  checkSnapshotDuplicate(bytes: Uint8Array): Promise<WebpageDuplicateCheckResult>;
  saveUrlWithDedup(input: WebpageUrlInput, options?: SaveUrlOptions): Promise<SaveUrlResult>;
  saveCapture(
    input: WebpageUrlInput,
    snapshot: StoredSnapshot,
    options?: SaveCaptureOptions,
  ): Promise<SaveCaptureResult>;
  getExistingSnapshotAssetIds(): Promise<Set<string>>;
  importSnapshotBytes(
    input: WebpageSnapshotBytesInput,
    existingAssetIds?: Set<string>,
  ): Promise<WebpageSnapshotBytesResult>;
  createBatchImporter(): WebpageBatchImporter;
  syncRemote(id?: WebpageId): Promise<void>;
  dispose(): void;
}

const DEFAULT_CLOCK: DomainClock = Object.freeze({
  generateId: defaultGenerateId,
  now: defaultNow,
  translate: defaultTranslate,
});

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new Error('Operation aborted');
}

async function ensureRepoReady(repo: Pick<WebpageRepositoryPort, 'ready'>): Promise<void> {
  if (!repo.ready) return;
  try {
    await repo.ready();
  } catch (error) {
    if (!isStorageUnavailableError(error)) throw error;
  }
}

async function findRepoWebpageByUrl(
  repo: Pick<WebpageRepositoryPort, 'entries'>,
  normalizedUrl: string,
): Promise<LibraryDocumentEntry | undefined> {
  const matches = (await repo.entries()).filter(
    ({ summary }) => typeof summary.url === 'string' && parseHttpUrl(summary.url) === normalizedUrl,
  );
  return (
    matches.find(({ summary }) => summary.isDeleted !== 1) ??
    matches.find(({ summary }) => summary.fileType === 'url')
  );
}

async function ensureRepoCapacity(
  repo: Pick<WebpageRepositoryPort, 'entries'>,
  options?: {
    readonly maxActiveWebpages?: number;
    readonly ensureCapacity?: () => void | Promise<void>;
    readonly translate?: DomainTranslatePort;
  },
): Promise<void> {
  if (options?.ensureCapacity) {
    await options.ensureCapacity();
    return;
  }
  const limit = options?.maxActiveWebpages;
  if (limit === undefined) return;
  const activeCount = (await repo.entries()).filter(
    ({ summary }) => summary.isDeleted !== 1,
  ).length;
  if (activeCount >= limit) {
    throw new DomainError(
      'account.limitReached',
      { limit },
      options?.translate ?? defaultTranslate,
    );
  }
}

export function buildWebpageAnnotation(
  input: WebpageAnnotationInput,
  clock: Pick<DomainClock, 'generateId' | 'now'> = DEFAULT_CLOCK,
): WebpageAnnotation {
  const timestamp = clock.now();
  return {
    id: clock.generateId(),
    before: input.before,
    text: input.text,
    after: input.after,
    color: input.color ?? 'yellow',
    note: input.note ?? '',
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function checkWebpageSnapshotDuplicate(
  repo: Pick<WebpageRepositoryPort, 'ready' | 'entries'>,
  bytesOrContentId: Uint8Array | string,
  options?: {
    readonly translate?: DomainTranslatePort;
    readonly waitReady?: boolean;
  },
): Promise<WebpageDuplicateCheckResult> {
  const translate = options?.translate ?? defaultTranslate;
  if (options?.waitReady !== false) await ensureRepoReady(repo);
  const [contentId, entries] = await Promise.all([
    typeof bytesOrContentId === 'string' ? bytesOrContentId : contentHash(bytesOrContentId),
    repo.entries(),
  ]);
  const owner = collectAssetOwners(entries, translate).get(contentId);
  if (!owner) return { contentId, duplicate: false };
  if (owner.summary.isDeleted === 1) {
    return {
      contentId,
      duplicate: false,
      restore: { id: owner.id, title: owner.summary.title, url: owner.summary.url },
    };
  }
  return { contentId, duplicate: true, duplicateWebpageId: owner.id };
}

export async function saveWebpageUrlWithDedup(
  repo: Pick<WebpageRepositoryPort, 'ready' | 'entries' | 'edit' | 'importUrl'>,
  input: WebpageUrlInput,
  options?: SaveUrlOptions & {
    readonly ensureCapacity?: () => void | Promise<void>;
    readonly translate?: DomainTranslatePort;
    readonly waitReady?: boolean;
  },
): Promise<SaveUrlResult> {
  const translate = options?.translate ?? defaultTranslate;
  const url = parseHttpUrl(input.url);
  if (!url) throw new DomainError('import.invalidUrl', undefined, translate);
  if (options?.waitReady !== false) await ensureRepoReady(repo);
  const existing = await findRepoWebpageByUrl(repo, url);
  if (existing && existing.summary.isDeleted !== 1) {
    const id = catalogEntry(existing, translate).id;
    return {
      id,
      duplicate: true,
      restored: false,
      webpage: { id, summary: existing.summary as WebpageCatalogSummary },
    };
  }
  await ensureRepoCapacity(repo, options);
  if (existing) {
    const id = catalogEntry(existing, translate).id;
    const webpage = await repo.edit(id, { kind: 'deleted', value: false });
    return { id: webpage.id, duplicate: false, restored: true, webpage };
  }
  const webpage = await repo.importUrl({
    ...input,
    url,
    title: input.title.trim() || new URL(url).hostname,
  });
  return { id: webpage.id, duplicate: false, restored: false, webpage };
}

export async function saveWebpageCapture(
  repo: Pick<
    WebpageRepositoryPort,
    'ready' | 'entries' | 'edit' | 'replaceSnapshot' | 'importWebpage'
  >,
  input: WebpageUrlInput,
  snapshotOrLoader: StoredSnapshot | (() => StoredSnapshot | Promise<StoredSnapshot>),
  options?: SaveCaptureOptions & {
    readonly ensureCapacity?: () => void | Promise<void>;
    readonly storeNew?: (
      normalized: { readonly url: string; readonly title: string },
      snapshot: StoredSnapshot,
    ) => Promise<SavedWebpage>;
    readonly clock?: Pick<DomainClock, 'now' | 'translate'>;
    readonly waitReady?: boolean;
  },
): Promise<SaveCaptureResult> {
  const translate = options?.clock?.translate ?? defaultTranslate;
  const now = options?.clock?.now ?? defaultNow;
  const url = parseHttpUrl(input.url);
  if (!url) throw new DomainError('import.invalidUrl', undefined, translate);
  if (options?.waitReady !== false) await ensureRepoReady(repo);
  const existing = await findRepoWebpageByUrl(repo, url);
  if (existing && existing.summary.isDeleted !== 1 && existing.summary.fileType !== 'url') {
    throw new DomainError('import.alreadySnapshot', undefined, translate);
  }
  const snapshot =
    typeof snapshotOrLoader === 'function' ? await snapshotOrLoader() : snapshotOrLoader;
  if (existing) {
    const restore = existing.summary.isDeleted === 1;
    if (restore) await ensureRepoCapacity(repo, { ...options, translate });
    const id = catalogEntry(existing, translate).id;
    const webpage = await repo.replaceSnapshot(id, snapshot, restore);
    return { id: webpage.id, status: restore ? 'restored' : 'upgraded', webpage };
  }
  const contentId = await contentHash(snapshot.bytes);
  const owner = collectAssetOwners(await repo.entries(), translate).get(contentId);
  if (owner && owner.summary.isDeleted !== 1) {
    return { id: owner.id, status: 'duplicate' };
  }
  await ensureRepoCapacity(repo, { ...options, translate });
  if (owner) {
    const webpage = await repo.edit(owner.id, { kind: 'deleted', value: false });
    return { id: webpage.id, status: 'restored', webpage };
  }
  const normalizedTitle = input.title.trim() || new URL(url).hostname;
  const webpage = options?.storeNew
    ? await options.storeNew({ url, title: normalizedTitle }, snapshot)
    : await repo.importWebpage(
        {
          title: normalizedTitle,
          url,
          createdAt: options?.createdAt ?? input.createdAt ?? now(),
          fileType: snapshot.format,
          size: snapshot.bytes.byteLength,
          isFavorite: input.isFavorite,
          isRead: input.isRead,
          tags: input.tags,
          annotations: input.annotations,
        },
        snapshot.bytes,
        snapshot.fileName,
        snapshot.mediaType,
      );
  return { id: webpage.id, status: 'created', webpage };
}

export async function getExistingWebpageSnapshotAssetIds(
  repo: Pick<WebpageRepositoryPort, 'ready' | 'entries'>,
  options?: { readonly waitReady?: boolean },
): Promise<Set<string>> {
  if (options?.waitReady !== false) await ensureRepoReady(repo);
  const entries = await repo.entries();
  const ids = new Set<string>();
  for (const { summary } of entries) {
    if (summary.isDeleted === 1) continue;
    if (typeof summary.snapshotAssetId === 'string') ids.add(summary.snapshotAssetId);
    if (typeof summary.importContentId === 'string') ids.add(summary.importContentId);
  }
  return ids;
}

export async function importWebpageSnapshotBytes(
  repo: Pick<WebpageRepositoryPort, 'ready' | 'entries' | 'importUrl' | 'importWebpage'>,
  input: WebpageSnapshotBytesInput,
  existingAssetIds?: Set<string>,
  options?: {
    readonly translate?: DomainTranslatePort;
    readonly enqueue?: <T>(fn: () => Promise<T>) => Promise<T>;
    readonly onSaved?: (saved: SavedWebpage) => void | Promise<void>;
  },
): Promise<WebpageSnapshotBytesResult> {
  const translate = options?.translate ?? defaultTranslate;
  throwIfAborted(input.signal);
  const contentId = await contentHash(input.bytes);
  throwIfAborted(input.signal);
  if (
    input.expectedContentId &&
    contentId.toLowerCase() !== input.expectedContentId.toLowerCase()
  ) {
    throw new DomainError('hamsterbaseImport.contentMismatch', undefined, translate);
  }
  if (existingAssetIds?.has(contentId)) {
    return { status: 'ignored', reason: 'duplicate-asset' };
  }
  const run = async (): Promise<WebpageSnapshotBytesResult> => {
    throwIfAborted(input.signal);
    const seen = existingAssetIds ?? (await getExistingWebpageSnapshotAssetIds(repo));
    if (seen.has(contentId)) {
      return { status: 'ignored', reason: 'duplicate-asset' };
    }
    throwIfAborted(input.signal);
    let saved: SavedWebpage;
    if (input.legacyBookmarkUrl) {
      const parsedBookmarkUrl = parseHttpUrl(input.legacyBookmarkUrl);
      if (!parsedBookmarkUrl) {
        throw new DomainError('import.invalidUrl', undefined, translate);
      }
      saved = await repo.importUrl({
        url: parsedBookmarkUrl,
        title: input.title.trim() || new URL(parsedBookmarkUrl).hostname,
        createdAt: input.createdAt,
        isFavorite: input.isFavorite,
        isRead: input.isRead,
        tags: input.tags,
        annotations: input.annotations,
        importContentId: contentId,
      });
    } else {
      saved = await repo.importWebpage(
        {
          title: input.title,
          url: input.url,
          createdAt: input.createdAt,
          fileType: input.format,
          size: input.bytes.byteLength,
          isFavorite: input.isFavorite,
          isRead: input.isRead,
          tags: input.tags,
          annotations: input.annotations,
        },
        input.bytes,
        input.fileName,
        input.mediaType,
      );
    }
    seen.add(contentId);
    await options?.onSaved?.(saved);
    return { status: 'done', webpageId: saved.id };
  };
  return options?.enqueue ? options.enqueue(run) : run();
}

export class WebpageCore implements WebpageDomain {
  private readonly writeQueue = new OperationQueue();
  private readonly unregisterLifecycle?: () => void;

  constructor(
    private readonly namespace: RuntimeNamespace,
    private readonly clock: DomainClock,
    private readonly options: {
      readonly offlineBookmarkFallback?: boolean;
      readonly lifecycle?: SyncLifecycle;
    } = {},
  ) {
    this.unregisterLifecycle = options.lifecycle?.register({
      flush: () => this.writeQueue.flush(),
    });
  }

  dispose(): void {
    this.unregisterLifecycle?.();
  }

  private toId(raw: string): WebpageId {
    return webpageId(raw, this.clock.translate);
  }

  private toScope(event: {
    readonly kind: 'items' | 'global' | 'full';
    readonly ids?: readonly string[];
    readonly failedIds?: readonly string[];
  }): DocumentChangeScope {
    if (event.kind === 'items') {
      const ids = event.ids ?? [];
      if (ids.length === 1) return { kind: 'item', id: this.toId(ids[0]!) };
      return { kind: 'items', ids: ids.map((id) => this.toId(id)) };
    }
    if (event.kind === 'full' && event.failedIds?.length) {
      return { kind: 'full', failedIds: event.failedIds.map((id) => this.toId(id)) };
    }
    return { kind: event.kind };
  }

  onDocumentsChanged(listener: (scope: DocumentChangeScope) => void): () => void {
    return this.namespace.onChange((event) => {
      if (event.source !== 'sync') return;
      listener(this.toScope(event));
    });
  }

  onAnyChange(
    listener: (scope: DocumentChangeScope, source: 'local' | 'sync') => void,
  ): () => void {
    return this.namespace.onChange((event) => {
      listener(this.toScope(event), event.source);
    });
  }

  ready(): Promise<void> {
    return this.namespace.ensureInitialSync();
  }

  entries(): Promise<readonly LibraryDocumentEntry[]> {
    return this.namespace.entries();
  }

  entry(id: WebpageId): Promise<LibraryDocumentEntry | undefined> {
    return this.namespace.entry(id);
  }

  private async unavailable(id: WebpageId, cause?: ItemUnavailableError): Promise<never> {
    if ((await this.namespace.entry(id))?.remoteOnly) {
      throw new WebpageNotDownloadedError(this.clock.translate, cause ? { cause } : undefined);
    }
    throw new DomainError(
      'error.webpageContentMissing',
      { webpageId: id },
      this.clock.translate,
      cause ? { cause } : undefined,
    );
  }

  private async document(id: WebpageId): Promise<WebpageDocument> {
    const doc = await this.namespace.get(id);
    if (!doc) return this.unavailable(id);
    return new WebpageDocument(doc, this.clock);
  }

  importUrl(input: WebpageUrlInput): Promise<SavedWebpage> {
    return this.save(WebpageDocument.createUrl(input, this.clock.now(), this.clock));
  }

  async replaceSnapshot(
    id: WebpageId,
    { bytes, format, fileName, mediaType }: StoredSnapshot,
    restore = false,
  ): Promise<SavedWebpage> {
    return this.modify(
      id,
      async (doc) => {
        if (doc.getFileType() !== 'url') {
          throw new DomainError('import.alreadySnapshot', undefined, this.clock.translate);
        }
        const asset = await this.namespace.uploadAsset(bytes, { fileName, mediaType });
        doc.replaceSnapshot(asset, format, bytes.byteLength);
        if (restore) doc.setDeleted(false);
        doc.commit();
      },
      false,
      restore ? (doc) => doc.isDeleted() : undefined,
    );
  }

  async repairSnapshot(id: WebpageId, bytes: Uint8Array): Promise<SavedWebpage> {
    const hash = await contentHash(bytes);
    const { summary } = await this.namespace
      .update(id, () => {}, { verifyAssets: new Map([[hash, bytes]]) })
      .catch((error: unknown) => {
        if (error instanceof ItemUnavailableError && error.id === id) {
          return this.unavailable(id, error);
        }
        throw error;
      });
    return { id, summary: summary as WebpageCatalogSummary };
  }

  async importWebpage(
    input: WebpageInput,
    bytes: Uint8Array,
    fileName: string,
    mediaType: string,
  ): Promise<SavedWebpage> {
    const asset = await this.namespace.uploadAsset(bytes, { fileName, mediaType });
    return this.save(WebpageDocument.create(input, asset, this.clock.now(), this.clock));
  }

  private async save(document: WebpageDocument): Promise<SavedWebpage> {
    const id = document.getId();
    const { summary } = await this.namespace.create(id, document.commit());
    return { id, summary: summary as WebpageCatalogSummary };
  }

  private async modify(
    id: WebpageId,
    edit: (doc: WebpageDocument) => void | Promise<void>,
    deferSync = false,
    refreshBeforeWrite?: (doc: WebpageDocument) => boolean,
  ): Promise<SavedWebpage> {
    const { summary } = await this.namespace
      .update(id, (doc) => edit(new WebpageDocument(doc, this.clock)), {
        deferSync,
        refreshBeforeWrite:
          refreshBeforeWrite && ((doc) => refreshBeforeWrite(new WebpageDocument(doc, this.clock))),
      })
      .catch((error: unknown) => {
        if (error instanceof ItemUnavailableError && error.id === id) {
          return this.unavailable(id, error);
        }
        throw error;
      });
    return { id, summary: summary as WebpageCatalogSummary };
  }

  async edit(id: WebpageId, change: WebpageEdit): Promise<SavedWebpage> {
    return this.modify(
      id,
      (doc) => {
        switch (change.kind) {
          case 'title':
            doc.updateTitle(change.value);
            break;
          case 'url':
            doc.updateUrl(change.value);
            break;
          case 'addTag':
            doc.addTag(change.value);
            break;
          case 'removeTag':
            doc.removeTag(change.value);
            break;
          case 'read':
            doc.updateReadState(change.value);
            break;
          case 'opened':
            if (doc.markOpened()) doc.commit({ touch: false });
            return;
          case 'favorite':
            doc.updateFavorite(change.value);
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
          case 'deleted':
            doc.setDeleted(change.value);
            break;
          default:
            throw new DomainError(
              'error.unknownDocumentOperation',
              undefined,
              this.clock.translate,
            );
        }
        doc.commit();
      },
      change.kind === 'opened' || change.kind === 'readingProgress',
      change.kind === 'deleted' ? (doc) => doc.isDeleted() !== change.value : undefined,
    );
  }

  async createAnnotation(
    id: WebpageId,
    input: WebpageAnnotationInput,
  ): Promise<{ readonly webpage: SavedWebpage; readonly annotation: WebpageAnnotation }> {
    const annotation = buildWebpageAnnotation(input, this.clock);
    const webpage = await this.edit(id, { kind: 'addAnnotation', annotation });
    return { webpage, annotation };
  }

  async readWebpageInfo(id: WebpageId): Promise<StoredWebpageInfo> {
    try {
      return this.info(await this.document(id));
    } catch (error) {
      if (this.options.offlineBookmarkFallback && error instanceof WebpageNotDownloadedError) {
        const bookmark = catalogBookmark(await this.namespace.entry(id), this.clock.translate);
        if (bookmark) return bookmark;
      }
      throw error;
    }
  }

  async readAllAnnotations(): Promise<readonly WebpageAnnotationCollection[]> {
    const ids = (await this.entries())
      .filter((entry) => entry.summary.isDeleted !== 1)
      .map((entry) => entry.id);
    return this.namespace.mapPrimary(ids, (item, id) => {
      const doc = new WebpageDocument(item, this.clock);
      if (doc.isDeleted()) return;
      const annotations = doc.getAnnotations();
      if (annotations.length) return { webpageId: this.toId(id), annotations };
    });
  }

  private info(doc: WebpageDocument): StoredWebpageInfo {
    return {
      id: doc.getId(),
      summary: doc.getSummary(),
      annotations: doc.getAnnotations(),
      readingProgress: doc.getReadingProgress(),
    };
  }

  async getSnapshotAsset(id: WebpageId): Promise<AssetRef | undefined> {
    return (await this.document(id)).getSnapshotAsset();
  }

  readonly localSnapshot = async (
    id: WebpageId,
    asset: string,
  ): Promise<StoredSnapshot | undefined> => {
    const item = await this.namespace.getPrimary(id);
    if (!item) return undefined;
    const doc = new WebpageDocument(item, this.clock);
    if (doc.isDeleted() || doc.getSnapshotAsset()?.id !== asset) return undefined;
    try {
      return await this.readSnapshot(doc, true);
    } catch (error) {
      if (error instanceof MissingAssetChunkError) return undefined;
      throw error;
    }
  };

  async snapshot(id: WebpageId, allowDeleted: boolean): Promise<StoredSnapshot> {
    let doc: WebpageDocument;
    try {
      doc = await this.document(id);
    } catch (error) {
      if (this.options.offlineBookmarkFallback && error instanceof WebpageNotDownloadedError) {
        const bookmark = catalogBookmark(await this.namespace.entry(id), this.clock.translate);
        if (bookmark && (allowDeleted || !bookmark.summary.isDeleted)) {
          throw new DomainError('import.noSnapshot', undefined, this.clock.translate, {
            cause: error,
          });
        }
      }
      throw error;
    }
    if (doc.isDeleted() && !allowDeleted) {
      throw new DomainError('error.webpageContentMissing', { webpageId: id }, this.clock.translate);
    }
    return this.readSnapshot(doc);
  }

  async readWebpage(id: WebpageId): Promise<ReadWebpageResult> {
    const result = await this.namespace.read(
      id,
      async (item) => {
        const doc = new WebpageDocument(item, this.clock);
        return {
          ...this.info(doc),
          snapshot: doc.getFileType() === 'url' ? undefined : await this.readSnapshot(doc),
        };
      },
      (entry) => catalogBookmark(entry, this.clock.translate),
    );
    if (result.status === 'missing') {
      throw new DomainError('error.webpageContentMissing', { webpageId: id }, this.clock.translate);
    }
    return result.status === 'ready' ? { status: 'ready', ...result.value } : result;
  }

  private async readSnapshot(doc: WebpageDocument, localOnly = false): Promise<StoredSnapshot> {
    const id = doc.getId();
    const asset = doc.getSnapshotAsset();
    const format = doc.getFileType();
    if (format === 'url') {
      throw new DomainError('import.noSnapshot', undefined, this.clock.translate);
    }
    if (!asset) {
      throw new DomainError('error.webpageContentMissing', { webpageId: id }, this.clock.translate);
    }
    return {
      bytes: await this.namespace.readAsset(asset, localOnly || { id }),
      format,
      fileName: snapshotFileName(doc.getSummary().title, asset.fileName, id, format),
      mediaType:
        asset.mediaType ||
        { html: 'text/html', mhtml: 'multipart/related', webarchive: 'application/x-webarchive' }[
          format
        ],
    };
  }

  checkSnapshotDuplicate(bytes: Uint8Array): Promise<WebpageDuplicateCheckResult> {
    return this.writeQueue.enqueue(() =>
      checkWebpageSnapshotDuplicate(this, bytes, { translate: this.clock.translate }),
    );
  }

  saveUrlWithDedup(input: WebpageUrlInput, options?: SaveUrlOptions): Promise<SaveUrlResult> {
    return this.writeQueue.enqueue(() =>
      saveWebpageUrlWithDedup(this, input, {
        ...options,
        translate: this.clock.translate,
      }),
    );
  }

  saveCapture(
    input: WebpageUrlInput,
    snapshot: StoredSnapshot,
    options?: SaveCaptureOptions,
  ): Promise<SaveCaptureResult> {
    return this.writeQueue.enqueue(() =>
      saveWebpageCapture(this, input, snapshot, {
        ...options,
        clock: this.clock,
      }),
    );
  }

  getExistingSnapshotAssetIds(): Promise<Set<string>> {
    return getExistingWebpageSnapshotAssetIds(this);
  }

  importSnapshotBytes(
    input: WebpageSnapshotBytesInput,
    existingAssetIds?: Set<string>,
  ): Promise<WebpageSnapshotBytesResult> {
    return importWebpageSnapshotBytes(this, input, existingAssetIds, {
      translate: this.clock.translate,
      enqueue: (fn) => this.writeQueue.enqueue(fn),
    });
  }

  createBatchImporter(): WebpageBatchImporter {
    const save = async (doc: WebpageDocument): Promise<SavedWebpage> => {
      const id = doc.getId();
      await this.namespace.createInBatch(id, doc.commit());
      return { id, summary: doc.getSummary() };
    };
    return {
      existingAssetIds: () => getExistingWebpageSnapshotAssetIds(this),
      saveWebpage: async (input, bytes, fileName, mediaType) =>
        save(
          WebpageDocument.create(
            input,
            await this.namespace.uploadAsset(bytes, { fileName, mediaType }),
            this.clock.now(),
            this.clock,
          ),
        ),
      saveUrl: (input) => save(WebpageDocument.createUrl(input, this.clock.now(), this.clock)),
      flush: () => this.namespace.flushBatch(),
    };
  }

  async download(id: WebpageId): Promise<void> {
    try {
      await this.namespace.sync(id);
      await this.namespace.download(id);
    } catch (error) {
      if (error instanceof ItemUnavailableError && error.id === id) {
        throw new DomainError(
          'error.webpageContentMissing',
          { webpageId: id },
          this.clock.translate,
          { cause: error },
        );
      }
      throw error;
    }
  }

  fixSummary(id?: WebpageId): Promise<readonly string[]> {
    return this.namespace.fixSummary(id);
  }

  sync(scope?: DocumentSyncScope): Promise<void> {
    return this.namespace.refresh(scope);
  }

  syncRemote(id?: WebpageId): Promise<void> {
    return this.namespace.sync(id);
  }

  async readTranslationConfig(): Promise<TranslationConfig> {
    return readTranslationConfig(await this.namespace.getGlobal(), this.clock.translate);
  }

  async saveTranslationConfig(update: TranslationSettingsUpdate): Promise<TranslationConfig> {
    return this.namespace.updateGlobal((doc) =>
      writeTranslationConfig(doc, update, this.clock.translate),
    );
  }

  async views(): Promise<ViewData> {
    const model = new SmartViewDocument(await this.namespace.getGlobal(), this.clock);
    return { views: model.views(), builtinSorts: model.builtinSorts() };
  }

  async editView(edit: ViewEdit): Promise<{ data: ViewData; created?: string; changed: boolean }> {
    return this.namespace.updateGlobal((doc) => {
      const model = new SmartViewDocument(doc, this.clock);
      let created: string | undefined;
      switch (edit.kind) {
        case 'create':
          created = model.create(edit.input);
          break;
        case 'update':
          model.update(edit.id, edit.patch);
          break;
        case 'delete':
          model.delete(edit.id);
          break;
        case 'move':
          model.move(edit.id, edit.index);
          break;
        case 'sort':
          model.setSort(edit.scope, edit.change);
          break;
        default:
          throw new DomainError('error.unknownDocumentOperation', undefined, this.clock.translate);
      }
      const changed = doc.getPendingTxnLength() > 0;
      if (changed) doc.commit();
      return {
        data: { views: model.views(), builtinSorts: model.builtinSorts() },
        created,
        changed,
      };
    });
  }
}
