import { parseHttpUrl } from '@/core/webpageUrl';
import { FREE_WEBPAGE_LIMIT, type WebpageSnapshotExport } from '../common/webpageService';
import { Emitter } from '@hamsterbase/foundation/event';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { randomUuid } from '@/base/utils/randomUuid';
import { observeCaughtRuntimeError } from '@/base/utils/error';
import type { WebpageAnnotationCollection } from '@/core/annotationSort';
import { contentHash } from '@hamsterbase-vendor/synapse/internal/crypto/hash';
import {
  catalogEntry,
  type DocumentChangeScope,
  type LibraryDocuments,
  type WebpageEdit,
  type SavedWebpage,
  type StoredSnapshot,
} from '@/services/synapse/common/libraryDocuments';
import type {
  CatalogEntry,
  ReadingProgress,
  WebpageAnnotation,
  WebpageAnnotationChanges,
  WebpageAnnotationInput,
  WebpageInput,
  WebpageUrlInput,
} from '@/core/documentModels';
import { sameReadingProgress } from '@/base/webpage-reader/readingProgress';
import { webpageId, type WebpageId } from '@/core/domainTypes';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { IAccountService, type AccountService } from '@/services/account/common/accountService';
import { ISynapseService, type SynapseService } from '@/services/synapse/common/synapseService';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  type FreeLimitSource,
} from '@/platform/analytics/common/analyticsEvents';
import { UnsupportedFormatError } from '@hamsterbase-vendor/synapse';
import type {
  WebpageDraftInput,
  WebpageImportCheck,
  WebpageImportInput,
  WebpageImportItem,
  WebpageOpenSource,
  WebpageService,
  WebpageServiceState,
  WebpageSnapshot,
  WebpageSnapshotBytesInput,
  WebpageSnapshotBytesResult,
} from '../common/webpageService';
import {
  SnapshotDocument,
  type SnapshotFormat,
  type SnapshotMetadata,
} from '@hamsterbase-vendor/snapshot-to-html';
import { renderSnapshotPreview } from '@/base/webpage-reader/snapshotPreview';
import { collectAssetOwners } from '../common/collectAssetOwners';
import { mediaTypeForExtension, snapshotFormat } from '@/core/snapshotFileName';
import { WebpageSyncCoordinator, type WebpageSyncHost } from './webpageSyncCoordinator';

import { LibrarySearch } from './librarySearch';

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
  private initialSync: Promise<void> | undefined;
  private operationTail: Promise<void> = Promise.resolve();
  private readonly importContentIds = new WeakMap<File, string>();
  private readonly syncCoordinator: WebpageSyncCoordinator;
  private syncSuspendCount = 0;
  private syncPendingOnResume = false;
  private syncPauseGeneration = 0;
  private syncPauseChain: Promise<void> = Promise.resolve();
  private readonly syncEmitter = new Emitter<void>();
  readonly onDidSync = this.syncEmitter.event;
  private readonly selectionEmitter = new Emitter<void>();
  readonly onDidChangeSelection = this.selectionEmitter.event;
  get selectedId(): WebpageId | undefined {
    return this.state.selectedId;
  }

  private selectionVersion = 0;
  private readRevision = 0;
  private openIntent?: { id: WebpageId; source: WebpageOpenSource };
  private readonly locallyDeletedIds = new Set<WebpageId>();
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
    this.syncCoordinator = new WebpageSyncCoordinator(this.createSyncHost());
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
        const message = toError(error).message;
        this.updateState({
          info: errorResource(message),
          webpage: errorResource(message),
        });
      }
      throw error;
    }

    if (!this.isCurrentSelection(version, targetId)) return;
    await this.refreshSelected(namespace, targetId);
    void namespace
      .fixSummary(targetId)
      .then(() => this.enqueue(() => this.refreshItems(namespace, targetId)))
      .catch((error) => this.setSyncState('error', toError(error).message));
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
      this.saveOpened(id);
    }
  }

  onReaderScroll(id: WebpageId): void {
    if (
      this.openIntent?.id === id &&
      this.openIntent.source === 'auto' &&
      this.state.info.phase === 'ready' &&
      this.state.info.value?.metadata.id === id
    ) {
      this.saveOpened(id);
    }
  }

  private saveOpened(id: WebpageId): void {
    this.openIntent = undefined;
    void this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await namespace.edit(id, { kind: 'opened' });
      await this.refreshItems(namespace, id);
    }).catch(() => undefined);
  }

  updateFavorite(isFavorite: boolean, id = this.selectedId): Promise<void> {
    return this.updateSelected({ kind: 'favorite', value: isFavorite }, id);
  }

  async createAnnotation(id: WebpageId, input: WebpageAnnotationInput): Promise<WebpageAnnotation> {
    const targetId = await this.resolveWritableId(id);
    const now = Date.now();
    const annotation: WebpageAnnotation = {
      id: randomUuid(),
      before: input.before,
      text: input.text,
      after: input.after,
      color: input.color ?? 'yellow',
      note: input.note ?? '',
      createdAt: now,
      updatedAt: now,
    };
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
      const extension = snapshotFormat(file.name);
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
    await this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      this.locallyDeletedIds.add(id);
      try {
        await namespace.edit(id, { kind: 'deleted', value: true });
        await this.publishAndRefresh(namespace, id);
      } finally {
        this.locallyDeletedIds.delete(id);
      }
    });
    return () => this.restoreWebpage(id);
  }
  restoreWebpage(id: WebpageId): Promise<void> {
    return this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await this.ensureCapacity(namespace, id);
      await namespace.edit(id, { kind: 'deleted', value: false });
      await this.publishAndRefresh(namespace, id);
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
    return this.enqueue(async () => {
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
    const [contentId, owners] = await Promise.all([
      this.importContentId(file),
      namespace.entries().then(collectAssetOwners),
    ]);
    const owner = owners.get(contentId);
    if (owner?.summary.isDeleted === 1) {
      const { title, url } = owner.summary;
      return { contentId, duplicate: false, restore: { title, url } };
    }
    return { contentId, duplicate: Boolean(owner) };
  }

  private async findUrl(namespace: LibraryDocuments, url: string) {
    const matches = (await namespace.entries()).filter(
      ({ summary }) => typeof summary.url === 'string' && parseHttpUrl(summary.url) === url,
    );
    return (
      matches.find(({ summary }) => summary.isDeleted !== 1) ??
      matches.find(({ summary }) => summary.fileType === 'url')
    );
  }

  importUrl(input: WebpageUrlInput, limitSource: 'url_import' | 'share' = 'url_import') {
    return this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      const url = parseHttpUrl(input.url);
      if (!url) throw new Error(localize('import.invalidUrl'));
      const existing = await this.findUrl(namespace, url);
      if (existing && existing.summary.isDeleted !== 1)
        return { id: catalogEntry(existing).id, duplicate: true };
      await this.ensureImportCapacity(namespace, limitSource);
      const saved = existing
        ? await namespace.edit(catalogEntry(existing).id, { kind: 'deleted', value: false })
        : await namespace.importUrl({
            ...input,
            url,
            title: input.title.trim() || new URL(url).hostname,
          });
      await this.publishAndRefresh(namespace, saved.id);
      return { id: saved.id, duplicate: false };
    });
  }

  private async ensureImportCapacity(namespace: LibraryDocuments, source: FreeLimitSource) {
    if (
      !this.accountService.account?.allProductsUnlocked &&
      (await namespace.entries()).filter(({ summary }) => summary.isDeleted !== 1).length >=
        FREE_WEBPAGE_LIMIT
    ) {
      this.analytics.track(ANALYTICS_EVENTS.FREE_LIMIT_REACHED, { source });
      throw new Error(localize('account.limitReached', { limit: FREE_WEBPAGE_LIMIT }));
    }
  }

  private async capturedFile(file: File) {
    const format = snapshotFormat(file.name);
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
    return this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await namespace.replaceSnapshot(id, await this.capturedFile(file));
      await this.publishAndRefresh(namespace, id);
    });
  }

  importCapture(input: WebpageUrlInput, file: File) {
    return this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      const url = parseHttpUrl(input.url);
      if (!url) throw new Error(localize('import.invalidUrl'));
      const existing = await this.findUrl(namespace, url);
      if (existing && existing.summary.isDeleted !== 1 && existing.summary.fileType !== 'url')
        throw new Error(localize('import.alreadySnapshot'));
      const snapshot = await this.capturedFile(file);
      let saved: SavedWebpage;
      if (existing) {
        const restore = existing.summary.isDeleted === 1;
        if (restore) await this.ensureImportCapacity(namespace, 'capture');
        saved = await namespace.replaceSnapshot(catalogEntry(existing).id, snapshot, restore);
      } else {
        const contentId = await contentHash(snapshot.bytes);
        const owner = collectAssetOwners(await namespace.entries()).get(contentId);
        if (owner && owner.summary.isDeleted !== 1) return owner.id;
        await this.ensureImportCapacity(namespace, 'capture');
        saved = owner
          ? await namespace.edit(owner.id, { kind: 'deleted', value: false })
          : await this.storeSnapshot(
              namespace,
              { ...input, url, title: input.title.trim() || new URL(url).hostname, file },
              snapshot,
            );
      }
      await this.publishAndRefresh(namespace, saved.id);
      return saved.id;
    });
  }

  async importFiles(
    inputs: readonly WebpageImportInput[],
    enforceCapacity = false,
  ): Promise<readonly WebpageImportItem[]> {
    if (inputs.length === 0) return [];
    return this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      const assetOwners = await namespace.entries().then(collectAssetOwners);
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
          if (enforceCapacity) await this.ensureImportCapacity(namespace, 'file');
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
            error: toError(error).message,
          });
        }
      }

      const savedIds = results.flatMap((item) =>
        item.status === 'done' && item.webpageId ? [item.webpageId] : [],
      );
      if (savedIds.length) await this.refreshItems(namespace, savedIds);
      if (!this.isSyncPaused) {
        for (const id of savedIds) this.syncCoordinator.publishItem(namespace, id);
      }
      return results;
    });
  }

  async getExistingSnapshotAssetIds(): Promise<Set<string>> {
    const namespace = await this.requireNamespace();
    if (!this.state.catalogReady && this.initialSync) {
      await this.initialSync.catch(() => undefined);
    }
    const entries = await namespace.entries();
    const ids = new Set<string>();
    for (const { summary } of entries) {
      if (summary.isDeleted === 1) continue;
      if (typeof summary.snapshotAssetId === 'string') ids.add(summary.snapshotAssetId);
      if (typeof summary.importContentId === 'string') ids.add(summary.importContentId);
    }
    return ids;
  }

  async importSnapshotBytes(
    input: WebpageSnapshotBytesInput,
    existingAssetIds: Set<string>,
  ): Promise<WebpageSnapshotBytesResult> {
    throwIfAborted(input.signal);
    const contentId = await contentHash(input.bytes);
    throwIfAborted(input.signal);
    if (
      input.expectedContentId &&
      contentId.toLowerCase() !== input.expectedContentId.toLowerCase()
    ) {
      throw new Error(localize('hamsterbaseImport.contentMismatch'));
    }
    if (existingAssetIds.has(contentId)) {
      return { status: 'ignored', reason: 'duplicate-asset' };
    }
    return this.enqueue(async () => {
      throwIfAborted(input.signal);
      if (existingAssetIds.has(contentId)) {
        return { status: 'ignored', reason: 'duplicate-asset' };
      }
      const namespace = await this.requireNamespace();
      throwIfAborted(input.signal);

      let saved: SavedWebpage;
      if (input.legacyBookmarkUrl) {
        const parsedBookmarkUrl = parseHttpUrl(input.legacyBookmarkUrl);
        if (!parsedBookmarkUrl) {
          throw new Error(localize('import.invalidUrl'));
        }
        saved = await namespace.importUrl({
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
        saved = await namespace.importWebpage(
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

      existingAssetIds.add(contentId);
      if (!input.deferRefresh) await this.refreshItems(namespace, saved.id);
      if (!this.isSyncPaused) this.syncCoordinator.publishItem(namespace, saved.id);
      return { status: 'done', webpageId: saved.id };
    });
  }

  async refreshCatalog(): Promise<void> {
    await this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await this.refreshItems(namespace);
    });
  }

  async openDraft(input: WebpageDraftInput): Promise<WebpageId> {
    const extension = snapshotFormat(input.file.name);
    const [bytes, metadata] = await Promise.all([
      input.file.arrayBuffer().then((buffer) => new Uint8Array(buffer)),
      SnapshotDocument.parseMetadata(input.file).catch(() => undefined),
    ]);
    const size = bytes.byteLength;
    const preview = await renderSnapshotPreview(bytes, extension);
    if (!preview) throw new Error(localize('library.webpageLoadFailed'));
    const now = Date.now();
    const id = webpageId(randomUuid());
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
          format: snapshotFormat(current.file.name),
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
    return this.syncSuspendCount > 0;
  }

  suspendSync(options?: { readonly syncOnResume?: boolean }): IDisposable {
    let disposed = false;
    const wasPaused = this.syncSuspendCount > 0;
    this.syncSuspendCount += 1;
    if (options?.syncOnResume) {
      this.syncPendingOnResume = true;
    }
    if (!wasPaused) {
      this.syncPauseGeneration += 1;
      this.syncCoordinator.setPaused(true);
      this.queueExternalSyncPause(true, this.syncPauseGeneration);
    }
    return {
      dispose: () => {
        if (disposed) return;
        disposed = true;
        this.syncSuspendCount = Math.max(0, this.syncSuspendCount - 1);
        if (this.syncSuspendCount === 0) {
          const shouldSync = this.syncPendingOnResume;
          this.syncPendingOnResume = false;
          const generation = ++this.syncPauseGeneration;
          this.syncCoordinator.setPaused(false);
          this.queueExternalSyncPause(false, generation, shouldSync);
        }
      },
    };
  }

  async whenSyncPaused(): Promise<void> {
    await this.syncPauseChain;
  }

  async sync(): Promise<void> {
    if (this.isSyncPaused) return;
    const namespace = await this.requireNamespace();
    if (this.isSyncPaused) return;
    await this.syncCoordinator.syncAfterCurrent(namespace);
  }

  requestSync(_reason: 'foreground' | 'network-online'): void {
    if (this.isSyncPaused) return;
    void this.requireNamespace()
      .then((namespace) => {
        if (!this.isSyncPaused) return this.syncCoordinator.sync(namespace);
      })
      .catch(() => undefined);
  }

  private queueExternalSyncPause(
    paused: boolean,
    generation: number,
    triggerFullSync = false,
  ): void {
    // 暂停/恢复状态切换保持轻量，不与耗时全量同步共享同一串行链，避免快速重开弹窗被旧同步阻塞。
    this.syncPauseChain = this.syncPauseChain
      .catch(() => undefined)
      .then(async () => {
        if (generation !== this.syncPauseGeneration) return;
        if (paused) {
          await this.synapseService.setSyncPaused?.(true);
          return;
        }
        await this.whenLocalWritesFinish().catch(() => undefined);
        if (generation !== this.syncPauseGeneration || this.syncSuspendCount > 0) return;
        await this.synapseService.setSyncPaused?.(false);
        if (
          !triggerFullSync ||
          generation !== this.syncPauseGeneration ||
          this.syncSuspendCount > 0
        ) {
          return;
        }
        void this.runResumeFullSync(generation);
      })
      .catch(() => undefined);
  }

  private async runResumeFullSync(generation: number): Promise<void> {
    if (generation !== this.syncPauseGeneration || this.syncSuspendCount > 0) return;
    await this.sync().catch(() => undefined);
    if (generation !== this.syncPauseGeneration || this.syncSuspendCount > 0) return;
    await this.synapseService.syncExternal?.().catch(() => undefined);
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
      const namespace = this.synapseService.getSession()?.webpages;
      if (!namespace) throw new Error(localize('error.synapseLibraryNotOpen'));
      this.namespace = namespace;
      await this.refreshItems(namespace);
      this.setSyncState('idle');
      if (!this.isSyncPaused) {
        const initial = this.syncCoordinator
          .sync(namespace)
          .catch(() => undefined)
          .finally(() => {
            if (this.initialSync === initial) this.initialSync = undefined;
            if (!this.state.catalogReady) this.updateState({ catalogReady: true });
          });
        this.initialSync = initial;
      }
    } catch (error) {
      this.namespace = undefined;
      this.updateState({
        ...initialState(),
        selectedId: undefined,
        phase: 'error',
        error: toError(error).message,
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
    return this.enqueue(async () => {
      const namespace = await this.requireNamespace();
      await namespace.edit(id, change);
      await this.publishAndRefresh(namespace, id);
    });
  }

  private async publishAndRefresh(namespace: LibraryDocuments, id: WebpageId): Promise<void> {
    if (!this.isSyncPaused) this.syncCoordinator.publishItem(namespace, id);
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
    for (const entry of entries) {
      if (entry.summary.isDeleted !== 1) items.push(catalogEntry(entry));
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
          deletedSelected = catalogEntry(removed);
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

  private createSyncHost(): WebpageSyncHost {
    return {
      setSyncState: (status, error) => this.setSyncState(status, error),
      completeFullSync: async (namespace) => {
        const failedIds = await namespace.fixSummary();
        await this.refreshItems(namespace);
        if (!this.state.catalogReady) this.updateState({ catalogReady: true });
        const id = this.state.selectedId;
        if (id && id !== this.draftSession?.id && !failedIds.includes(id))
          await this.refreshSelected(namespace, id);
        this.syncEmitter.fire();
        return failedIds.length;
      },
      reportSummaryFailures: (count) =>
        this.updateState({
          error: localize('library.summaryUnavailable', { count }),
        }),
      // 排在编辑队列里刷新界面，避免覆盖更新的编辑结果。
      refreshAfterPublish: async (namespace, id) => {
        await namespace.fixSummary(id);
        await this.enqueue(() => this.refreshItems(namespace, id));
        if (this.state.selectedId === id) await this.refreshSelected(namespace, id);
      },
      errorMessage: (error) => toError(error).message,
    };
  }

  async refreshDocuments(scope: DocumentChangeScope): Promise<void> {
    const namespace = await this.requireNamespace();
    if (scope.kind !== 'global') {
      await this.enqueue(() =>
        this.refreshItems(namespace, scope.kind === 'item' ? scope.id : undefined),
      );
      const id = this.selectedId;
      if (
        id &&
        id !== this.draftSession?.id &&
        (scope.kind === 'full' || scope.id === id) &&
        this.state.webpage.phase !== 'loading'
      )
        await this.refreshSelected(namespace, id);
    }
    if (scope.kind !== 'item') this.syncEmitter.fire();
  }

  private async refreshSelected(namespace: LibraryDocuments, id: WebpageId) {
    const revision = ++this.readRevision;
    const current = () => this.selectedId === id && revision === this.readRevision;
    try {
      const rendered = this.state.webpage.value;
      if (this.state.webpage.phase === 'ready' && rendered?.webpageId === id) {
        const info = await namespace.readWebpageInfo(id);
        if (!current()) return;
        if (info.summary.snapshotAssetId === rendered.assetId) {
          this.updateState({
            info: readyResource({
              annotations: info.annotations,
              metadata: catalogEntry(info),
              readingProgress: info.readingProgress,
            }),
          });
          return;
        }
      }
      const doc = await namespace.readWebpage(id);
      if (!current()) return;
      if (doc.status === 'not-downloaded') throw new Error(localize('error.webpageNotDownloaded'));
      const preview = doc.snapshot
        ? await renderSnapshotPreview(doc.snapshot.bytes, doc.snapshot.format, current)
        : undefined;
      if (!current()) return;
      this.updateState({
        info: readyResource({
          annotations: doc.annotations,
          metadata: catalogEntry(doc),
          readingProgress: doc.readingProgress,
        }),
        webpage:
          preview && doc.summary.snapshotAssetId
            ? readyResource({
                webpageId: id,
                assetId: doc.summary.snapshotAssetId,
                safePreviewHtml: preview.safePreviewHtml,
                inlinePayloads: preview.inlinePayloads,
              })
            : { phase: 'ready' },
      });
      if (this.openIntent?.id === id && this.openIntent.source === 'user') this.saveOpened(id);
    } catch (error) {
      if (current()) {
        const message = toError(error).message;
        this.updateState({ info: errorResource(message), webpage: errorResource(message) });
      }
      throw error;
    }
  }

  private async importContentId(file: File): Promise<string> {
    const cached = this.importContentIds.get(file);
    if (cached) return cached;
    const id = await contentHash(new Uint8Array(await file.arrayBuffer()));
    this.importContentIds.set(file, id);
    return id;
  }

  private async ensureCapacity(namespace: LibraryDocuments, restoreId?: WebpageId): Promise<void> {
    if (this.accountService.account?.allProductsUnlocked === true) return;
    const active = (await namespace.entries()).filter(({ summary }) => summary.isDeleted !== 1);
    if (
      active.length <= FREE_WEBPAGE_LIMIT ||
      (restoreId && active.some(({ id }) => id === restoreId))
    )
      return;
    throw new Error(localize('account.limitReached', { limit: FREE_WEBPAGE_LIMIT }));
  }

  private isCurrentSelection(version: number, id: WebpageId): boolean {
    return this.selectionVersion === version && this.state.selectedId === id;
  }

  private setSyncState(status: 'idle' | 'syncing' | 'error', error?: string): void {
    this.updateState({
      phase: status === 'syncing' ? 'syncing' : 'ready',
      error,
    });
    this.libraryService.updateSyncState({
      status,
      error,
    });
  }

  whenLocalWritesFinish() {
    return this.operationTail;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.operationTail.then(operation);
    this.operationTail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private updateState(change: Partial<WebpageServiceState>): void {
    const previousId = this.selectedId;
    Object.assign(this.state, change);
    if (previousId !== this.selectedId) this.selectionEmitter.fire();
    this.changeEmitter.fire();
  }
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

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw new DOMException('Aborted', 'AbortError');
}

function toError(value: unknown): Error {
  observeCaughtRuntimeError(value);
  if (value instanceof UnsupportedFormatError) {
    return new Error(localize('error.upgradeRequired'), { cause: value });
  }
  return value instanceof Error
    ? value
    : new Error(localize('error.unknown', { reason: String(value) }));
}
