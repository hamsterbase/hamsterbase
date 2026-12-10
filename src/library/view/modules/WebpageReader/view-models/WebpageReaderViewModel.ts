import { Emitter } from '@hamsterbase/foundation/event';
import { IKeybindingService, StandardKeyboardEvent } from '@hamsterbase/foundation/keybinding';
import { ReadingProgressController } from '@/base/webpage-reader/readingProgressController';
import {
  WebpageAnnotationFrame,
  displayAnnotationColor,
  type FrameSelection,
  type WebpageAnnotationColor,
} from '@/base/webpage-annotations/webpageAnnotations';
import { createReaderDocument } from '@/base/webpage-reader/readerDocument';
import { createReaderFrameUrl } from '@/base/webpage-reader/readerFrame';
import type { CatalogEntry, WebpageAnnotation } from '@/core/documentModels';
import { webpageId as toWebpageId, type WebpageId } from '@/core/domainTypes';
import {
  IWebpageService,
  type WebpageResourcePhase,
  type WebpageService,
  type WebpageSnapshot,
} from '@/services/webpage/common/webpageService';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { Disposable, MutableDisposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import {
  IWebpageBrowsingService,
  type WebpageBrowsingService,
} from '@/library/services/webpage-browsing/webpageBrowsingService';
import {
  IWebpageInteractionService,
  type ReaderMode,
  type ReaderView,
  type WebpageInteractionService,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import { openDesktopAnnotationOverlay } from '@/library/view/overlays/DesktopAnnotationOverlay/openDesktopAnnotationOverlay';
import { IViewsService, type ViewsService } from '@/library/workbench/views/viewsService';
import {
  IClientIdService,
  type ClientIdService,
} from '@/platform/client-id/common/clientIdService';
import {
  IPreferencesService,
  type PreferencesService,
} from '@/platform/preferences/common/preferencesService';

/** 加载超过这个时长才显示加载提示，避免快速切换时闪烁。 */
const LOADING_DELAY = 1_000;

interface WebpageReaderState {
  phase: WebpageResourcePhase;
  selected: boolean;
  emptyLibrary: boolean;
  error?: string;
  webpage?: CatalogEntry;
  snapshotUrl?: string;
  /** 当前显示在 iframe 中的文档地址；阅读模式尚未生成时为空。 */
  documentUrl?: string;
  /** 实际显示的模式，与页面 service 的阅读模式状态一致。 */
  displayMode: ReaderMode;
  /** 文档由模式切换产生时淡入，打开网页时直接显示。 */
  fadeIn: boolean;
  showLoading: boolean;
}

/** 渲染 iframe 后交给 ViewModel 的元素。 */
export interface ReaderElements {
  readonly root: HTMLElement;
  readonly frame: HTMLIFrameElement;
  readonly noteIcon: SVGSVGElement | null;
  readonly addAnnotationIcon: SVGSVGElement | null;
}

/** 正文视图：快照地址、加载提示、跨端阅读进度与 iframe 内的批注高亮与浮层。 */
export class WebpageReaderViewModel extends Disposable implements ReaderView {
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  private readonly current: WebpageReaderState = {
    phase: 'idle',
    selected: false,
    emptyLibrary: false,
    displayMode: 'snapshot',
    fadeIn: false,
    showLoading: false,
  };
  get state(): Readonly<WebpageReaderState> {
    return this.current;
  }
  private readonly frame = this._register(new MutableDisposable<WebpageAnnotationFrame>());
  private readonly composer = this._register(new MutableDisposable());
  private readonly progressFrame = this._register(new MutableDisposable());
  private readonly progress: ReadingProgressController;
  private snapshot: WebpageSnapshot | undefined;
  private originalUrl = '';
  private readerHtml: string | undefined;
  private readerUrl: string | undefined;
  /** 快照或原链接变化时递增，丢弃过期的阅读模式解析结果。 */
  private readerVersion = 0;
  private frameWindow: Window | undefined;
  /** 已应用的用户选择；变化即一次模式切换。 */
  private appliedMode: ReaderMode;
  private loadingKey: string | undefined;
  private loadingTimer: ReturnType<typeof setTimeout> | undefined;
  private annotations: readonly WebpageAnnotation[] = [];
  private pendingReveal: string | undefined;
  private color: WebpageAnnotationColor = 'yellow';
  private detailsView: string | undefined;

  constructor(
    @IWebpageService private readonly webpageService: WebpageService,
    @IWebpageBrowsingService private readonly browsingService: WebpageBrowsingService,
    @IWebpageInteractionService private readonly interactionService: WebpageInteractionService,
    @IViewsService viewsService: ViewsService,
    @IInstantiationService private readonly instantiationService: IInstantiationService,
    @IKeybindingService private readonly keybindingService: IKeybindingService,
    @IPreferencesService private readonly preferencesService: PreferencesService,
    @IClientIdService clientIdService: ClientIdService,
  ) {
    super();
    this.progress = this._register(
      new ReadingProgressController({
        clientId: clientIdService.clientId,
        onUserScroll: (id) => this.webpageService.onReaderScroll(toWebpageId(id)),
        onSave: (id, progress) => {
          void this.webpageService.updateReadingProgress(toWebpageId(id), progress).catch(() => {});
        },
      }),
    );
    this.appliedMode = interactionService.readerMode.mode;
    this._register(interactionService.onDidChangeReaderMode(() => this.applyReaderMode()));
    this._register(webpageService.onDidChange(() => this.update()));
    this._register(browsingService.onDidChange(() => this.update()));
    this._register(
      interactionService.onDidChangeActiveAnnotation(() =>
        this.frame.value?.setActive(interactionService.activeAnnotationId),
      ),
    );
    // 详情栏切换视图时关闭批注浮层。
    this.detailsView = viewsService.getActiveView(desktopParts.details);
    this._register(
      viewsService.onDidChangeActiveView((part) => {
        if (part !== desktopParts.details) return;
        const view = viewsService.getActiveView(desktopParts.details);
        if (view === this.detailsView) return;
        this.detailsView = view;
        this.composer.clear();
      }),
    );
    this._register(
      toDisposable(() => {
        this.setSnapshot(undefined);
        this.clearLoadingTimer();
      }),
    );
    this.update();
  }

  /** 外观偏好变更重排正文后抑制短时滚动追踪，避免将排版补偿误判为用户翻阅。 */
  notifyLayoutAdjusted(): void {
    this.progress.suppressScroll(180);
  }

  /**
   * 页面 service 的阅读模式变化后更换正文。用户切换时先关闭批注浮层并记下阅读位置，
   * 新文档淡入；批注在新文档加载后按原文重新定位。
   */
  private applyReaderMode(): void {
    const { mode } = this.interactionService.readerMode;
    const switched = mode !== this.appliedMode;
    this.appliedMode = mode;
    if (switched) {
      this.composer.clear();
      this.progress.prepareModeSwitch();
    }
    this.updateDocument();
    if (switched) {
      this.current.fadeIn = true;
    }
    this.emit();
  }

  /** iframe 加载完成后接管其中的批注高亮、选区与跨端阅读进度。 */
  readonly attachFrame = (
    elements: ReaderElements,
    documentUrl: string,
  ): (() => void) | undefined => {
    const webpageId = this.snapshot?.webpageId;
    if (
      !webpageId ||
      documentUrl !== this.current.documentUrl ||
      this.webpageService.selectedId !== webpageId
    )
      return undefined;
    this.frame.clear();
    this.progressFrame.clear();
    const contentWindow = elements.frame.contentWindow;
    if (!contentWindow || !contentWindow.document.body) return undefined;
    const isFrameReady = (): boolean => {
      const { selectedId, webpage } = this.webpageService.getState();
      return (
        this.frame.value === frame &&
        elements.frame.isConnected &&
        selectedId === webpageId &&
        webpage.phase === 'ready'
      );
    };
    const frame = new WebpageAnnotationFrame(contentWindow, {
      noteIconUrl: elements.noteIcon
        ? `data:image/svg+xml,${encodeURIComponent(elements.noteIcon.outerHTML)}`
        : undefined,
      onAnnotationClick: (id, rect) => {
        if (!isFrameReady()) return;
        const annotation = this.annotations.find((item) => item.id === id);
        if (!annotation) return;
        // 先切换详情视图，避免视图切换监听关闭刚打开的浮层。
        this.interactionService.activateFromReader(id);
        this.showComposer(elements, webpageId, { anchor: annotation, rect }, annotation);
      },
      onSelection: (selection) => {
        if (isFrameReady()) this.showComposer(elements, webpageId, selection);
      },
      onKeyDown: (event) => {
        // 网页中的输入框保留自己的按键。
        if (
          (event.target as Element | null)?.closest?.('input, textarea, select, [contenteditable]')
        )
          return;
        this.keybindingService.dispatchEvent(new StandardKeyboardEvent(event), elements.frame);
      },
    });
    frame.setAnnotations(this.annotations);
    frame.setActive(this.interactionService.activeAnnotationId);
    this.frame.value = frame;
    this.frameWindow = contentWindow;
    if (this.current.displayMode === 'reader') {
      this.interactionService.translation.attach(
        contentWindow.document,
        webpageId,
        this.current.webpage?.title ?? '',
        {
          onWillDetach: () => this.progress.flush(),
          onLayoutScroll: () => this.progress.suppressScroll(),
          annotations: elements.addAnnotationIcon
            ? {
                icon: elements.addAnnotationIcon,
                open: (source, rect, initialNote) =>
                  frame.selectTranslatedBlock(source, rect, initialNote),
              }
            : undefined,
        },
      );
    }

    // 定位批注优先于恢复阅读位置。
    const detachProgress = this.progress.attachFrame({
      webpageId,
      window: contentWindow,
      mode: this.current.displayMode,
      skipRestore: Boolean(this.pendingReveal),
    });
    const progressHandle = toDisposable(detachProgress);
    this.progressFrame.value = progressHandle;
    this.flushReveal();
    return () => {
      if (this.progressFrame.value === progressHandle) {
        this.progressFrame.clear();
      }
      if (this.frame.value === frame) {
        this.interactionService.translation.detach();
        this.frame.clear();
        this.frameWindow = undefined;
      }
    };
  };

  revealAnnotation(annotationId: string): void {
    this.pendingReveal = annotationId;
    this.flushReveal();
  }

  flushReadingProgress(): void {
    this.progress.flush();
  }

  private flushReveal(): void {
    const id = this.pendingReveal;
    if (!id) return;
    const state = this.webpageService.getState();
    // 网页仍在加载时保留待定位请求，等当前网页元数据与正文就绪后再判断。
    if (state.info.phase !== 'ready' || state.info.value?.metadata.id !== state.selectedId) return;
    // 数据中已不存在时放弃；存在但正文尚未就绪时保留到 iframe 加载完成。
    if (!this.annotations.some((item) => item.id === id)) {
      this.pendingReveal = undefined;
      return;
    }
    if (!this.frame.value) return;
    this.pendingReveal = undefined;
    this.progress.markProgrammaticJump();
    if (this.frameWindow?.document.documentElement.dataset.hbTranslateMode === 'translated-only') {
      this.interactionService.translation.reveal(this.frame.value.elementsFor(id));
    }
    this.frame.value.focus(id);
  }

  private update(): void {
    const state = this.webpageService.getState();
    const metadata = state.info.value?.metadata;
    const webpage = metadata ?? this.browsingService.state.selected;
    const snapshot = state.webpage.value;
    const infoValue = state.info.value;
    const infoProgress =
      state.info.phase === 'ready' &&
      infoValue &&
      state.selectedId !== undefined &&
      infoValue.metadata.id === state.selectedId
        ? infoValue.readingProgress
        : undefined;

    this.progress.setWebpage(state.selectedId, infoProgress);

    const nextUrl = webpage && webpage.id === snapshot?.webpageId ? webpage.url : undefined;
    this.setSnapshot(snapshot, nextUrl);
    const annotations = state.info.value?.annotations ?? [];
    if (annotations !== this.annotations) {
      this.annotations = annotations;
      this.frame.value?.setAnnotations(annotations);
      if (this.pendingReveal) this.flushReveal();
    }
    const phase = state.selectedId ? state.webpage.phase : 'idle';
    this.updateLoading(phase === 'loading', state.selectedId);
    if (phase !== 'ready' || webpage?.id !== this.current.webpage?.id) {
      this.composer.clear();
    }
    this.current.webpage = webpage;
    this.current.phase = phase;
    this.current.selected = Boolean(state.selectedId);
    this.current.emptyLibrary = state.phase === 'ready' && state.items.length === 0;
    this.current.error = state.webpage.error;
    this.emit();
  }

  /** 原链接也参与正文解析；仅在快照本身变化时替换快照并清空当前阅读文档。 */
  private setSnapshot(snapshot: WebpageSnapshot | undefined, originalUrl?: string): void {
    const snapshotChanged =
      snapshot?.webpageId !== this.snapshot?.webpageId ||
      snapshot?.assetId !== this.snapshot?.assetId ||
      snapshot?.safePreviewHtml !== this.snapshot?.safePreviewHtml ||
      snapshot?.inlinePayloads !== this.snapshot?.inlinePayloads;
    const resolvedUrl =
      originalUrl !== undefined ? originalUrl : snapshotChanged ? '' : this.originalUrl;
    if (!snapshotChanged && resolvedUrl === this.originalUrl) return;
    if (snapshotChanged) {
      this.progress.flush();
    }
    this.snapshot = snapshot;
    this.originalUrl = resolvedUrl;
    this.current.fadeIn = false;
    if (snapshotChanged) {
      if (this.current.snapshotUrl) URL.revokeObjectURL(this.current.snapshotUrl);
      this.current.snapshotUrl = snapshot
        ? createReaderFrameUrl(snapshot.safePreviewHtml, snapshot.inlinePayloads)
        : undefined;
      this.readerHtml = undefined;
      this.setReaderUrl(undefined);
      this.interactionService.setReaderDocumentStatus(snapshot ? 'parsing' : 'idle');
      this.updateDocument();
    }
    const version = ++this.readerVersion;
    if (snapshot) {
      if (this.interactionService.readerMode.mode === 'reader') {
        void this.parseReader(snapshot, resolvedUrl, version);
      } else {
        // 原文模式下先让快照首帧提交，再在下一宏任务解析阅读模式。
        const schedule = () =>
          setTimeout(() => {
            if (version === this.readerVersion)
              void this.parseReader(snapshot, resolvedUrl, version);
          }, 0);
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (version === this.readerVersion) schedule();
          });
        } else {
          schedule();
        }
      }
    }
  }

  private async parseReader(
    snapshot: WebpageSnapshot,
    url: string,
    version: number,
  ): Promise<void> {
    let html: string | undefined;
    try {
      html = await createReaderDocument(
        snapshot.safePreviewHtml,
        url,
        this.preferencesService,
        'desktop',
      );
    } catch {
      html = undefined;
    }
    if (version !== this.readerVersion) return;
    if (html !== undefined && html === this.readerHtml && this.readerUrl) {
      this.interactionService.setReaderDocumentStatus('ready');
      this.updateDocument();
      this.emit();
      return;
    }
    const prevDisplayMode = this.current.displayMode;
    const prevDocumentUrl = this.current.documentUrl;
    const nextStatus = html ? 'ready' : 'unavailable';
    const nextDisplayMode =
      this.interactionService.readerMode.mode === 'reader' && nextStatus !== 'unavailable'
        ? 'reader'
        : 'snapshot';
    const nextReaderUrl = html ? createReaderFrameUrl(html, snapshot.inlinePayloads) : undefined;
    const nextDocumentUrl = nextDisplayMode === 'reader' ? nextReaderUrl : this.current.snapshotUrl;
    if (
      this.frameWindow &&
      nextDocumentUrl !== prevDocumentUrl &&
      (prevDisplayMode === 'reader' || nextDisplayMode === 'reader')
    ) {
      this.progress.prepareModeSwitch();
    }
    this.readerHtml = html;
    this.setReaderUrl(nextReaderUrl);
    this.interactionService.setReaderDocumentStatus(nextStatus);
    this.updateDocument();
    this.emit();
  }

  private setReaderUrl(url: string | undefined): void {
    if (this.readerUrl) URL.revokeObjectURL(this.readerUrl);
    this.readerUrl = url;
  }

  /** 按选择的模式与阅读模式进度决定 iframe 显示的文档，文档变化时释放旧的批注交互。 */
  private updateDocument(): void {
    const { snapshotUrl } = this.current;
    const { displayMode } = this.interactionService.readerMode;
    const documentUrl = displayMode === 'reader' ? this.readerUrl : snapshotUrl;
    this.current.displayMode = displayMode;
    if (documentUrl === this.current.documentUrl) return;
    this.progressFrame.clear();
    this.interactionService.translation.detach();
    this.frame.clear();
    this.frameWindow = undefined;
    this.composer.clear();
    this.current.documentUrl = documentUrl;
  }

  private emit(): void {
    this.changeEmitter.fire();
  }

  private updateLoading(loading: boolean, resourceKey: string | undefined): void {
    const key = loading ? (resourceKey ?? '') : undefined;
    if (key === this.loadingKey) return;
    this.loadingKey = key;
    this.clearLoadingTimer();
    this.current.showLoading = false;
    if (key === undefined) return;
    this.loadingTimer = setTimeout(() => {
      this.loadingTimer = undefined;
      this.current.showLoading = true;
      this.emit();
    }, LOADING_DELAY);
  }

  private clearLoadingTimer(): void {
    if (this.loadingTimer === undefined) return;
    clearTimeout(this.loadingTimer);
    this.loadingTimer = undefined;
  }

  private showComposer(
    elements: ReaderElements,
    webpageId: WebpageId,
    selection: FrameSelection,
    annotation?: WebpageAnnotation,
  ): void {
    const rootRect = elements.root.getBoundingClientRect();
    const frameRect = elements.frame.getBoundingClientRect();
    const width = Math.min(300, Math.max(220, rootRect.width - 24));
    const left = Math.max(
      12,
      Math.min(
        rootRect.width - width - 12,
        frameRect.left - rootRect.left + selection.rect.left + selection.rect.width / 2 - width / 2,
      ),
    );
    const top = Math.max(
      44,
      Math.min(rootRect.height - 64, frameRect.top - rootRect.top + selection.rect.bottom + 8),
    );
    if (annotation) this.color = displayAnnotationColor(annotation.color);
    this.composer.value = openDesktopAnnotationOverlay(this.instantiationService, {
      selection,
      annotation,
      container: elements.root,
      frame: elements.frame,
      left,
      top,
      width,
      color: this.color,
      onColor: (value) => {
        this.color = value;
      },
      onAnnotationClick: (id) => this.interactionService.activateFromReader(id),
      onCreateAnnotation: (input) => this.webpageService.createAnnotation(webpageId, input),
      onUpdateAnnotation: (id, changes) =>
        this.webpageService.updateAnnotation(webpageId, id, changes),
    });
  }
}
