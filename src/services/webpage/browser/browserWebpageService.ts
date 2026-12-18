import type { WebpageSnapshotBytesInput, WebpageSnapshotBytesResult } from '@hamsterbase/importers';
import {
  buildWebpageAnnotation,
  catalogEntry,
  checkWebpageSnapshotDuplicate,
  collectAssetOwners,
  contentHash,
  failedSummaryIds,
  getExistingWebpageSnapshotAssetIds,
  importWebpageSnapshotBytes,
  mediaTypeForExtension,
  OperationQueue,
  sameReadingProgress,
  saveWebpageCapture,
  saveWebpageUrlWithDedup,
  snapshotFormat,
  webpageId,
  type CatalogEntry,
  type DocumentChangeScope,
  type ReadingProgress,
  type SavedWebpage,
  type StoredSnapshot,
  type SyncTrigger,
  type WebpageAnnotation,
  type WebpageAnnotationChanges,
  type WebpageAnnotationCollection,
  type WebpageAnnotationInput,
  type WebpageEdit,
  type WebpageId,
  type WebpageInput,
  type WebpageUrlInput,
} from '@hamsterbase/domain';
import type { WebpageSnapshotExport } from '../common/webpageService';
import { Emitter } from '@hamsterbase/foundation/event';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { randomUuid } from '@hamsterbase/base';
import { type LibraryDocuments, toSyncError } from '@hamsterbase/library';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { ensureLibraryCapacity } from '@/services/library/common/freeLibraryLimit';
import { IAccountService, type AccountService } from '@hamsterbase/account';
import { ISynapseService, type SynapseService } from '@/services/synapse/common/synapseService';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  type FreeLimitSource,
} from '@/platform/analytics/common/analyticsEvents';
import type {
  WebpageDraftInput,
  WebpageImportCheck,
  WebpageImportInput,
  WebpageImportItem,
  WebpageOpenSource,
  WebpageService,
  WebpageServiceState,
  WebpageSnapshot,
} from '../common/webpageService';
import {
  SnapshotDocument,
  type SnapshotFormat,
  type SnapshotMetadata,
} from '@hamsterbase-modules/snapshot-parser';
import {
  renderSnapshotPreview,
  type SnapshotPreviewResult,
} from '@/base/webpage-reader/snapshotPreview';

import { LibrarySearch } from './librarySearch';

const MAX_SNAPSHOT_PREVIEW_CACHE = 4;
const MIN_CACHED_HTML_SNAPSHOT_BYTES = 256 * 1024;
const MAX_SNAPSHOT_PREVIEW_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_SNAPSHOT_PREVIEW_TOTAL_BYTES = 12 * 1024 * 1024;

interface CachedSnapshotPreview {
  readonly preview: SnapshotPreviewResult;
  readonly bytes: number;
}

export class BrowserWebpageService implements WebpageService {
  readonly _serviceBrand = undefined;
  private readonly librarySearch = new LibrarySearch();
  readonly onDidChangeSearch = this.librarySearch.onDidChange;
  search(query: string) {
    return this.librarySearch.search(query);
  }

  private readonly changeEmitter = new Emitter<void>();
  readonly onDidChange = this.changeEmitter.event;
  // 初始化成功后，资料库与当前页面或窗口同生命周期。
  private namespace: LibraryDocuments | undefined;
  private initializing: Promise<void> | undefined;
  private readonly operations = new OperationQueue();
  private readonly importContentIds = new WeakMap<File, string>();
  private readonly syncEmitter = new Emitter<void>();
  readonly onDidSync = this.syncEmitter.event;
  private readonly readingProgressEmitter = new Emitter<void>();
  readonly onWillFlushReadingProgress = this.readingProgressEmitter.event;
  private readonly selectionEmitter = new Emitter<void>();
  readonly onDidChangeSelection = this.selectionEmitter.event;
  get selectedId(): WebpageId | undefined {
    return this.state.selectedId;
  }

  private selectionVersion = 0;
  private readRevision = 0;
  private pendingRefreshes = 0;
  private syncStatus: 'idle' | 'syncing' | 'error' = 'idle';
  private openIntent?: { id: WebpageId; source: WebpageOpenSource };
  private selectedPersistedOpenedId: WebpageId | undefined;
  private readonly locallyDeletedIds = new Set<WebpageId>();
  private readonly snapshotPreviewCache = new Map<string, CachedSnapshotPreview>();
  private snapshotPreviewCacheBytes = 0;
  private readonly webpageAssetIds = new Map<WebpageId, string>();
  private draftSession:
    | {
        readonly id: WebpageId;
        readonly file: File;
        readonly title: string;
        readonly url: string;
        readonly entry: CatalogEntry;
        readonly snapshot: WebpageSnapshot;
      }
    | undefined;
  private savingDraft: Promise<WebpageId> | undefined;
  private state: WebpageServiceState = initialState();

  constructor(
    @ILibraryService private readonly libraryService: LibraryService,
    @ISynapseService private readonly synapseService: SynapseService,
    @IAccountService private readonly accountService: AccountService,
    @IAnalyticsService private readonly analytics: AnalyticsService,
  ) {
    this.libraryService.onDidChange(() => {
      if (this.libraryService.getState().phase === 'ready') this.startInitialization();
    });
    this.startInitialization();
  }

  getState(): WebpageServiceState {
    return this.state;
  }

  async select(targetId: WebpageId | undefined): Promise<void> {
    if (this.openIntent?.id !== targetId) this.openIntent = undefined;
    if (this.draftSession && targetId === this.draftSession.id) {
      return;
    }
    const hadDraft = Boolean(this.draftSession);
    if (hadDraft) this.draftSession = undefined;
    const version = ++this.selectionVersion;
    this.readRevision++;
    this.selectedPersistedOpenedId = undefined;
    if (!targetId) {
      this.updateState({
        selectedId: undefined,
        deletedSelected: undefined,
        draft: undefined,
        info: idleResource(),
        webpage: idleResource(),
      });
      return;
    }

    this.updateState({
      selectedId: targetId,
      deletedSelected: undefined,
      draft: undefined,
      info: loadingResource(),
      webpage: loadingResource(this.state.webpage.value),
    });

    let namespace: LibraryDocuments;
    try {
      namespace = await this.requireNamespace();
    } catch (error) {
      if (this.isCurrentSelection(version, targetId)) {
        const message = toSyncError(error).message;
        this.updateState({
          info: errorResource(message),
          webpage: errorResource(message),
        });
      }
      throw error;
    }

    // 冷读本身也可能触发同步通知。合并读取期间的通知，过期结果不写入详情。
    while (this.isCurrentSelection(version, targetId) && this.state.webpage.phase === 'loading')
      await this.refreshSelected(namespace, targetId);
  }

  updateTitle(title: string, id?: WebpageId): Promise<void> {
    return this.updateSelected({ kind: 'title', value: title }, id);
  }

  updateUrl(url: string, id?: WebpageId): Promise<void> {
    return this.updateSelected({ kind: 'url', value: url }, id);
  }

  // 标签按单个增删写入：界面列表可能落后于已合并的远端改动，整份覆盖会删掉其他设备新增的标签。
  addTag(tag: string): Promise<void> {
    return this.updateSelected({ kind: 'addTag', value: tag });
  }

  removeTag(tag: string): Promise<void> {
    return this.updateSelected({ kind: 'removeTag', value: tag });
  }

  updateReadState(isRead: boolean, id = this.selectedId): Promise<void> {
    return this.updateSelected({ kind: 'read', value: isRead }, id);
  }

  open(id: WebpageId, source: WebpageOpenSource): void {
    if (id === this.draftSession?.id) return;
    this.analytics.track(ANALYTICS_EVENTS.WEBPAGE_OPENED, { source });
    this.openIntent = { id, source };
    if (this.selectedId !== id || this.state.info.phase === 'error') {
      void this.select(id).catch(() => undefined);
    } else if (source === 'user' && this.state.info.phase === 'ready') {
      this.finishOpenIntent(id, this.selectedPersistedOpenedId === id);
    }
  }

  onReaderScroll(id: WebpageId): void {
    if (
      this.openIntent?.id === id &&
      this.openIntent.source === 'auto' &&
      this.state.info.phase === 'ready' &&
      this.state.info.value?.metadata.id === id
    ) {
      if (this.selectedPersistedOpenedId === id) this.openIntent = undefined;
      else this.saveOpened(id);
    }
  }

  private saveOpened(id: WebpageId): void {
    this.openIntent = undefined;
    void this.operations
      .enqueue(async () => {
        const namespace = await this.requireNamespace();
        await namespace.edit(id, { kind: 'opened' });
        if (this.selectedId === id) {
          this.selectedPersistedOpenedId = id;
          const currentInfo = this.state.info;
          if (
            currentInfo.phase === 'ready' &&
            currentInfo.value?.metadata.id === id &&
            !currentInfo.value.metadata.isOpened
          ) {
            this.updateState({
              info: readyResource({
                ...currentInfo.value,
                metadata: { ...currentInfo.value.metadata, isOpened: true },
              }),
            });
          }
        }
        await this.refreshItems(namespace, id);
      })
      .catch(() => undefined);
  }

  updateFavorite(isFavorite: boolean, id = this.selectedId): Promise<void> {
    return this.updateSelected({ kind: 'favorite', value: isFavorite }, id);
  }

  async createAnnotation(id: WebpageId, input: WebpageAnnotationInput): Promise<WebpageAnnotation> {
    const targetId = await this.resolveWritableId(id);
    const annotation = buildWebpageAnnotation(input, { generateId: randomUuid, now: Date.now });
    await this.updateWebpage(targetId, { kind: 'addAnnotation', annotation });
    this.analytics.track(ANALYTICS_EVENTS.ANNOTATION_CREATED, {
      has_note: Boolean(annotation.note.trim()),
    });
    return annotation;
  }

  updateAnnotation(
    id: WebpageId,
    annotationId: string,
    changes: WebpageAnnotationChanges,
  ): Promise<void> {
    if (changes.color === undefined && changes.note === undefined) return Promise.resolve();
    return this.updateWebpage(id, { kind: 'editAnnotation', id: annotationId, changes });
  }

  async exportSnapshot(id: WebpageId): Promise<WebpageSnapshotExport> {
    if (this.draftSession && id === this.draftSession.id) {
      const { file } = this.draftSession;
      const extension = snapshotFormat(file.name, localize);
      return {
        bytes: new Uint8Array(await file.arrayBuffer()),
        fileName: file.name,
        mediaType: mediaTypeForExtension(extension),
      };
    }
    const namespace = await this.requireNamespace();
    return namespace.snapshot(id, this.state.deletedSelected?.id === id);
  }
  async deleteWebpage(id: WebpageId): Promise<() => Promise<void>> {
    if (this.draftSession && id === this.draftSession.id) {
      this.discardDraft();
      return () => Promise.resolve();
    }
    await this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      this.locallyDeletedIds.add(id);
      this.webpageAssetIds.delete(id);
      try {
        await namespace.edit(id, { kind: 'deleted', value: true });
        await this.refreshAfterEdit(namespace, id);
      } finally {
        this.locallyDeletedIds.delete(id);
      }
    });
    return () => this.restoreWebpage(id);
  }
  restoreWebpage(id: WebpageId): Promise<void> {
    return this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await ensureLibraryCapacity(this.synapseService, this.accountService, this.analytics, {
        restore: 'webpages',
        id,
      });
      await namespace.edit(id, { kind: 'deleted', value: false });
      await this.refreshAfterEdit(namespace, id);
    });
  }
  async deleteAnnotation(
    annotationId: string,
    targetId = this.state.selectedId,
  ): Promise<() => Promise<void>> {
    if (!targetId) throw new Error(localize('error.webpageNotSelected'));
    await this.updateWebpage(targetId, {
      kind: 'deleteAnnotation',
      id: annotationId,
      deleted: true,
    });
    return () =>
      this.updateWebpage(targetId, { kind: 'deleteAnnotation', id: annotationId, deleted: false });
  }

  async readAllAnnotations(): Promise<readonly WebpageAnnotationCollection[]> {
    const namespace = await this.requireNamespace();
    return namespace.readAllAnnotations();
  }

  updateReadingProgress(id: WebpageId, progress: ReadingProgress): Promise<void> {
    if (this.draftSession && id === this.draftSession.id) return Promise.resolve();
    return this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      const currentInfo =
        this.state.selectedId === id && this.state.info.value?.metadata.id === id
          ? this.state.info.value
          : undefined;
      if (currentInfo && sameReadingProgress(currentInfo.readingProgress, progress)) return;
      await namespace.edit(id, { kind: 'readingProgress', progress });
      if (this.state.selectedId === id && this.state.info.value?.metadata.id === id) {
        const latest = await namespace.readWebpageInfo(id);
        if (this.state.selectedId === id && this.state.info.value?.metadata.id === id) {
          this.updateState({
            info: readyResource({
              ...this.state.info.value,
              readingProgress: latest.readingProgress,
            }),
          });
        }
      }
    });
  }

  async checkImportFile(file: File): Promise<WebpageImportCheck> {
    const namespace = await this.requireNamespace();
    const contentId = await this.importContentId(file);
    const check = await checkWebpageSnapshotDuplicate(namespace, contentId, {
      translate: localize,
      waitReady: false,
    });
    if (check.restore) {
      return {
        contentId: check.contentId,
        duplicate: false,
        restore: { title: check.restore.title, url: check.restore.url },
      };
    }
    return { contentId: check.contentId, duplicate: check.duplicate };
  }

  importUrl(input: WebpageUrlInput, limitSource: 'url_import' | 'share' = 'url_import') {
    return this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      const result = await saveWebpageUrlWithDedup(namespace, input, {
        ensureCapacity: () => this.ensureImportCapacity(limitSource),
        translate: localize,
        waitReady: false,
      });
      if (!result.duplicate) await this.refreshAfterEdit(namespace, result.id);
      return { id: result.id, duplicate: result.duplicate };
    });
  }

  private ensureImportCapacity(source: FreeLimitSource) {
    return ensureLibraryCapacity(this.synapseService, this.accountService, this.analytics, source);
  }

  private async capturedFile(file: File) {
    const format = snapshotFormat(file.name, localize);
    return {
      format,
      fileName: file.name,
      mediaType: mediaTypeForExtension(format),
      bytes: new Uint8Array(await file.arrayBuffer()),
    };
  }

  private async storeSnapshot(
    namespace: LibraryDocuments,
    input: WebpageImportInput & { isFavorite?: boolean },
    snapshot: StoredSnapshot,
  ) {
    const metadata = await SnapshotDocument.parseMetadata(input.file);
    const data = webpageInput(input, metadata, snapshot.format, snapshot.bytes.byteLength);
    return namespace.importWebpage(
      { ...data, isFavorite: input.isFavorite },
      snapshot.bytes,
      snapshot.fileName,
      snapshot.mediaType,
    );
  }

  upgradeBookmarkSnapshot(id: WebpageId, file: File) {
    return this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await namespace.replaceSnapshot(id, await this.capturedFile(file));
      await this.refreshAfterEdit(namespace, id);
    });
  }

  importCapture(input: WebpageUrlInput, file: File) {
    return this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      const result = await saveWebpageCapture(namespace, input, () => this.capturedFile(file), {
        ensureCapacity: () => this.ensureImportCapacity('capture'),
        storeNew: (normalized, snapshot) =>
          this.storeSnapshot(namespace, { ...input, ...normalized, file }, snapshot),
        clock: { now: Date.now, translate: localize },
        waitReady: false,
      });
      if (result.status !== 'duplicate') await this.refreshAfterEdit(namespace, result.id);
      return result.id;
    });
  }

  async importFiles(
    inputs: readonly WebpageImportInput[],
    enforceCapacity = false,
  ): Promise<readonly WebpageImportItem[]> {
    if (inputs.length === 0) return [];
    const session = this.synapseService.getSession();
    if (!session) throw new Error(localize('error.synapseLibraryNotOpen'));
    return session.lifecycle.batch(() =>
      this.operations.enqueue(async () => {
        const namespace = await this.requireNamespace();
        const assetOwners = await namespace
          .entries()
          .then((entries) => collectAssetOwners(entries, localize));
        const results: WebpageImportItem[] = [];

        for (const input of inputs) {
          const { file } = input;
          try {
            const contentId = await this.importContentId(file);
            const owner = assetOwners.get(contentId);
            if (owner && owner.summary.isDeleted !== 1) {
              results.push({
                fileName: file.name,
                status: 'ignored',
                reason: 'duplicate-asset',
                duplicateWebpageId: owner.id,
              });
              continue;
            }
            if (enforceCapacity) await this.ensureImportCapacity('file');
            let saved: SavedWebpage;
            if (owner) {
              saved = await namespace.edit(owner.id, { kind: 'deleted', value: false });
            } else {
              saved = await this.storeSnapshot(namespace, input, await this.capturedFile(file));
            }
            assetOwners.set(contentId, saved);
            results.push({
              fileName: file.name,
              status: 'done',
              webpageId: saved.id,
            });
          } catch (error) {
            results.push({
              fileName: file.name,
              status: 'error',
              error: toSyncError(error).message,
            });
          }
        }

        const savedIds = results.flatMap((item) =>
          item.status === 'done' && item.webpageId ? [item.webpageId] : [],
        );
        if (savedIds.length) await this.refreshItems(namespace, savedIds);
        return results;
      }),
    );
  }

  async getExistingSnapshotAssetIds(): Promise<Set<string>> {
    const namespace = await this.requireNamespace();
    return getExistingWebpageSnapshotAssetIds(namespace, { waitReady: !this.state.catalogReady });
  }

  async importSnapshotBytes(
    input: WebpageSnapshotBytesInput,
    existingAssetIds: Set<string>,
  ): Promise<WebpageSnapshotBytesResult> {
    let resolvedNamespace: LibraryDocuments | undefined;
    const repo = {
      ready: async () => (resolvedNamespace ??= await this.requireNamespace()).ready(),
      entries: async () => (resolvedNamespace ??= await this.requireNamespace()).entries(),
      importUrl: async (urlInput: WebpageUrlInput) =>
        (resolvedNamespace ??= await this.requireNamespace()).importUrl(urlInput),
      importWebpage: async (
        webpageData: WebpageInput,
        bytes: Uint8Array,
        fileName: string,
        mediaType: string,
      ) =>
        (resolvedNamespace ??= await this.requireNamespace()).importWebpage(
          webpageData,
          bytes,
          fileName,
          mediaType,
        ),
    };
    return importWebpageSnapshotBytes(repo, input, existingAssetIds, {
      translate: localize,
      enqueue: (run) => this.operations.enqueue(run),
      onSaved: async (saved) => {
        if (!input.deferRefresh) {
          const namespace = resolvedNamespace ?? (await this.requireNamespace());
          await this.refreshItems(namespace, saved.id);
        }
      },
    });
  }

  async refreshCatalog(): Promise<void> {
    await this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await this.refreshItems(namespace);
    });
  }

  async openDraft(input: WebpageDraftInput): Promise<WebpageId> {
    const extension = snapshotFormat(input.file.name, localize);
    const [bytes, metadata] = await Promise.all([
      input.file.arrayBuffer().then((buffer) => new Uint8Array(buffer)),
      SnapshotDocument.parseMetadata(input.file).catch(() => undefined),
    ]);
    const size = bytes.byteLength;
    const preview = await renderSnapshotPreview(bytes, extension);
    if (!preview) throw new Error(localize('library.webpageLoadFailed'));
    const now = Date.now();
    const id = webpageId(randomUuid(), localize);
    const title = input.title.trim() || metadata?.title?.trim() || input.file.name;
    const url = input.url.trim() || metadata?.link?.trim() || '';
    const entry: CatalogEntry = {
      id,
      title,
      url,
      isRead: false,
      isOpened: false,
      isFavorite: false,
      tags: [],
      createdAt: metadata?.createTime || input.file.lastModified || now,
      importedAt: now,
      updatedAt: now,
      fileType: extension,
      size,
    };
    const snapshot: WebpageSnapshot = {
      webpageId: id,
      assetId: `draft:${id}`,
      safePreviewHtml: preview.safePreviewHtml,
      inlinePayloads: preview.inlinePayloads,
    };
    this.selectionVersion += 1;
    this.readRevision += 1;
    this.selectedPersistedOpenedId = undefined;
    this.draftSession = { id, file: input.file, title, url, entry, snapshot };
    this.updateState({
      selectedId: id,
      deletedSelected: undefined,
      draft: { id, entry, saving: false },
      info: readyResource({ metadata: entry, annotations: [] }),
      webpage: readyResource(snapshot),
    });
    return id;
  }

  async saveDraft(): Promise<WebpageId> {
    const current = this.draftSession;
    if (!current) throw new Error(localize('error.webpageNotSelected'));
    if (this.savingDraft) return this.savingDraft;
    const run = (async (): Promise<WebpageId> => {
      if (this.state.draft?.id === current.id) {
        this.updateState({ draft: { ...this.state.draft, saving: true, error: undefined } });
      }
      const [result] = await this.importFiles([
        { file: current.file, title: current.title, url: current.url },
      ]);
      const savedId =
        result?.status === 'done'
          ? result.webpageId
          : result?.status === 'ignored'
            ? result.duplicateWebpageId
            : undefined;
      if (!savedId) {
        const reason = result?.error;
        const error = reason ?? localize('upload.failed');
        if (this.draftSession?.id === current.id && this.state.draft?.id === current.id) {
          this.updateState({ draft: { ...this.state.draft, saving: false, error } });
        }
        if (reason) throw new Error(localize('error.unknown', { reason }));
        throw new Error(localize('upload.failed'));
      }
      if (result?.status === 'done') {
        this.analytics.track(ANALYTICS_EVENTS.WEBPAGE_SAVED, {
          source: 'extension',
          format: snapshotFormat(current.file.name, localize),
          count_bucket: '1',
        });
      }
      if (this.draftSession?.id === current.id) {
        this.draftSession = undefined;
      }
      await this.select(savedId);
      return savedId;
    })().finally(() => {
      if (this.savingDraft === run) this.savingDraft = undefined;
    });
    this.savingDraft = run;
    return run;
  }

  discardDraft(): void {
    const current = this.draftSession;
    if (!current) return;
    this.draftSession = undefined;
    if (this.state.selectedId === current.id) {
      this.selectedPersistedOpenedId = undefined;
      this.updateState({
        selectedId: undefined,
        draft: undefined,
        info: idleResource(),
        webpage: idleResource(),
      });
      return;
    }
    this.updateState({ draft: undefined });
  }

  get isSyncPaused(): boolean {
    return this.synapseService.getSession()?.lifecycle.suspension.paused ?? false;
  }

  suspendSync(options?: { readonly syncOnResume?: boolean }): IDisposable {
    const session = this.synapseService.getSession();
    if (!session) throw new Error(localize('error.synapseLibraryNotOpen'));
    return session.lifecycle.suspension.suspend(options);
  }

  whenSyncPaused(): Promise<void> {
    return this.synapseService.getSession()?.lifecycle.suspension.settled() ?? Promise.resolve();
  }

  async sync(): Promise<void> {
    if (this.isSyncPaused) return;
    await this.requireNamespace();
    if (this.isSyncPaused) return;
    const session = this.synapseService.getSession();
    if (!session) throw new Error(localize('error.synapseLibraryNotOpen'));
    try {
      await session.lifecycle.sync();
    } catch (error) {
      throw toSyncError(error);
    }
  }

  requestSync(reason: SyncTrigger): void {
    this.synapseService.getSession()?.requestSync(reason);
  }

  private startInitialization(): void {
    if (this.namespace || this.initializing || !this.synapseService.getSession()) return;
    this.initializing = this.initialize().finally(() => {
      this.initializing = undefined;
    });
    void this.initializing.catch(() => undefined);
  }

  private async initialize(): Promise<void> {
    try {
      const session = this.synapseService.getSession();
      const namespace = session?.webpages;
      if (!namespace) throw new Error(localize('error.synapseLibraryNotOpen'));
      this.namespace = namespace;
      await this.refreshItems(namespace);
      this.setSyncState('idle');
      session.lifecycle.register({
        flush: () => {
          // 阅读器收到通知后会同步入队，等待队列时就能包含当前滚动位置。
          this.readingProgressEmitter.fire();
          return this.operations.flush();
        },
        afterSync: () => this.refreshDocuments({ kind: 'full' }),
      });
      // 订阅可能晚于首次扫描。仅在遗漏全量通知时补刷，并沿用已知的坏摘要列表。
      let initializing = true;
      let initialRefresh: Promise<void> | undefined;
      let failedIds: WebpageId[] | undefined;
      session.onSyncStateChange?.(({ activity, error, failedWebpageIds }) => {
        if (initializing && !initialRefresh)
          failedIds = (failedWebpageIds ?? failedSummaryIds(error)).map((raw) =>
            webpageId(raw, localize),
          );
        this.setSyncState(activity, error instanceof Error ? toSyncError(error).message : error);
      });
      session.onDocumentsChanged?.((scope) => {
        const refresh = this.refreshDocuments(scope).catch((error) =>
          this.setSyncState('error', toSyncError(error).message),
        );
        // 待读页在目录就绪时锁定列表。首次扫描通知返回时，异步刷新可能尚未读到条目。
        if (initializing && scope.kind === 'full') initialRefresh = refresh;
      });
      void namespace
        .ready()
        .then(
          () => initialRefresh ?? this.refreshDocuments({ kind: 'full', failedIds }),
          () => initialRefresh,
        )
        .catch(() => undefined)
        .finally(() => {
          initializing = false;
          initialRefresh = undefined;
          failedIds = undefined;
          if (!this.state.catalogReady) this.updateState({ catalogReady: true });
        });
    } catch (error) {
      this.namespace = undefined;
      this.updateState({
        ...initialState(),
        selectedId: undefined,
        phase: 'error',
        error: toSyncError(error).message,
      });
      throw error;
    }
  }

  private async requireNamespace(): Promise<LibraryDocuments> {
    this.startInitialization();
    if (this.initializing) await this.initializing;
    if (!this.namespace) throw new Error(localize('error.webpageNamespaceUnavailable'));
    return this.namespace;
  }

  private async resolveWritableId(id: WebpageId): Promise<WebpageId> {
    if (this.draftSession && id === this.draftSession.id) {
      return this.saveDraft();
    }
    return id;
  }

  private async updateSelected(change: WebpageEdit, id = this.state.selectedId): Promise<void> {
    if (!id) throw new Error(localize('error.webpageNotSelected'));
    const targetId = await this.resolveWritableId(id);
    return this.updateWebpage(targetId, change);
  }

  private updateWebpage(id: WebpageId, change: WebpageEdit): Promise<void> {
    return this.operations.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await namespace.edit(id, change);
      await this.refreshAfterEdit(namespace, id);
    });
  }

  private async refreshAfterEdit(namespace: LibraryDocuments, id: WebpageId): Promise<void> {
    await Promise.all([
      this.refreshItems(namespace, id),
      !this.locallyDeletedIds.has(id) &&
        this.state.selectedId === id &&
        this.refreshSelected(namespace, id),
    ]);
  }

  private async refreshItems(
    namespace: LibraryDocuments,
    changed?: WebpageId | readonly WebpageId[],
  ): Promise<void> {
    const ids =
      changed === undefined
        ? undefined
        : new Set(typeof changed === 'string' ? [changed] : changed);
    const entries = ids
      ? (await Promise.all([...ids].map((id) => namespace.entry(id)))).filter(
          (entry) => entry !== undefined,
        )
      : await namespace.entries();
    const items = ids ? this.state.items.filter((entry) => !ids.has(entry.id)) : [];
    const activeIds = new Set<WebpageId>();
    for (const entry of entries) {
      if (entry.summary.isDeleted !== 1) {
        const item = catalogEntry(entry, localize);
        items.push(item);
        activeIds.add(item.id);
      }
    }
    if (ids) {
      for (const id of ids) {
        if (!activeIds.has(id)) this.webpageAssetIds.delete(id);
      }
    } else {
      for (const id of this.webpageAssetIds.keys()) {
        if (!activeIds.has(id)) this.webpageAssetIds.delete(id);
      }
    }
    // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
    items.sort(
      (left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id),
    );
    const selectedId = this.state.selectedId;
    let deletedSelected =
      ids && selectedId && !ids.has(selectedId) ? this.state.deletedSelected : undefined;
    if (
      selectedId &&
      !this.locallyDeletedIds.has(selectedId) &&
      !items.some((item) => item.id === selectedId)
    ) {
      const removed = entries.find(
        ({ id, summary }) => id === selectedId && summary.isDeleted === 1,
      );
      if (removed) {
        // 仅当该网页在本次选择中已打开或已处于删除保留态时保留摘要，直接访问已删链接仍按不存在处理。
        const wasOpen =
          this.state.deletedSelected?.id === selectedId ||
          this.state.webpage.value?.webpageId === selectedId ||
          this.state.items.some((item) => item.id === selectedId);
        if (wasOpen) {
          deletedSelected = catalogEntry(removed, localize);
        }
      }
    }
    this.librarySearch.update(namespace, items);
    this.updateState({
      items,
      deletedSelected,
      catalogReady: this.state.catalogReady || (!ids && items.length > 0),
    });
  }

  private async refreshSelectionFromSync(namespace: LibraryDocuments, id: WebpageId) {
    // 调度器只跟踪传输。已选网页尚有回读时保留忙碌状态，调度器报告的错误优先。
    this.pendingRefreshes++;
    if (this.pendingRefreshes === 1 && this.syncStatus === 'idle') this.displaySyncState('syncing');
    try {
      await this.refreshSelected(namespace, id);
    } finally {
      this.pendingRefreshes--;
      if (!this.pendingRefreshes && this.syncStatus === 'idle') this.displaySyncState('idle');
    }
  }

  async refreshDocuments(scope: DocumentChangeScope): Promise<void> {
    // 全量扫描跳过坏摘要时不会发起新的读取，也要让此前那次后台刷新失效。
    if (
      scope.kind === 'full' &&
      this.selectedId &&
      scope.failedIds?.includes(this.selectedId) &&
      this.state.webpage.phase !== 'loading'
    )
      this.readRevision++;
    const namespace = await this.requireNamespace();
    if (scope.kind !== 'global') {
      const changed =
        scope.kind === 'item' ? scope.id : scope.kind === 'items' ? scope.ids : undefined;
      await this.operations.enqueue(() => this.refreshItems(namespace, changed));
      const id = this.selectedId;
      if (
        id &&
        id !== this.draftSession?.id &&
        (scope.kind === 'full'
          ? !scope.failedIds?.includes(id)
          : scope.kind === 'items'
            ? scope.ids.includes(id)
            : scope.id === id)
      ) {
        if (this.state.webpage.phase === 'loading') this.readRevision++;
        else await this.refreshSelectionFromSync(namespace, id);
      }
    }
    if (scope.kind === 'full' || scope.kind === 'global') this.syncEmitter.fire();
  }

  private async refreshSelected(namespace: LibraryDocuments, id: WebpageId) {
    const revision = ++this.readRevision;
    const current = () => this.selectedId === id && revision === this.readRevision;
    try {
      const rendered = this.state.webpage.value;
      const knownAssetId = this.webpageAssetIds.get(id);
      if (
        rendered?.webpageId === id ||
        (knownAssetId !== undefined && this.snapshotPreviewCache.has(knownAssetId))
      ) {
        const info = await namespace.readWebpageInfo(id).catch(() => undefined);
        if (!current()) return;
        const assetId = info?.summary.snapshotAssetId;
        if (info && assetId && rendered?.webpageId === id && assetId === rendered.assetId) {
          if (this.snapshotPreviewCache.has(assetId)) {
            this.getCachedSnapshotPreview(assetId);
            this.webpageAssetIds.set(id, assetId);
          }
          const persistedOpened =
            info.summary.isOpened === 1 || this.selectedPersistedOpenedId === id;
          const metadata = catalogEntry(info, localize);
          this.updateState({
            info: readyResource({
              annotations: info.annotations,
              metadata:
                persistedOpened && !metadata.isOpened ? { ...metadata, isOpened: true } : metadata,
              readingProgress: info.readingProgress,
            }),
            webpage: readyResource(rendered),
          });
          this.recordPersistedOpened(id, persistedOpened);
          this.finishOpenIntent(id, persistedOpened);
          return;
        }
        const cachedPreview = assetId ? this.getCachedSnapshotPreview(assetId) : undefined;
        if (info && assetId && cachedPreview) {
          this.webpageAssetIds.set(id, assetId);
          const persistedOpened =
            info.summary.isOpened === 1 || this.selectedPersistedOpenedId === id;
          const metadata = catalogEntry(info, localize);
          this.updateState({
            info: readyResource({
              annotations: info.annotations,
              metadata:
                persistedOpened && !metadata.isOpened ? { ...metadata, isOpened: true } : metadata,
              readingProgress: info.readingProgress,
            }),
            webpage: readyResource({
              webpageId: id,
              assetId,
              safePreviewHtml: cachedPreview.safePreviewHtml,
              inlinePayloads: cachedPreview.inlinePayloads,
            }),
          });
          this.recordPersistedOpened(id, persistedOpened);
          this.finishOpenIntent(id, persistedOpened);
          return;
        }
      }
      const doc = await namespace.readWebpage(id);
      if (!current()) return;
      if (doc.status === 'not-downloaded') throw new Error(localize('error.webpageNotDownloaded'));
      const assetId = doc.summary.snapshotAssetId;
      // 须在调用 renderSnapshotPreview 前读取长度：Worker 路径会 transfer 原始缓冲区导致 byteLength 归零。
      // 仅缓存复合快照与大 HTML（与 Worker 拆分阈值一致），避免小页面挤占槽位并保持轻快照直读。
      const shouldCachePreview = Boolean(
        doc.snapshot &&
        (doc.snapshot.format !== 'html' ||
          doc.snapshot.bytes.byteLength >= MIN_CACHED_HTML_SNAPSHOT_BYTES),
      );
      const preview =
        doc.snapshot && assetId
          ? (this.getCachedSnapshotPreview(assetId) ??
            (await renderSnapshotPreview(doc.snapshot.bytes, doc.snapshot.format, current)))
          : doc.snapshot
            ? await renderSnapshotPreview(doc.snapshot.bytes, doc.snapshot.format, current)
            : undefined;
      if (!current()) return;
      if (
        preview &&
        assetId &&
        shouldCachePreview &&
        this.setCachedSnapshotPreview(assetId, preview)
      ) {
        this.webpageAssetIds.set(id, assetId);
      } else {
        this.webpageAssetIds.delete(id);
      }
      const persistedOpened = doc.summary.isOpened === 1 || this.selectedPersistedOpenedId === id;
      const metadata = catalogEntry(doc, localize);
      this.updateState({
        info: readyResource({
          annotations: doc.annotations,
          metadata:
            persistedOpened && !metadata.isOpened ? { ...metadata, isOpened: true } : metadata,
          readingProgress: doc.readingProgress,
        }),
        webpage:
          preview && assetId
            ? readyResource({
                webpageId: id,
                assetId,
                safePreviewHtml: preview.safePreviewHtml,
                inlinePayloads: preview.inlinePayloads,
              })
            : { phase: 'ready' },
      });
      this.recordPersistedOpened(id, persistedOpened);
      this.finishOpenIntent(id, persistedOpened);
    } catch (error) {
      if (!current()) return;
      const message = toSyncError(error).message;
      this.updateState({ info: errorResource(message), webpage: errorResource(message) });
      throw error;
    }
  }

  private recordPersistedOpened(id: WebpageId, alreadyOpened: boolean): void {
    this.selectedPersistedOpenedId = alreadyOpened ? id : undefined;
  }

  private finishOpenIntent(id: WebpageId, alreadyOpened: boolean): void {
    if (this.openIntent?.id !== id) return;
    if (alreadyOpened) {
      this.openIntent = undefined;
      return;
    }
    if (this.openIntent.source === 'user') this.saveOpened(id);
  }

  private getCachedSnapshotPreview(assetId: string): SnapshotPreviewResult | undefined {
    const cached = this.snapshotPreviewCache.get(assetId);
    if (!cached) return undefined;
    this.snapshotPreviewCache.delete(assetId);
    this.snapshotPreviewCache.set(assetId, cached);
    return cached.preview;
  }

  private setCachedSnapshotPreview(assetId: string, preview: SnapshotPreviewResult): boolean {
    const existing = this.snapshotPreviewCache.get(assetId);
    if (existing) {
      this.snapshotPreviewCache.delete(assetId);
      this.snapshotPreviewCacheBytes -= existing.bytes;
    }
    const bytes = snapshotPreviewBytes(preview);
    if (bytes > MAX_SNAPSHOT_PREVIEW_ENTRY_BYTES) {
      this.deleteWebpageAssetsFor(assetId);
      return false;
    }
    this.snapshotPreviewCache.set(assetId, { preview, bytes });
    this.snapshotPreviewCacheBytes += bytes;
    while (
      this.snapshotPreviewCache.size > MAX_SNAPSHOT_PREVIEW_CACHE ||
      this.snapshotPreviewCacheBytes > MAX_SNAPSHOT_PREVIEW_TOTAL_BYTES
    ) {
      const oldest = this.snapshotPreviewCache.entries().next().value;
      if (!oldest) break;
      this.snapshotPreviewCache.delete(oldest[0]);
      this.snapshotPreviewCacheBytes -= oldest[1].bytes;
      this.deleteWebpageAssetsFor(oldest[0]);
    }
    return true;
  }

  private deleteWebpageAssetsFor(assetId: string): void {
    for (const [id, cachedAssetId] of this.webpageAssetIds) {
      if (cachedAssetId === assetId) this.webpageAssetIds.delete(id);
    }
  }

  private async importContentId(file: File): Promise<string> {
    const cached = this.importContentIds.get(file);
    if (cached) return cached;
    const id = await contentHash(new Uint8Array(await file.arrayBuffer()));
    this.importContentIds.set(file, id);
    return id;
  }

  private isCurrentSelection(version: number, id: WebpageId): boolean {
    return this.selectionVersion === version && this.state.selectedId === id;
  }

  private setSyncState(status: 'idle' | 'syncing' | 'error', error?: string): void {
    this.syncStatus = status;
    this.displaySyncState(status === 'idle' && this.pendingRefreshes ? 'syncing' : status, error);
  }

  private displaySyncState(status: 'idle' | 'syncing' | 'error', error?: string): void {
    this.updateState({
      phase: status === 'syncing' ? 'syncing' : 'ready',
      error,
    });
    this.libraryService.updateSyncState({
      status,
      error,
    });
  }

  private updateState(change: Partial<WebpageServiceState>): void {
    const previousId = this.selectedId;
    Object.assign(this.state, change);
    if (previousId !== this.selectedId) this.selectionEmitter.fire();
    this.changeEmitter.fire();
  }
}

function snapshotPreviewBytes(preview: SnapshotPreviewResult): number {
  let bytes = preview.safePreviewHtml.length * 2;
  if (preview.inlinePayloads) {
    for (const payload of preview.inlinePayloads.payloads.values()) {
      bytes += payload.byteLength;
    }
  }
  return bytes;
}

function webpageInput(
  input: WebpageImportInput,
  metadata: SnapshotMetadata,
  extension: SnapshotFormat,
  size: number,
): WebpageInput {
  return {
    title: input.title,
    url: input.url,
    createdAt: metadata.createTime || input.file.lastModified,
    fileType: extension,
    size,
  };
}

function initialState(): WebpageServiceState {
  return {
    catalogReady: false,
    phase: 'loading',
    items: [],
    info: idleResource(),
    webpage: idleResource(),
  };
}

function idleResource<T>(): { readonly phase: 'idle'; readonly value?: T } {
  return { phase: 'idle' };
}

function loadingResource<T>(value?: T): { readonly phase: 'loading'; readonly value?: T } {
  return { phase: 'loading', value };
}

function readyResource<T>(value: T): { readonly phase: 'ready'; readonly value: T } {
  return { phase: 'ready', value };
}

function errorResource<T>(error: string): {
  readonly phase: 'error';
  readonly value?: T;
  readonly error: string;
} {
  return { phase: 'error', error };
}
