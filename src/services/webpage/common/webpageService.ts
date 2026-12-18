import type { WebpageSnapshotBytesInput, WebpageSnapshotBytesResult } from '@hamsterbase/importers';
import type {
  CatalogEntry,
  DocumentChangeScope,
  ReadingProgress,
  SyncTrigger,
  WebpageAnnotation,
  WebpageAnnotationChanges,
  WebpageAnnotationCollection,
  WebpageAnnotationInput,
  WebpageId,
  WebpageUrlInput,
} from '@hamsterbase/domain';
import type { Event } from '@hamsterbase/foundation/event';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';
import type { SnapshotInlinePayloads } from '@hamsterbase-modules/webpage-reader';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export type WebpageServicePhase = 'loading' | 'ready' | 'syncing' | 'error';

export type WebpageImportStatus = 'done' | 'ignored' | 'error';

export interface WebpageImportInput {
  /** 原始字节用于识别快照；首次导入时原样存为 Asset。 */
  readonly file: File;
  /** 新建网页的标题，通常取自快照元数据，缺失时用文件名。 */
  readonly title: string;
  readonly url: string;
}

export interface WebpageImportCheck {
  readonly contentId: string;
  readonly duplicate: boolean;
  readonly restore?: Pick<CatalogEntry, 'title' | 'url'>;
}

export interface WebpageImportItem {
  readonly fileName: string;
  readonly status: WebpageImportStatus;
  readonly webpageId?: WebpageId;
  readonly duplicateWebpageId?: WebpageId;
  readonly reason?: 'duplicate-asset';
  readonly error?: string;
}

export type WebpageResourcePhase = 'idle' | 'loading' | 'ready' | 'error';
export type WebpageOpenSource = 'auto' | 'user';

export interface WebpageResourceState<T> {
  readonly phase: WebpageResourcePhase;
  readonly value?: T;
  readonly error?: string;
}

export interface WebpageInfo {
  readonly metadata: CatalogEntry;
  readonly annotations: readonly WebpageAnnotation[];
  readonly readingProgress?: ReadingProgress;
}

export interface WebpageSnapshotExport {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly mediaType: string;
}

export interface WebpageSnapshot {
  readonly assetId: string;
  readonly webpageId: WebpageId;
  readonly safePreviewHtml: string;
  readonly inlinePayloads?: SnapshotInlinePayloads;
}

export interface WebpageDraftInput {
  readonly file: File;
  readonly title: string;
  readonly url: string;
}

export interface WebpageDraftState {
  readonly id: WebpageId;
  readonly entry: CatalogEntry;
  readonly saving: boolean;
  readonly error?: string;
}

export interface WebpageServiceState {
  readonly phase: WebpageServicePhase;
  /** 已读到本地目录，或空目录的首次同步已结束，可以固定本次列表。 */
  readonly catalogReady: boolean;
  readonly items: readonly CatalogEntry[];
  readonly selectedId?: WebpageId;
  /** 当前正打开的网页经远端同步删除后保留的摘要，切换网页或恢复后清除。 */
  readonly deletedSelected?: CatalogEntry;
  /** 尚未写入资料库的临时剪藏草稿（如浏览器扩展首次进入阅读模式）。 */
  readonly draft?: WebpageDraftState;
  readonly info: WebpageResourceState<WebpageInfo>;
  readonly webpage: WebpageResourceState<WebpageSnapshot>;
  readonly error?: string;
}

export interface WebpageSearchHit extends CatalogEntry {
  readonly snippet?: string;
}
export interface WebpageSearchResults {
  readonly items: readonly WebpageSearchHit[];
  readonly pending: boolean;
  readonly partial: boolean;
  readonly supportsBody: boolean;
}

export interface WebpageService {
  search(query: string): WebpageSearchResults;
  readonly onDidChangeSearch: Event<void>;
  readonly _serviceBrand: undefined;
  getState(): WebpageServiceState;
  readonly onDidChange: Event<void>;
  readonly onDidSync: Event<void>;
  readonly onWillFlushReadingProgress: Event<void>;
  exportSnapshot(webpageId: WebpageId): Promise<WebpageSnapshotExport>;
  deleteWebpage(webpageId: WebpageId): Promise<() => Promise<void>>;
  restoreWebpage(webpageId: WebpageId): Promise<void>;
  readonly onDidChangeSelection: Event<void>;
  readonly selectedId: WebpageId | undefined;
  select(webpageId: WebpageId | undefined): Promise<void>;
  updateTitle(title: string, id?: WebpageId): Promise<void>;
  updateUrl(url: string, id?: WebpageId): Promise<void>;
  addTag(tag: string): Promise<void>;
  removeTag(tag: string): Promise<void>;
  updateReadState(isRead: boolean, id?: WebpageId): Promise<void>;
  /** 进入阅读器，主动打开在内容就绪时记录，自动预览等待正文滚动。 */
  open(id: WebpageId, source: WebpageOpenSource): void;
  onReaderScroll(id: WebpageId): void;
  updateFavorite(isFavorite: boolean, id?: WebpageId): Promise<void>;
  createAnnotation(webpageId: WebpageId, input: WebpageAnnotationInput): Promise<WebpageAnnotation>;
  updateAnnotation(
    webpageId: WebpageId,
    annotationId: string,
    changes: WebpageAnnotationChanges,
  ): Promise<void>;
  /** 软删除批注，返回针对原网页和批注的撤销操作。 */
  deleteAnnotation(annotationId: string, webpageId?: WebpageId): Promise<() => Promise<void>>;
  /** 读取资料库内当前可读网页的全部批注集合。 */
  readAllAnnotations(): Promise<readonly WebpageAnnotationCollection[]>;
  /** 静默保存跨端阅读书签；不改变网页更新时间，也不阻塞阅读体验。 */
  updateReadingProgress(webpageId: WebpageId, progress: ReadingProgress): Promise<void>;
  importUrl(
    input: WebpageUrlInput,
    limitSource?: 'url_import' | 'share',
  ): Promise<{ id: WebpageId; duplicate: boolean }>;
  upgradeBookmarkSnapshot(id: WebpageId, file: File): Promise<void>;
  importCapture(input: WebpageUrlInput, file: File): Promise<WebpageId>;
  importFiles(
    inputs: readonly WebpageImportInput[],
    enforceCapacity?: boolean,
  ): Promise<readonly WebpageImportItem[]>;
  /** 等待初始目录就绪并读取当前在库网页的全部内容哈希集合（不含软删除项），用于导入预检去重。 */
  getExistingSnapshotAssetIds(): Promise<Set<string>>;
  /** 按原始快照字节导入单篇网页（按打开弹窗时初始化的哈希集合去重，绝不按 URL 去重）。 */
  importSnapshotBytes(
    input: WebpageSnapshotBytesInput,
    existingAssetIds: Set<string>,
  ): Promise<WebpageSnapshotBytesResult>;
  /** 批量写入结束后统一刷新本地目录与搜索索引。 */
  refreshCatalog(): Promise<void>;
  checkImportFile(file: File): Promise<WebpageImportCheck>;
  openDraft(input: WebpageDraftInput): Promise<WebpageId>;
  saveDraft(): Promise<WebpageId>;
  discardDraft(): void;
  readonly isSyncPaused: boolean;
  /** 临时暂停同步；关闭后释放句柄并可按需触发一次全量同步。 */
  suspendSync(options?: { readonly syncOnResume?: boolean }): IDisposable;
  /** 等待底层暂停状态已生效（例如 Electron 主进程已完成 setSyncPaused(true)）。 */
  whenSyncPaused(): Promise<void>;
  requestSync(reason: SyncTrigger): void;
  refreshDocuments(scope: DocumentChangeScope): Promise<void>;
  sync(): Promise<void>;
}

export const IWebpageService = createDecorator<WebpageService>('hamsterbase.webpageService');
