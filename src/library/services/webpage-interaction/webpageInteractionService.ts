import type { ReaderTranslation } from '@/base/webpage-translation/readerTranslation';
import type { WebpageId } from '@/core/domainTypes';
import { RawContextKey } from '@hamsterbase/foundation/contextkey';
import type { Event } from '@hamsterbase/foundation/event';
import { ViewId } from '@/library/workbench/views/viewsService';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';

/** 正文的两种呈现：原始快照，或提取正文后的阅读模式。 */
export type ReaderMode = 'snapshot' | 'reader';

/** 当前网页阅读模式文档的生成进度，由正文视图上报。 */
export type ReaderDocumentStatus = 'idle' | 'parsing' | 'ready' | 'unavailable';

export interface ReaderModeState {
  /** 用户选择的模式，切换网页时保留。 */
  readonly mode: ReaderMode;
  readonly status: ReaderDocumentStatus;
  /** 最近一次解析已确认不可读；切页等待期间保留按钮外观。 */
  readonly lastDocumentUnavailable: boolean;
  /** 实际显示的模式：当前网页无法生成阅读模式时回到快照。 */
  readonly displayMode: ReaderMode;
  /** 当前可以切换模式；快捷键与开关据此启用。 */
  readonly canToggle: boolean;
}

/** 当前网页可以切换快照与阅读模式时为 true。 */
export const ReaderModeAvailableContext = new RawContextKey<boolean>(
  'webpageReaderModeAvailable',
  false,
);

export const TOGGLE_READER_MODE_COMMAND_ID = 'hamsterbase.webpageReader.toggleMode';
export const TOGGLE_TRANSLATION_COMMAND_ID = 'hamsterbase.webpageReader.toggleTranslation';

export interface RevealOptions {
  /** 定位后不把焦点移到目标上。 */
  readonly preserveFocus?: boolean;
}

/** 正文视图：在网页快照中定位并聚焦批注。 */
export interface ReaderView extends IDisposable {
  revealAnnotation(annotationId: string, options?: RevealOptions): void;
  flushReadingProgress(): void;
}

/** 批注列表视图：滚动到对应批注卡片。 */
export interface AnnotationListView extends IDisposable {
  revealAnnotation(annotationId: string): void;
}

/** 网页列表视图：把键盘光标滚动到可见区域；从列表外打开网页后接管焦点。 */
export interface WebpageListView extends IDisposable {
  /** 显示该网页所在行并聚焦列表；列表尚未按新数据渲染时保留最新一次请求，渲染后执行。 */
  focusWebpage(webpageId: string): void;
}

export const ReaderViewId = new ViewId<ReaderView>('desktop.webpageReader');
export const AnnotationListViewId = new ViewId<AnnotationListView>('desktop.annotationList');
export const WebpageListViewId = new ViewId<WebpageListView>('desktop.webpageList');
/** 详情栏中的信息视图，只参与 tab 切换。 */
export const WEBPAGE_INFO_VIEW_ID = 'desktop.webpageInfo';

/**
 * 正文与批注列表的联动：选中是状态，滚动是动作。
 * 模块只上报意图，联动规则全部在这里。
 */
export interface WebpageInteractionService {
  readonly activeAnnotationId: string | undefined;
  readonly onDidChangeActiveAnnotation: Event<void>;
  readonly _serviceBrand: undefined;
  /** 在正文中点击或新建批注：激活并在批注列表中定位。 */
  activateFromReader(annotationId: string): void;
  /** 在批注列表中点击或用方向键切换：激活并在列表与正文中定位。 */
  activateFromList(annotationId: string): void;
  /** 删除批注并提供撤销；撤销失败时重新提示并保留撤销入口。 */
  deleteAnnotation(annotationId: string): Promise<void>;
  /**
   * 从列表外（如搜索）打开网页：当前列表包含该网页时保留筛选，否则在全部网页中打开；
   * 路由生效后把焦点交给网页列表，方向键可以继续切换。
   */
  openWebpage(id: WebpageId): Promise<void>;
  /** 打开网页并定位到指定批注（展开详情批注栏并在正文中滚动高亮）。 */
  openWebpageAnnotation(id: WebpageId, annotationId: string): Promise<void>;
  requestDeleteWebpage(id: WebpageId): Promise<void>;
  restoreWebpage(id: WebpageId): Promise<void>;
  isRestoring(id: WebpageId): boolean;
  readonly onDidChangeRestore: Event<void>;
  openOriginal(url: string): void;
  copyOriginalLink(url: string): Promise<void>;
  exportSnapshot(id: WebpageId): Promise<void>;
  isExporting(id: WebpageId): boolean;
  readonly onDidChangeExport: Event<void>;
  readonly translation: ReaderTranslation;
  readonly onDidChangeTranslation: Event<void>;
  toggleTranslation(): void;
  showTranslation(restart?: boolean): void;
  openTranslationSettings(): void;
  readonly readerMode: ReaderModeState;
  readonly onDidChangeReaderMode: Event<void>;
  /** 在快照与阅读模式之间切换；不可切换时忽略。正文视图负责先关闭批注浮层再更换正文。 */
  setPreferredReaderMode(mode: ReaderMode): void;
  toggleReaderMode(): void;
  /** 显式设置目标阅读模式（如浏览器扩展首次打开网页时直接进入阅读模式）。 */
  setReaderMode(mode: ReaderMode): void;
  /** 正文视图上报当前网页阅读模式文档的进度。 */
  setReaderDocumentStatus(status: ReaderDocumentStatus): void;
}

export const IWebpageInteractionService = createDecorator<WebpageInteractionService>(
  'hamsterbase.webpageInteractionService',
);
