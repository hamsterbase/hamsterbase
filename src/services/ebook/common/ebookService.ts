import type {
  EbookAnnotation,
  EbookAnnotationChanges,
  EbookAnnotationInput,
  EbookCatalogEntry,
  EbookId,
  EbookReadingProgress,
  EbookReadingProgressAnchor,
  StoredEbookInfo,
} from '@hamsterbase/domain';
import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { EbookSource, KV } from '@hamsterbase-modules/ebook';
import type { EbookSettings } from '@/base/ebook-reader/ebookSettings';

export type EbookServicePhase = 'loading' | 'ready' | 'error';

export interface EbookServiceState {
  readonly phase: EbookServicePhase;
  /** 未删除的电子书，按最近阅读或导入时间倒序。 */
  readonly items: readonly EbookCatalogEntry[];
  readonly error?: string;
}

export type EbookImportStatus = 'done' | 'restored' | 'ignored' | 'error';

export interface EbookImportItem {
  readonly fileName: string;
  readonly status: EbookImportStatus;
  readonly retryable?: boolean;
  readonly ebookId?: EbookId;
  readonly error?: string;
}

export interface OpenedEbook {
  readonly id: EbookId;
  readonly metadata: StoredEbookInfo['metadata'];
  readonly source: EbookSource;
  readonly readerCache: KV;
  readonly annotations: readonly EbookAnnotation[];
  readonly readingProgress?: EbookReadingProgress;
}

export interface EbookService {
  readonly _serviceBrand: undefined;
  readonly available: boolean;
  getState(): EbookServiceState;
  readonly onDidChange: Event<void>;
  /** 某本书的批注被本机或其他设备修改。 */
  readonly onDidChangeAnnotations: Event<EbookId>;
  readonly onDidManualSync: Event<void>;
  readonly assetsBaseUrl: string;
  readonly settings: {
    readonly value: EbookSettings;
    readonly onDidChange: Event<void>;
    update(change: Partial<EbookSettings>): void;
  };
  /** 已加载的封面地址；尚未加载时触发后台读取并在完成后发出 onDidChange。 */
  coverUrl(entry: EbookCatalogEntry): string | undefined;
  importFiles(
    files: readonly File[],
    onItem?: (index: number, item: EbookImportItem) => void,
    source?: 'file' | 'upload_dialog',
  ): Promise<readonly EbookImportItem[]>;
  open(id: EbookId): Promise<OpenedEbook>;
  readUpdates(
    id: EbookId,
  ): Promise<Pick<OpenedEbook, 'annotations' | 'readingProgress'> | undefined>;
  createAnnotation(id: EbookId, input: EbookAnnotationInput): Promise<EbookAnnotation>;
  updateAnnotation(
    id: EbookId,
    annotationId: string,
    changes: EbookAnnotationChanges,
  ): Promise<void>;
  /** 软删除批注，返回撤销操作。 */
  deleteAnnotation(id: EbookId, annotationId: string): Promise<() => Promise<void>>;
  /** 静默保存阅读位置，短时间内的多次调用合并写入。 */
  updateReadingProgress(id: EbookId, anchor: EbookReadingProgressAnchor): void;
  flushReadingProgress(): Promise<void>;
  updateTitle(title: string, id: EbookId): Promise<void>;
  updateFavorite(isFavorite: boolean, id: EbookId): Promise<void>;
  /** 软删除电子书，返回撤销操作。 */
  deleteEbook(id: EbookId): Promise<() => Promise<void>>;
  sync(): Promise<void>;
}

export const IEbookService = createDecorator<EbookService>('hamsterbase.ebookService');
