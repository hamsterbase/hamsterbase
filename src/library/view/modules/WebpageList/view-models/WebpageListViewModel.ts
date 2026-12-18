import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import type { ListImperativeAPI } from 'react-window';
import {
  IWebpageBrowsingService,
  type WebpageBrowsingService,
} from '@/library/services/webpage-browsing/webpageBrowsingService';
import {
  IWebpageListNavigationService,
  type WebpageListNavigationService,
} from '@/library/services/webpage-list/common/webpageListNavigationService';
import type { WebpageListView } from '@/library/services/webpage-interaction/webpageInteractionService';
import { WebpageRowMetrics } from './WebpageRowMetrics';

/** 等待列表按新数据渲染的最多帧数，超过后放弃本次聚焦请求。 */
const MAX_FOCUS_FRAMES = 30;

/**
 * 网页列表视图：键盘移动光标后把它滚动到可见区域；点击和路由变化不滚动。
 * 从列表外打开网页时显示该行并聚焦列表；列表尚未挂载或仍是旧数据时保留最新一次请求。
 */
export class WebpageListViewModel extends Disposable implements WebpageListView {
  readonly metrics = new WebpageRowMetrics();
  private list: ListImperativeAPI | null = null;
  private pendingFocus: string | undefined;
  private remainingFrames = 0;
  private frame: number | undefined;

  constructor(
    @IWebpageListNavigationService private readonly navigationService: WebpageListNavigationService,
    @IWebpageBrowsingService private readonly browsingService: WebpageBrowsingService,
  ) {
    super();
    this._register(toDisposable(navigationService.onDidRequestReveal((id) => this.reveal(id))));
    this._register(browsingService.onDidChange(() => this.schedule()));
    this._register(toDisposable(() => this.cancel()));
  }

  readonly attachList = (list: ListImperativeAPI | null): void => {
    this.list = list;
    this.schedule();
  };

  readonly open = (id: string): void => {
    // 连按方向键时虚拟列表会卸载最初点击的行，焦点应留在列表容器。
    this.list?.element?.focus({ preventScroll: true });
    this.navigationService.open(id);
  };

  focusWebpage(webpageId: string): void {
    this.pendingFocus = webpageId;
    this.remainingFrames = MAX_FOCUS_FRAMES;
    this.schedule();
  }

  private reveal(webpageId: string): void {
    const index = this.browsingService.state.webpages.findIndex((item) => item.id === webpageId);
    if (index >= 0) this.list?.scrollToRow({ align: 'smart', index });
  }

  /** 等界面提交后再滚动和聚焦。 */
  private schedule(): void {
    if (this.frame !== undefined || !this.pendingFocus) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      this.flushFocus();
    });
  }

  private flushFocus(): void {
    const id = this.pendingFocus;
    if (!id) return;
    const webpages = this.browsingService.state.webpages;
    const index = webpages.findIndex((item) => item.id === id);
    if (index < 0) {
      this.pendingFocus = undefined;
      return;
    }
    const list = this.list;
    const element = list?.element;
    // 列表尚未挂载时等 attachList 再执行。
    if (!list || !element) return;
    // 虚拟列表仍按旧行数渲染时等下一帧，避免按过期的行数滚动。
    const renderedCount = Number(
      element.querySelector('[aria-setsize]')?.getAttribute('aria-setsize'),
    );
    if (renderedCount !== webpages.length) {
      this.remainingFrames -= 1;
      if (this.remainingFrames > 0) this.schedule();
      else this.pendingFocus = undefined;
      return;
    }
    this.pendingFocus = undefined;
    list.scrollToRow({ align: 'smart', index });
    element.focus({ preventScroll: true });
  }

  private cancel(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }
}
