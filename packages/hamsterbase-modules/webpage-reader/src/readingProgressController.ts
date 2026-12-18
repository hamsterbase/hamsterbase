import {
  captureReadingLocation,
  measureReadingScroll,
  restoreReadingLocation,
  type ReadingPositionAdapter,
  type ReadingAnchor,
} from '@hamsterbase-modules/reading-position';
import { translationReadingPosition } from './translationReadingPosition.js';
/** 认定为主动翻阅的最小滚动位移，防止微抖或误触覆写远端进度。 */
const ACTIVE_SCROLL_THRESHOLD_PX = 80;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

export type ReadingProgressMode = 'reader' | 'snapshot';

export interface ReadingProgress {
  readonly anchor: ReadingAnchor;
  readonly mode: ReadingProgressMode;
  readonly updatedAt: number;
  readonly sourceId: string;
}

export interface ReadingProgressHost {
  readonly shouldRestore: (progress: ReadingProgress | undefined) => boolean;
  readonly sameProgress: (a: ReadingProgress | undefined, b: ReadingProgress) => boolean;
  readonly clientId: string;
  readonly onUserScroll: (webpageId: string) => void;
  readonly onSave: (webpageId: string, progress: ReadingProgress) => void;
}

interface AttachedDocument {
  readonly webpageId: string;
  readonly window: Window;
  readonly mode: ReadingProgressMode;
  readonly topInset: number;
  readonly adapter?: ReadingPositionAdapter;
  /** 内层容器为 Element，显式滚过根文档为 null，尚未区分则为 undefined。 */
  activeScroller?: Element | null;
  readonly baselines: WeakMap<EventTarget, number>;
  readonly cleanup: () => void;
}

interface SwitchIntent {
  readonly anchor: ReadingAnchor;
  readonly sourceMode: ReadingProgressMode;
  readonly fallbackScrollTop?: number;
}

/**
 * 桌面与移动端共用的极简阅读进度控制器：
 * - 打开网页或切换模式时按文本锚点恢复一次位置；
 * - 仅在退出/切页/切模式/切后台/批注跳转前写入本地，不触发 S3 同步；
 * - 翻阅时刻单调递增，既接续快钟设备，也在已有更新远端书签到达时省去过期写入。
 */
export class ReadingProgressController {
  private webpageId: string | undefined;
  private latestProgress: ReadingProgress | undefined;
  private lastLocalSavedAt = 0;
  private attached: AttachedDocument | undefined;
  private pendingSwitch: SwitchIntent | undefined;
  private coldRestorePending = false;
  private dirtyAt: number | undefined;
  private suppressUntil = 0;
  private suppressTargetScrollTop: number | undefined;
  private scrollInputAt = -Infinity;
  private readonly handleVisibility: () => void;
  private readonly handlePageHide: () => void;

  constructor(private readonly host: ReadingProgressHost) {
    this.handleVisibility = () => {
      if (document.visibilityState === 'hidden') this.flush();
    };
    this.handlePageHide = () => {
      this.flush();
    };
    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('pagehide', this.handlePageHide);
  }

  /** 切换当前打开的网页前先写本地保存旧网页的脏进度，并重置会话状态。 */
  setWebpage(webpageId: string | undefined, initialProgress?: ReadingProgress): void {
    if (webpageId === this.webpageId) {
      if (initialProgress) this.syncProgress(initialProgress);
      return;
    }
    this.flush();
    this.detachFrame();
    this.webpageId = webpageId;
    this.latestProgress = initialProgress;
    this.pendingSwitch = undefined;
    this.coldRestorePending = Boolean(webpageId);
    this.dirtyAt = undefined;
  }

  /** 收到网页信息更新（冷打开就绪或同步拉取到更新的书签）。 */
  syncProgress(progress: ReadingProgress | undefined): void {
    if (!progress) return;
    if (this.latestProgress && progress.updatedAt < this.latestProgress.updatedAt) return;
    this.latestProgress = progress;
  }

  /** 在快照与阅读模式之间切换前调用：先写本地保存脏进度并记录切换锚点。 */
  prepareModeSwitch(): void {
    this.flush();
    const current = this.attached;
    if (!current) return;
    const captured = captureReadingLocation(
      current.window,
      current.topInset,
      current.activeScroller,
      current.adapter,
    );
    if (captured && captured.scrollTop > 0) {
      this.pendingSwitch = {
        anchor: captured.anchor,
        sourceMode: current.mode,
        fallbackScrollTop: captured.scrollTop,
      };
    }
  }

  /** 绑定新加载的阅读 iframe：完成模式切换或冷打开恢复，并监听用户主动滚动。 */
  attachFrame(options: {
    readonly webpageId: string;
    readonly window: Window;
    readonly mode: ReadingProgressMode;
    readonly topInset?: number;
    /** 冷打开恢复时的顶部避让高度（如移动端悬浮顶栏与安全区），不影响切模式采样与恢复。 */
    readonly coldOpenTopInset?: number;
    readonly skipRestore?: boolean;
  }): () => void {
    if (!this.webpageId || options.webpageId !== this.webpageId) return () => {};
    this.detachFrame();
    const topInset = options.topInset ?? 24;
    const coldOpenTopInset = options.coldOpenTopInset ?? topInset;
    const contentWindow = options.window;
    const adapter = options.mode === 'reader' ? translationReadingPosition : undefined;

    const switchIntent = this.pendingSwitch;
    this.pendingSwitch = undefined;

    let restoredScroller: Element | undefined;
    if (!options.skipRestore) {
      if (switchIntent) {
        const result = restoreReadingLocation(contentWindow, switchIntent.anchor, {
          adapter,
          topOffset: topInset,
          allowRatioFallback: switchIntent.sourceMode === options.mode,
          skipIfShort: false,
        });
        restoredScroller = result.scroller;
        if (
          result.matched === 'none' &&
          switchIntent.sourceMode === options.mode &&
          switchIntent.fallbackScrollTop
        ) {
          contentWindow.scrollTo({
            top: switchIntent.fallbackScrollTop,
            behavior: 'instant',
          });
        }
        this.suppressFor(contentWindow, 250, restoredScroller);
      } else if (this.coldRestorePending) {
        this.coldRestorePending = false;
        const progress = this.latestProgress;
        if (progress && this.host.shouldRestore(progress)) {
          const result = restoreReadingLocation(contentWindow, progress.anchor, {
            adapter,
            topOffset: coldOpenTopInset,
            allowRatioFallback: progress.mode === options.mode,
            skipIfShort: true,
          });
          restoredScroller = result.scroller;
          this.suppressFor(contentWindow, 250, restoredScroller);
        }
      }
    } else {
      this.coldRestorePending = false;
    }

    const baselines = new WeakMap<EventTarget, number>();
    baselines.set(contentWindow, measureReadingScroll(contentWindow).scrollTop);
    if (restoredScroller) {
      baselines.set(
        restoredScroller,
        measureReadingScroll(contentWindow, restoredScroller).scrollTop,
      );
    }
    let activeScroller: Element | null | undefined = restoredScroller;

    // scrollTo 和恢复进度也会产生原生 scroll 事件。只有正文收到滚动输入并实际移动才消点。
    const listeners = new AbortController();
    const listen = { capture: true, passive: true, signal: listeners.signal };
    const doc = contentWindow.document;
    const noteInput = (event: Event) => {
      if (event.isTrusted) this.scrollInputAt = performance.now();
    };
    doc.addEventListener(
      'wheel',
      (event) => {
        if (event.deltaY && !event.ctrlKey) noteInput(event);
      },
      listen,
    );
    doc.addEventListener('touchmove', noteInput, listen);
    doc.addEventListener(
      'keydown',
      (event) => {
        if (SCROLL_KEYS.has(event.key)) noteInput(event);
      },
      listen,
    );
    doc.addEventListener(
      'pointerdown',
      (event) => {
        const element = event.target as HTMLElement | null;
        if (
          event.button === 1 ||
          (element?.clientWidth &&
            event.clientX >=
              element.getBoundingClientRect().left + element.clientLeft + element.clientWidth)
        )
          noteInput(event);
      },
      listen,
    );
    doc.addEventListener(
      'pointermove',
      (event) => {
        if (event.buttons === 1) noteInput(event);
      },
      listen,
    );

    const handleScroll = (event: Event) => {
      if (event.isTrusted && performance.now() - this.scrollInputAt < 500) {
        this.scrollInputAt = -Infinity;
        this.host.onUserScroll(options.webpageId);
      }
      const targetScroller = scrollTargetElement(event.target);
      const key: EventTarget = targetScroller ?? contentWindow;
      const next = measureReadingScroll(contentWindow, targetScroller);
      const now = Date.now();
      if (now < this.suppressUntil) {
        if (
          this.suppressTargetScrollTop === undefined ||
          Math.abs(next.scrollTop - this.suppressTargetScrollTop) <= 48
        ) {
          baselines.set(key, next.scrollTop);
          return;
        }
        this.suppressUntil = 0;
        this.suppressTargetScrollTop = undefined;
      }

      if (next.isShort) return;
      const baseline = baselines.get(key) ?? 0;
      if (
        Math.abs(next.scrollTop - baseline) < ACTIVE_SCROLL_THRESHOLD_PX &&
        this.dirtyAt === undefined
      ) {
        return;
      }
      if (event.target === contentWindow.document || event.target === contentWindow) {
        activeScroller = null;
      } else if (targetScroller) {
        activeScroller = targetScroller;
      }
      this.dirtyAt = Math.max(
        now,
        (this.latestProgress?.updatedAt ?? 0) + 1,
        this.lastLocalSavedAt + 1,
      );
    };

    doc.addEventListener('scroll', handleScroll, listen);
    const attached: AttachedDocument = {
      webpageId: options.webpageId,
      window: contentWindow,
      mode: options.mode,
      topInset,
      adapter,
      baselines,
      get activeScroller() {
        return activeScroller;
      },
      set activeScroller(value: Element | null | undefined) {
        activeScroller = value;
      },
      cleanup: () => listeners.abort(),
    };
    this.attached = attached;

    return () => {
      if (this.attached === attached) {
        this.flush();
        this.detachFrame();
      }
    };
  }

  /** 将非 DOM 输入（如原生硬件音量键翻页）记为一次主动阅读滚动，以便消点并记录进度。 */
  noteUserScrollInput(): void {
    this.scrollInputAt = performance.now();
  }

  /** 在程序补偿滚动（如字号重排、安全区变化）后短暂抑制误判，大幅用户翻动可立即解除。 */
  suppressScroll(durationMs = 160): void {
    const current = this.attached;
    if (current) this.suppressFor(current.window, durationMs, current.activeScroller ?? undefined);
  }

  /** 批注或页内锚点跳转前先保存当前阅读位置，再无条件抑制跳转滚动，避免把批注处当成新进度。 */
  markProgrammaticJump(durationMs = 800): void {
    this.flush();
    this.scrollInputAt = -Infinity;
    this.suppressTargetScrollTop = undefined;
    this.suppressUntil = Math.max(this.suppressUntil, Date.now() + durationMs);
  }

  /** 退出/切页/切模式/切后台/批注跳转前写本地；未翻阅或已有更新远端书签到达时跳过。 */
  flush(): void {
    const current = this.attached;
    if (!current || this.dirtyAt === undefined) return;
    const actionAt = this.dirtyAt;
    this.dirtyAt = undefined;

    if (
      this.latestProgress &&
      this.latestProgress.sourceId !== this.host.clientId &&
      this.latestProgress.updatedAt > actionAt
    ) {
      return;
    }

    const captured = captureReadingLocation(
      current.window,
      current.topInset,
      current.activeScroller,
      current.adapter,
    );
    if (!captured || captured.isShort) return;
    current.baselines.set(current.activeScroller ?? current.window, captured.scrollTop);

    const anchor =
      captured.scrollTop > 0 ? captured.anchor : { text: '', before: '', after: '', ratio: 0 };
    const progress: ReadingProgress = {
      anchor,
      mode: current.mode,
      updatedAt: actionAt,
      sourceId: this.host.clientId,
    };
    if (this.host.sameProgress(this.latestProgress, progress)) return;
    this.latestProgress = progress;
    this.lastLocalSavedAt = Math.max(this.lastLocalSavedAt, progress.updatedAt);
    this.host.onSave(current.webpageId, progress);
  }

  dispose(): void {
    this.flush();
    this.detachFrame();
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('pagehide', this.handlePageHide);
  }

  private suppressFor(view: Window, durationMs: number, scroller?: Element): void {
    this.scrollInputAt = -Infinity;
    const currentTop = measureReadingScroll(view, scroller).scrollTop;
    this.suppressTargetScrollTop = scroller ? undefined : currentTop;
    if (this.attached?.window === view) {
      this.attached.baselines.set(scroller ?? view, currentTop);
    }
    this.suppressUntil = Math.max(this.suppressUntil, Date.now() + durationMs);
  }

  private detachFrame(): void {
    this.scrollInputAt = -Infinity;
    const current = this.attached;
    this.attached = undefined;
    current?.cleanup();
  }
}

function scrollTargetElement(target: EventTarget | null): Element | undefined {
  if (!target || typeof (target as Element).scrollHeight !== 'number') return undefined;
  const element = target as Element;
  return element.scrollHeight > element.clientHeight + 2 ? element : undefined;
}
