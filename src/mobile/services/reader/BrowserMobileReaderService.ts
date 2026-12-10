import { Emitter, Event } from '@hamsterbase/foundation/event';
import { Disposable, MutableDisposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { IMobileHostService, type MobileHostService } from '../host/mobileHostService';
import type { MobileVolumeKeyDirection } from '@/platform/mobile-host/common/mobileHost';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { resolveReaderPaperTheme } from '@/base/webpage-reader/readerAppearance';
import { bindReaderDocument, createReaderDocument } from '@/base/webpage-reader/readerDocument';
import { createReaderFrameUrl } from '@/base/webpage-reader/readerFrame';
import { measureReadingScroll } from '@hamsterbase-vendor/reading-position';
import { ReadingProgressController } from '@/base/webpage-reader/readingProgressController';
import { configuredTranslationConnection } from '@/base/webpage-translation/translationConfig';
import {
  ITranslationService,
  type TranslationService,
} from '@/services/translation/common/translationService';
import { webpageId as toWebpageId, type WebpageId } from '@/core/domainTypes';
import { parseHttpUrl } from '@/core/webpageUrl';
import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import {
  IClientIdService,
  type ClientIdService,
} from '@/platform/client-id/common/clientIdService';
import {
  IPreferencesService,
  type PreferencesService,
} from '@/platform/preferences/common/preferencesService';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import {
  IWebpageService,
  type WebpageService,
  type WebpageSnapshot,
} from '@/services/webpage/common/webpageService';
import {
  MOBILE_TRANSLATION_CONNECTION_PATH,
  MOBILE_TRANSLATION_PATH,
  parseMobileReaderWebpageId,
  type MobileReaderLocationState,
} from '../routes/mobileRoutes';
import { IMobileRouterService, type MobileRouterService } from '../router/mobileRouterService';
import { IMobileToastService, type MobileToastService } from '../toast/mobileToastService';
import { MobileReaderAnnotations } from './MobileReaderAnnotations';
import type {
  MobileReaderDocumentStatus,
  MobileReaderMode,
  MobileReaderService,
  MobileReaderState,
} from './mobileReaderService';

const LOADING_DELAY_MS = 1_000;
/** 阅读模式与原网页快照在首屏为悬浮顶栏预留的高度，不含顶部安全区。 */
const READER_TOP_PADDING = 76;
const SNAPSHOT_TOP_PADDING = 60;
/** 删除横幅底边与正文开头之间保留的间距。 */
const DELETED_BANNER_GAP = 16;
/** 移动端为悬浮工具栏留出空间，字体和颜色由两端共用的阅读样式控制。 */
const MOBILE_READER_CSS = `
    body {
      padding: calc(${READER_TOP_PADDING}px + var(--m-reader-top-inset, 0px)) var(--hb-reader-padding-inline, clamp(20px, 5vw, 32px)) 184px;
      -webkit-text-size-adjust: 100%;
    }
    @media (width < 768px) {
      body > * { max-width: 100%; }
    }
    h1 {
      font-size: 1.55em !important;
      letter-spacing: -0.02em;
      margin-bottom: 0.55em !important;
    }
    h2 {
      font-size: 1.24em !important;
      margin-top: 1.6em !important;
    }
    html[data-hb-translate-mode='translated-only'] h1 + hb-translation {
      font-size: 1.55em;
      letter-spacing: -0.02em;
    }
    html[data-hb-translate-mode='translated-only'] h2 + hb-translation {
      font-size: 1.24em;
    }
    blockquote {
      margin: 1.2em 0 !important;
      padding: 0.15em 0 0.15em 14px !important;
      border-inline-start: 3px solid var(--hb-line) !important;
    }
    pre {
      border-radius: 12px !important;
      padding: 14px 16px !important;
    }
    img, video {
      border-radius: 10px !important;
    }
    .hamsterbase-annotation-active {
      outline: 1.5px solid rgb(40 37 31 / 42%);
      outline-offset: 1px;
    }
  `;

/** 原网页快照仅在首屏预留顶栏高度，避免悬浮顶栏遮挡开头标题。 */
const MOBILE_SNAPSHOT_CSS = `
    body {
      padding-top: calc(${SNAPSHOT_TOP_PADDING}px + var(--m-reader-top-inset, 0px));
      padding-bottom: 96px;
    }
    .hamsterbase-annotation-active {
      outline: 1.5px solid rgb(40 37 31 / 42%);
      outline-offset: 1px;
    }
  `;

/** 读取外层页面的顶部安全区高度。 */
function readSafeAreaTop(): number {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;top:0;visibility:hidden;pointer-events:none;padding-top:var(--m-safe-top)';
  document.body.append(probe);
  const value = Number.parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return value;
}

function isSameDocument(url: URL, documentUrl: string): boolean {
  try {
    const current = new URL(documentUrl);
    return (
      url.origin === current.origin &&
      url.pathname === current.pathname &&
      url.search === current.search
    );
  } catch {
    return false;
  }
}

function decodeFragment(hash: string): string {
  const fragment = hash.slice(1);
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

export class BrowserMobileReaderService extends Disposable implements MobileReaderService {
  declare readonly _serviceBrand: undefined;
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  private readonly frameListeners = this._register(new MutableDisposable());
  private readonly progress: ReadingProgressController;
  readonly translation;
  readonly annotations: MobileReaderAnnotations;
  private frameWindow: Window | undefined;
  private snapshot: WebpageSnapshot | undefined;
  private snapshotUrl: string | undefined;
  private originalUrl = '';
  private readerHtml: string | undefined;
  private readerUrl: string | undefined;
  private readerVersion = 0;
  private routeWebpageId: WebpageId | undefined;
  private loadingKey: string | undefined;
  private loadingTimer: ReturnType<typeof setTimeout> | undefined;
  private preferredModeValue: MobileReaderMode = 'reader';
  private readerStatusValue: MobileReaderDocumentStatus = 'idle';
  private documentUrlValue: string | undefined;
  private fadeInValue = false;
  private showLoadingValue = false;
  /** 当前显示的删除横幅；正文顶部需避开它的底边。 */
  private deletedBanner: HTMLElement | undefined;
  /** 程序为抵消顶部留白变化而滚动的距离，滚动判断中扣除，避免误判为用户下滑而收起工具栏。 */
  private scrollCompensation = 0;
  private scrollProgressValue = 0;
  private chromeHiddenValue = false;

  constructor(
    @ITranslationService private readonly translations: TranslationService,
    @IMobileHostService private readonly host: MobileHostService,
    @IWebpageService private readonly webpageService: WebpageService,
    @IMobileRouterService private readonly routerService: MobileRouterService,
    @IPreferencesService private readonly preferencesService: PreferencesService,
    @IMobileToastService private readonly toastService: MobileToastService,
    @IClipboardService clipboardService: ClipboardService,
    @IClientIdService clientIdService: ClientIdService,
    @IAnalyticsService private readonly analytics: AnalyticsService,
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
    this.annotations = this._register(
      new MobileReaderAnnotations(webpageService, toastService, clipboardService),
    );
    this._register(this.annotations.onDidChange(() => this.changeEmitter.fire()));
    this.translation = this._register(translations.createReader(() => this.changeEmitter.fire()));
    this._register(translations.onDidChange(() => this.translation.configChanged()));
    this._register(routerService.onDidChangeLocation(() => this.syncRoute()));
    this._register(webpageService.onDidChange(() => this.syncFromWebpageService()));
    const syncSurfaceTheme = () => {
      this.host.setSurfaceTheme?.(
        this.routeWebpageId && this.resolveDisplayMode() === 'reader'
          ? resolveReaderPaperTheme(
              this.preferencesService.readerAppearance.paperTheme,
              this.preferencesService.theme,
            )
          : undefined,
      );
    };
    this._register(
      Event.any(
        this.onDidChange,
        this.preferencesService.onDidChangeReaderAppearance,
        this.preferencesService.onDidChangeTheme,
      )(syncSurfaceTheme),
    );
    this._register(
      this.preferencesService.onDidChangeVolumeKeyPaging(() => this.syncVolumeKeyPaging()),
    );
    if (this.host.volumeKey) {
      this._register(this.host.volumeKey.onKey((direction) => this.pageByVolumeKey(direction)));
      const modalObserver = new MutationObserver(() => this.syncVolumeKeyPaging());
      modalObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
      this._register(toDisposable(() => modalObserver.disconnect()));
    }
    this._register(
      toDisposable(() => {
        this.clearSnapshot();
        this.clearLoadingTimer();
        this.host.setSurfaceTheme?.(undefined);
        this.host.volumeKey?.setEnabled(false);
      }),
    );
    // 旋转屏幕会改变顶部安全区和横幅高度，需要重新计算正文顶部留白。
    const handleResize = () => {
      this.updateTopInset(true);
      if (this.frameWindow) this.annotations.handleViewportChange(this.frameWindow.scrollY);
    };
    window.addEventListener('resize', handleResize);
    this._register(toDisposable(() => window.removeEventListener('resize', handleResize)));
    this.syncRoute();
    syncSurfaceTheme();
    this.syncVolumeKeyPaging();
  }

  get state(): Readonly<MobileReaderState> {
    const wpState = this.webpageService.getState();
    const isCurrent = Boolean(this.routeWebpageId && wpState.selectedId === this.routeWebpageId);
    const listed = this.routeWebpageId
      ? wpState.items.find((item) => item.id === this.routeWebpageId)
      : undefined;
    const deleted = Boolean(
      isCurrent && !listed && wpState.deletedSelected?.id === this.routeWebpageId,
    );
    const webpage =
      (isCurrent ? wpState.info.value?.metadata : undefined) ??
      listed ??
      (deleted ? wpState.deletedSelected : undefined);
    return {
      webpageId: this.routeWebpageId,
      webpage,
      deleted,
      phase: isCurrent ? wpState.webpage.phase : this.routeWebpageId ? 'loading' : 'idle',
      error: isCurrent ? wpState.webpage.error : undefined,
      showLoading: this.showLoadingValue,
      documentUrl: this.documentUrlValue,
      preferredMode: this.preferredModeValue,
      displayMode: this.resolveDisplayMode(),
      readerStatus: this.readerStatusValue,
      scrollProgress: this.scrollProgressValue,
      chromeHidden: this.chromeHiddenValue,
      fadeIn: this.fadeInValue,
    };
  }

  toggleTranslation() {
    if (this.translation.active) this.translation.off();
    else this.showTranslation();
  }

  showTranslation(restart = false) {
    if (this.readerStatusValue !== 'ready') return;
    if (!this.translations.ready && !this.translations.error) return;
    if (!configuredTranslationConnection(this.translations.config)) {
      if (!restart) {
        this.analytics.track(ANALYTICS_EVENTS.TRANSLATION_ENABLED, { configured: false });
      }
      this.toastService.show({ message: localize('translation.configureFirst') });
      this.routerService.navigate(MOBILE_TRANSLATION_CONNECTION_PATH);
      return;
    }
    if (!restart) {
      this.analytics.track(ANALYTICS_EVENTS.TRANSLATION_ENABLED, {
        configured: true,
        display_mode: this.translation.mode,
      });
    }
    this.setPreferredMode('reader');
    this.translation.show(restart);
  }

  openTranslationSettings() {
    this.routerService.navigate(MOBILE_TRANSLATION_PATH);
  }

  flushReadingProgress() {
    this.progress.flush();
  }

  setPreferredMode(mode: MobileReaderMode): void {
    if (this.preferredModeValue === mode) return;
    const previousDisplay = this.resolveDisplayMode();
    this.preferredModeValue = mode;
    const nextDisplay = this.resolveDisplayMode();
    if (previousDisplay !== nextDisplay) {
      this.chromeHiddenValue = false;
      this.progress.prepareModeSwitch();
      this.fadeInValue = true;
      if (nextDisplay === 'snapshot') this.translation.off();
      this.updateDocument();
    }
    this.changeEmitter.fire();
  }

  setChromeHidden(hidden: boolean): void {
    if (this.chromeHiddenValue === hidden) return;
    this.chromeHiddenValue = hidden;
    this.changeEmitter.fire();
  }

  revealAnnotation(annotationId: string): void {
    const elements = this.annotations.elementsFor(annotationId);
    if (elements.length === 0) {
      this.annotations.edit(annotationId);
      return;
    }
    this.progress.markProgrammaticJump();
    if (this.frameWindow?.document.documentElement.dataset.hbTranslateMode === 'translated-only') {
      this.translation.reveal(elements);
    }
    this.annotations.focus(annotationId);
  }

  attachFrame(
    frame: HTMLIFrameElement,
    documentUrl: string,
    noteIcon: SVGSVGElement | null,
  ): (() => void) | undefined {
    const webpageId = this.snapshot?.webpageId;
    if (!webpageId || documentUrl !== this.documentUrlValue || this.routeWebpageId !== webpageId)
      return;
    this.frameListeners.clear();
    const contentWindow = frame.contentWindow;
    if (!contentWindow || !contentWindow.document.body) return;

    this.setFrameWindow(contentWindow);
    this.applyMobileReaderStyle();
    this.annotations.attach(contentWindow, noteIcon);
    if (this.resolveDisplayMode() === 'reader') {
      this.translation.attach(contentWindow.document, webpageId, this.state.webpage?.title ?? '', {
        onWillDetach: () => this.progress.flush(),
        onLayoutScroll: () => this.progress.suppressScroll(),
      });
    }
    // 排版变化或图片加载撑高正文时只更新进度，保留工具栏的显隐状态。
    const syncLayout = () => {
      this.progress.suppressScroll(160);
      lastScrollY = measureReadingScroll(contentWindow).scrollTop;
      updateScrollMetrics();
    };
    const appearance =
      this.resolveDisplayMode() === 'reader'
        ? bindReaderDocument(
            contentWindow.document.documentElement,
            this.preferencesService,
            'mobile',
            syncLayout,
          )
        : undefined;
    const coldOpenTopInset = this.updateTopInset(false);

    const detachProgress = this.progress.attachFrame({
      webpageId,
      window: contentWindow,
      mode: this.resolveDisplayMode(),
      coldOpenTopInset,
    });

    let lastScrollY = measureReadingScroll(contentWindow).scrollTop;
    const updateScrollMetrics = () => {
      const metrics = measureReadingScroll(contentWindow);
      const maxScroll = metrics.maxScroll;
      const scrollY = metrics.scrollTop;
      const nextProgress = maxScroll > 0 ? Math.min(1, scrollY / maxScroll) : 1;
      const nextAtEnd =
        maxScroll <= 40 || scrollY + metrics.viewportHeight >= metrics.scrollHeight - 96;
      const delta = scrollY - lastScrollY - this.scrollCompensation;
      lastScrollY = scrollY;
      this.scrollCompensation = 0;

      let nextChromeHidden = this.chromeHiddenValue;
      if (nextAtEnd || scrollY < 48) {
        nextChromeHidden = false;
      } else if (delta > 14 && scrollY > 72) {
        nextChromeHidden = true;
      } else if (delta < -12) {
        nextChromeHidden = false;
      }

      // 按界面显示的整数百分比判断变化：慢速滚动时单次增量很小，也会在跨过百分点时通知界面。
      const changed =
        Math.round(nextProgress * 100) !== Math.round(this.scrollProgressValue * 100) ||
        nextChromeHidden !== this.chromeHiddenValue;

      this.scrollProgressValue = nextProgress;
      this.chromeHiddenValue = nextChromeHidden;

      if (changed) this.changeEmitter.fire();
    };

    const handleScroll = () => {
      updateScrollMetrics();
      this.annotations.handleViewportChange(contentWindow.scrollY);
    };
    const handleClick = (event: MouseEvent) => {
      const selection = contentWindow.getSelection();
      if (selection && !selection.isCollapsed) return;
      const target = event.target as Element | null;
      if (target?.closest('a, button, input, textarea, select, label, summary, video')) return;
      if (this.annotations.handleTap(target)) return;
      this.chromeHiddenValue = !this.chromeHiddenValue;
      this.changeEmitter.fire();
    };
    // 链接不在 iframe 内跳转：iframe 导航会写入浏览器历史，顶栏返回只能先退回 iframe 内的记录。
    const handleLinkClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const link = typeof target?.closest === 'function' ? target.closest('a[href]') : null;
      const href = link?.getAttribute('href');
      if (href === undefined || href === null) return;
      event.preventDefault();
      this.followReaderLink(contentWindow, href);
    };

    contentWindow.addEventListener('scroll', handleScroll, { passive: true });
    contentWindow.document.addEventListener('click', handleClick);
    contentWindow.document.addEventListener('click', handleLinkClick);
    // 正文在 DOM 就绪时即绑定，外链图片之后才加载完成，需随正文高度变化重算进度。
    const FrameResizeObserver = (contentWindow as Window & typeof globalThis).ResizeObserver;
    const resizeObserver = new FrameResizeObserver(() => {
      lastScrollY = measureReadingScroll(contentWindow).scrollTop;
      updateScrollMetrics();
    });
    resizeObserver.observe(contentWindow.document.body);
    const listeners = toDisposable(() => {
      detachProgress();
      resizeObserver.disconnect();
      appearance?.dispose();
      contentWindow.removeEventListener('scroll', handleScroll);
      contentWindow.document.removeEventListener('click', handleClick);
      contentWindow.document.removeEventListener('click', handleLinkClick);
    });
    this.frameListeners.value = listeners;
    updateScrollMetrics();
    return () => {
      if (this.frameListeners.value === listeners) {
        this.detachFrame();
        this.setFrameWindow(undefined);
      }
    };
  }

  readonly attachDeletedBanner = (banner: HTMLElement | null): (() => void) | undefined => {
    if (!banner) return undefined;
    this.deletedBanner = banner;
    this.updateTopInset(true);
    return () => {
      if (this.deletedBanner === banner) this.deletedBanner = undefined;
      this.updateTopInset(true);
    };
  };

  /**
   * 计算正文顶部额外留白：iframe 无法读取宿主的安全区，由外层补上顶部留白；
   * 显示删除横幅时再按横幅实际底边补足。`compensate` 为真且正文已滚动时，按正文实际下移的距离
   * 同步滚动，保持正在阅读的文字不跳动；快照自带的 body 留白覆盖了预留值时不会产生位移。
   */
  private updateTopInset(compensate: boolean): number | undefined {
    const view = this.frameWindow;
    const frame = view?.frameElement;
    const body = view?.document.body;
    if (!view || !frame?.isConnected || !body) return undefined;
    const padding =
      this.resolveDisplayMode() === 'reader' ? READER_TOP_PADDING : SNAPSHOT_TOP_PADDING;
    const safeTop = readSafeAreaTop();
    let inset = safeTop;
    if (this.deletedBanner?.isConnected) {
      const bannerBottom =
        this.deletedBanner.getBoundingClientRect().bottom - frame.getBoundingClientRect().top;
      inset += Math.max(0, Math.ceil(bannerBottom + DELETED_BANNER_GAP - padding - safeTop));
    }
    const reservedHeight = padding + inset;
    const before = Number.parseFloat(view.getComputedStyle(body).paddingTop) || 0;
    view.document.documentElement.style.setProperty('--m-reader-top-inset', `${inset}px`);
    if (!compensate || view.scrollY <= 0) return reservedHeight;
    const shift = (Number.parseFloat(view.getComputedStyle(body).paddingTop) || 0) - before;
    if (shift === 0) return reservedHeight;
    const scrollY = view.scrollY;
    view.scrollBy({ top: shift, behavior: 'instant' });
    this.scrollCompensation += view.scrollY - scrollY;
    this.progress.suppressScroll(120);
    return reservedHeight;
  }

  /** 页内锚点在当前文档中滚动到目标；其他网址在新标签页打开。 */
  private followReaderLink(view: Window, href: string): void {
    let url: URL;
    try {
      url = new URL(href, view.document.baseURI);
    } catch {
      return;
    }
    if (
      url.hash &&
      (isSameDocument(url, view.document.baseURI) || isSameDocument(url, this.originalUrl))
    ) {
      this.scrollToFragment(view, decodeFragment(url.hash));
      return;
    }
    const external = parseHttpUrl(url.href);
    if (external) this.host.openExternal(external);
  }

  private scrollToFragment(view: Window, fragment: string): void {
    const doc = view.document;
    const target = fragment
      ? (doc.getElementById(fragment) ?? doc.getElementsByName(fragment)[0])
      : undefined;
    if (!target && fragment && fragment.toLowerCase() !== 'top') return;
    // 目标停在为顶栏预留的留白下方，不被悬浮顶栏遮住。
    const reserved = Number.parseFloat(view.getComputedStyle(doc.body).paddingTop) || 0;
    const top = target ? target.getBoundingClientRect().top + view.scrollY - reserved : 0;
    this.progress.markProgrammaticJump(400);
    view.scrollTo({ top: Math.max(0, top), behavior: 'instant' });
  }

  async restoreDeletedWebpage(): Promise<void> {
    const id = this.routeWebpageId;
    if (!id) return;
    try {
      await this.webpageService.restoreWebpage(id);
      this.toastService.show({ message: localize('webpage.restored'), variant: 'success' });
    } catch (cause) {
      this.toastService.show({
        message: `${localize('webpage.restoreFailed')}：${errorMessage(cause)}`,
        variant: 'error',
      });
    }
  }

  retryLoad(): void {
    if (!this.routeWebpageId) return;
    void this.webpageService.select(this.routeWebpageId).catch(() => undefined);
  }

  private applyMobileReaderStyle(): void {
    if (!this.frameWindow) return;
    const doc = this.frameWindow.document;
    if (!doc.head) return;
    const mode = this.resolveDisplayMode();
    let styleEl = doc.querySelector<HTMLStyleElement>('style[data-mobile-reader-style]');
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.dataset.mobileReaderStyle = 'true';
      doc.head.append(styleEl);
    }
    styleEl.textContent = mode === 'reader' ? MOBILE_READER_CSS : MOBILE_SNAPSHOT_CSS;
  }

  private resolveDisplayMode(): MobileReaderMode {
    return this.preferredModeValue === 'reader' && this.readerStatusValue !== 'unavailable'
      ? 'reader'
      : 'snapshot';
  }

  private syncRoute(): void {
    const rawId = parseMobileReaderWebpageId(this.routerService.location.pathname);
    let nextId: WebpageId | undefined;
    if (rawId) {
      try {
        nextId = toWebpageId(rawId);
      } catch {
        nextId = undefined;
      }
    }
    if (nextId !== this.routeWebpageId) {
      this.translation.reset();
      this.progress.setWebpage(nextId, undefined);
      this.annotations.setWebpage(nextId);
      this.routeWebpageId = nextId;
      this.scrollProgressValue = 0;
      this.chromeHiddenValue = false;
      if (!nextId) {
        this.clearSnapshot();
        this.updateLoading(false, undefined);
        void this.webpageService.select(undefined).catch(() => undefined);
        this.changeEmitter.fire();
        return;
      }
      const location = this.routerService.location.state as MobileReaderLocationState | null;
      this.webpageService.open(nextId, location?.openSource ?? 'user');
    }
    this.syncFromWebpageService();
  }

  private syncFromWebpageService(): void {
    if (!this.routeWebpageId) return;
    const wpState = this.webpageService.getState();
    if (wpState.selectedId !== this.routeWebpageId) {
      if (wpState.phase === 'ready') {
        void this.webpageService.select(this.routeWebpageId).catch(() => undefined);
      }
      this.updateLoading(true, this.routeWebpageId);
      this.changeEmitter.fire();
      return;
    }

    const infoValue = wpState.info.value;
    const infoProgress =
      wpState.info.phase === 'ready' && infoValue && infoValue.metadata.id === this.routeWebpageId
        ? infoValue.readingProgress
        : undefined;
    this.progress.setWebpage(this.routeWebpageId, infoProgress);

    const metadata = wpState.info.value?.metadata;
    const listed = wpState.items.find((item) => item.id === this.routeWebpageId);
    const snapshot =
      wpState.webpage.value?.webpageId === this.routeWebpageId ? wpState.webpage.value : undefined;
    const nextUrl =
      metadata?.id === this.routeWebpageId ? metadata.url : (listed?.url ?? undefined);
    this.setSnapshot(snapshot, nextUrl);
    this.annotations.refresh();
    this.updateLoading(wpState.webpage.phase === 'loading', this.routeWebpageId);
    this.changeEmitter.fire();
  }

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
    this.fadeInValue = false;
    if (snapshotChanged) {
      if (this.snapshotUrl) URL.revokeObjectURL(this.snapshotUrl);
      this.snapshotUrl = snapshot
        ? createReaderFrameUrl(snapshot.safePreviewHtml, snapshot.inlinePayloads)
        : undefined;
      this.readerHtml = undefined;
      this.setReaderUrl(undefined);
      this.readerStatusValue = snapshot ? 'parsing' : 'idle';
      this.updateDocument();
    }
    const version = ++this.readerVersion;
    if (snapshot) void this.parseReader(snapshot, resolvedUrl, version);
  }

  private clearSnapshot(): void {
    this.progress.flush();
    this.readerVersion += 1;
    this.snapshot = undefined;
    this.originalUrl = '';
    if (this.snapshotUrl) {
      URL.revokeObjectURL(this.snapshotUrl);
      this.snapshotUrl = undefined;
    }
    this.readerHtml = undefined;
    this.setReaderUrl(undefined);
    this.readerStatusValue = 'idle';
    this.detachFrame();
    this.setFrameWindow(undefined);
    this.documentUrlValue = undefined;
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
        'mobile',
      );
    } catch {
      html = undefined;
    }
    if (version !== this.readerVersion) return;
    if (html !== undefined && html === this.readerHtml && this.readerUrl) {
      this.readerStatusValue = 'ready';
      this.updateDocument();
      this.changeEmitter.fire();
      return;
    }
    const prevDisplay = this.resolveDisplayMode();
    const prevDocUrl = this.documentUrlValue;
    const nextStatus: MobileReaderDocumentStatus = html ? 'ready' : 'unavailable';
    const nextDisplay: MobileReaderMode =
      this.preferredModeValue === 'reader' && nextStatus !== 'unavailable' ? 'reader' : 'snapshot';
    const nextReaderUrl = html ? createReaderFrameUrl(html, snapshot.inlinePayloads) : undefined;
    const nextDocUrl = nextDisplay === 'reader' ? nextReaderUrl : this.snapshotUrl;
    if (
      this.frameWindow &&
      nextDocUrl !== prevDocUrl &&
      (prevDisplay === 'reader' || nextDisplay === 'reader')
    ) {
      this.progress.prepareModeSwitch();
    }
    this.readerHtml = html;
    this.setReaderUrl(nextReaderUrl);
    this.readerStatusValue = nextStatus;
    this.updateDocument();
    this.changeEmitter.fire();
  }

  private setReaderUrl(url: string | undefined): void {
    if (this.readerUrl) URL.revokeObjectURL(this.readerUrl);
    this.readerUrl = url;
  }

  private updateDocument(): void {
    const displayMode = this.resolveDisplayMode();
    const nextUrl = displayMode === 'reader' ? this.readerUrl : this.snapshotUrl;
    if (nextUrl === this.documentUrlValue) return;
    this.detachFrame();
    this.setFrameWindow(undefined);
    this.documentUrlValue = nextUrl;
  }

  private setFrameWindow(view: Window | undefined): void {
    this.frameWindow = view;
    this.syncVolumeKeyPaging();
  }

  private syncVolumeKeyPaging(): void {
    this.host.volumeKey?.setEnabled(
      Boolean(
        this.frameWindow &&
        this.resolveDisplayMode() === 'reader' &&
        this.preferencesService.volumeKeyPaging &&
        !document.querySelector('dialog[open]'),
      ),
    );
  }

  private pageByVolumeKey(direction: MobileVolumeKeyDirection): void {
    if (!this.preferencesService.volumeKeyPaging || this.resolveDisplayMode() !== 'reader') return;
    const view = this.frameWindow;
    if (!view || !view.frameElement?.isConnected) return;
    if (document.querySelector('dialog[open]')) return;
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      (active instanceof HTMLElement && active.isContentEditable)
    ) {
      return;
    }

    const metrics = measureReadingScroll(view);
    if (metrics.maxScroll <= 0) return;

    const step = Math.max(120, Math.round(metrics.viewportHeight * 0.88));
    const delta = direction === 'down' ? step : -step;
    const targetTop = Math.min(metrics.maxScroll, Math.max(0, metrics.scrollTop + delta));
    if (Math.abs(targetTop - metrics.scrollTop) < 1) return;

    this.progress.noteUserScrollInput();
    // 兼容 Android Chromium 87（尚不支持 ScrollBehavior 'instant'）。
    view.scrollTo(view.scrollX, targetTop);
  }

  private detachFrame() {
    this.translation.detach();
    this.annotations.detach();
    this.frameListeners.clear();
  }

  private updateLoading(loading: boolean, key: string | undefined): void {
    const nextKey = loading ? (key ?? '') : undefined;
    if (nextKey === this.loadingKey) return;
    this.loadingKey = nextKey;
    this.clearLoadingTimer();
    this.showLoadingValue = false;
    if (nextKey === undefined) return;
    this.loadingTimer = setTimeout(() => {
      this.loadingTimer = undefined;
      this.showLoadingValue = true;
      this.changeEmitter.fire();
    }, LOADING_DELAY_MS);
  }

  private clearLoadingTimer(): void {
    if (this.loadingTimer !== undefined) {
      clearTimeout(this.loadingTimer);
      this.loadingTimer = undefined;
    }
  }
}
