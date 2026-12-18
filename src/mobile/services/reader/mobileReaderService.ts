import type { CatalogEntry, WebpageId } from '@hamsterbase/domain';
import type { Event } from '@hamsterbase/foundation/event';
import type { ReaderTranslation } from '@/base/webpage-translation/readerTranslation';
import type { WebpageResourcePhase } from '@/services/webpage/common/webpageService';
import type { EbookReaderSession } from '@/services/ebook/common/EbookReaderSession';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { MobileReaderAnnotations } from './MobileReaderAnnotations';

export type MobileReaderMode = 'snapshot' | 'reader';
export type MobileReaderDocumentStatus = 'idle' | 'parsing' | 'ready' | 'unavailable';
export interface MobileReaderState {
  readonly webpageId?: WebpageId;
  readonly webpage?: CatalogEntry;
  readonly deleted: boolean;
  readonly phase: WebpageResourcePhase;
  readonly error?: string;
  readonly showLoading: boolean;
  readonly documentUrl?: string;
  readonly preferredMode: MobileReaderMode;
  readonly displayMode: MobileReaderMode;
  readonly readerStatus: MobileReaderDocumentStatus;
  readonly scrollProgress: number;
  readonly chromeHidden: boolean;
  readonly fadeIn: boolean;
}

export interface MobileReaderService {
  readonly _serviceBrand: undefined;
  readonly state: Readonly<MobileReaderState>;
  readonly onDidChange: Event<void>;
  readonly translation: ReaderTranslation;
  readonly annotations: MobileReaderAnnotations;
  /** 滚动到正文中的批注；正文中已找不到对应文字时打开批注详情。 */
  revealAnnotation(annotationId: string): void;
  toggleTranslation(): void;
  showTranslation(restart?: boolean): void;
  openTranslationSettings(): void;
  setPreferredMode(mode: MobileReaderMode): void;
  setChromeHidden(hidden: boolean): void;
  attachEbookPaging(session: EbookReaderSession): () => void;
  attachFrame(
    frame: HTMLIFrameElement,
    documentUrl: string,
    noteIcon: SVGSVGElement | null,
  ): (() => void) | undefined;
  /**
   * 作为删除横幅的 ref 回调：横幅显示期间把正文下移横幅的高度，避免遮住开头标题。
   * 引用保持不变，可直接传给 `ref`。
   */
  readonly attachDeletedBanner: (banner: HTMLElement | null) => (() => void) | undefined;
  restoreDeletedWebpage(): Promise<void>;
  flushReadingProgress(): void;
  retryLoad(): void;
}

export const IMobileReaderService = createDecorator<MobileReaderService>(
  'hamsterbase.mobile.readerService',
);
