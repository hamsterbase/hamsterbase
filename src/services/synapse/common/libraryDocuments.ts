import type { LocalSearchStorage } from '@/core/localSearchStorage';
import type { CatalogEntry as SynapseEntry } from '@hamsterbase-vendor/synapse';
import { localize } from '@/base/locales/nls';
import type {
  CatalogEntry,
  ReadingProgress,
  WebpageAnnotation,
  WebpageAnnotationChanges,
  WebpageCatalogSummary,
  WebpageSnapshotFormat,
  WebpageInput,
  WebpageUrlInput,
} from '@/core/documentModels';
import { webpageId, type WebpageId } from '@/core/domainTypes';
import type {
  TranslationConfig,
  TranslationSettingsUpdate,
} from '@/base/webpage-translation/translationConfig';
import type { SmartView, SmartViewInput } from '@/core/smartViewModels';
import type { WebpageAnnotationCollection } from '@/core/annotationSort';
import type { BuiltinWebpageSorts, WebpageListScope, WebpageSort } from '@/core/webpageSort';

export type WebpageEdit =
  | { kind: 'title' | 'url' | 'addTag' | 'removeTag'; value: string }
  | { kind: 'read' | 'favorite' | 'deleted'; value: boolean }
  | { kind: 'opened' }
  | { kind: 'addAnnotation'; annotation: WebpageAnnotation }
  | { kind: 'editAnnotation'; id: string; changes: WebpageAnnotationChanges }
  | { kind: 'deleteAnnotation'; id: string; deleted: boolean }
  | { kind: 'readingProgress'; progress: ReadingProgress };

export type ViewEdit =
  | { kind: 'create'; input: SmartViewInput }
  | { kind: 'update'; id: string; patch: Partial<SmartViewInput> }
  | { kind: 'move'; id: string; index: number }
  | { kind: 'delete'; id: string }
  | { kind: 'sort'; scope: WebpageListScope; change: Partial<WebpageSort> };

export interface ViewData {
  readonly views: readonly SmartView[];
  readonly builtinSorts: BuiltinWebpageSorts;
}

export interface SavedWebpage {
  readonly id: WebpageId;
  readonly summary: WebpageCatalogSummary;
}

export interface StoredSnapshot {
  readonly bytes: Uint8Array;
  readonly format: WebpageSnapshotFormat;
  readonly fileName: string;
  readonly mediaType: string;
}

export class WebpageNotDownloadedError extends Error {
  constructor() {
    super(localize('error.webpageNotDownloaded'));
    this.name = 'WebpageNotDownloadedError';
  }
}

export type DocumentSyncScope = { kind: 'global' } | { kind: 'item'; id: WebpageId };
export type DocumentChangeScope = DocumentSyncScope | { kind: 'full' };

/** 一次读取同一 Item 版本的元数据、批注、阅读书签和正文。恢复连接后可重新打开冷网页。 */
export interface StoredWebpageInfo extends SavedWebpage {
  readonly annotations: readonly WebpageAnnotation[];
  readonly readingProgress?: ReadingProgress;
}

export type ReadWebpageResult =
  | (StoredWebpageInfo & { status: 'ready'; snapshot?: StoredSnapshot })
  | { status: 'not-downloaded' };

export interface LibraryDocumentEntry extends SynapseEntry {
  /** 当前文件夹只有远端清单时为真，仅描述本机状态。 */
  readonly remoteOnly?: boolean;
}

export function catalogBookmark(
  entry?: Pick<LibraryDocumentEntry, 'id' | 'summary'>,
): StoredWebpageInfo | undefined {
  if (entry?.summary.fileType === 'url')
    return {
      id: webpageId(entry.id),
      summary: entry.summary as WebpageCatalogSummary,
      annotations: [],
    };
  return undefined;
}

export function catalogEntry(
  entry: Pick<LibraryDocumentEntry, 'id' | 'remoteOnly' | 'summary'>,
): CatalogEntry {
  const summary = entry.summary as WebpageCatalogSummary;
  return {
    id: webpageId(entry.id),
    remoteOnly: entry.remoteOnly,
    snapshotAssetId: summary.snapshotAssetId,
    importContentId: summary.importContentId,
    title: summary.title,
    url: summary.url,
    isRead: summary.isRead === 1,
    isOpened: summary.isOpened === 1 || summary.isRead === 1,
    isFavorite: summary.isFavorite === 1,
    tags: summary.tags,
    createdAt: summary.createdAt,
    importedAt: summary.importedAt,
    updatedAt: summary.updatedAt,
    fileType: summary.fileType,
    size: summary.size,
  };
}

/** 稳定的数据操作。Web 直接调用，Electron 经 IPC 传输相同的参数和结果。 */
export interface LibraryDocuments {
  /** 文件夹客户端的派生索引。读取快照时只访问当前文件夹。 */
  searchIndex?: LocalSearchStorage;
  localSnapshot?(id: WebpageId, asset: string): Promise<StoredSnapshot | undefined>;
  entries(): Promise<readonly LibraryDocumentEntry[]>;
  entry(id: WebpageId): Promise<LibraryDocumentEntry | undefined>;
  readWebpage(id: WebpageId): Promise<ReadWebpageResult>;
  importUrl(input: WebpageUrlInput): Promise<SavedWebpage>;
  replaceSnapshot(
    id: WebpageId,
    snapshot: StoredSnapshot,
    restore?: boolean,
  ): Promise<SavedWebpage>;
  importWebpage(
    input: WebpageInput,
    bytes: Uint8Array,
    fileName: string,
    mediaType: string,
  ): Promise<SavedWebpage>;
  edit(id: WebpageId, change: WebpageEdit): Promise<SavedWebpage>;
  readWebpageInfo(id: WebpageId): Promise<StoredWebpageInfo>;
  readAllAnnotations(): Promise<readonly WebpageAnnotationCollection[]>;
  snapshot(id: WebpageId, allowDeleted: boolean): Promise<StoredSnapshot>;
  fixSummary(id?: WebpageId): Promise<readonly string[]>;
  sync(scope?: DocumentSyncScope): Promise<void>;
  readTranslationConfig(): Promise<TranslationConfig>;
  saveTranslationConfig(update: TranslationSettingsUpdate): Promise<TranslationConfig>;
  views(): Promise<ViewData>;
  editView(edit: ViewEdit): Promise<{ data: ViewData; created?: string; changed: boolean }>;
}
