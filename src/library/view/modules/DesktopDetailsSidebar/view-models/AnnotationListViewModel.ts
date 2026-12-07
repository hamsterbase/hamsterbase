import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import {
  AnnotationListViewId,
  IWebpageInteractionService,
  type AnnotationListView,
  type WebpageInteractionService,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import { ILayoutService, type LayoutService } from '@/library/workbench/layout/layoutService';
import { IViewsService, type ViewsService } from '@/library/workbench/views/viewsService';

/**
 * 批注列表视图：把目标卡片滚动到可见区域，只滚动列表本身。
 * 列表不可见或卡片尚未渲染时保留最新一次请求，待可以操作时执行。
 */
export class AnnotationListViewModel extends Disposable implements AnnotationListView {
  private list: HTMLElement | undefined;
  private pending: string | undefined;
  private frame: number | undefined;
  private visible: boolean;
  private annotationCount: number;
  private selectedId: string | undefined;

  constructor(
    @IWebpageService private readonly webpageService: WebpageService,
    @IWebpageInteractionService private readonly interactionService: WebpageInteractionService,
    @ILayoutService private readonly layoutService: LayoutService,
    @IViewsService private readonly viewsService: ViewsService,
  ) {
    super();
    this.visible = this.isVisible();
    this.annotationCount = this.annotationLength();
    this.selectedId = webpageService.selectedId;
    // 列表重新出现、切换网页或批注数量变化时，清理过期请求或把激活的批注重新定位到可见区域。
    const follow = () => {
      const visible = this.isVisible();
      const count = this.annotationLength();
      const nextSelectedId = this.webpageService.selectedId;
      const selectionChanged = nextSelectedId !== this.selectedId;
      const changed =
        selectionChanged || (visible && !this.visible) || count !== this.annotationCount;
      this.visible = visible;
      this.annotationCount = count;
      this.selectedId = nextSelectedId;
      if (selectionChanged) this.pending = undefined;
      const active = this.interactionService.activeAnnotationId;
      if (changed && active) this.pending = active;
      if (this.pending) this.schedule();
    };
    this._register(
      layoutService.onDidChangePart(({ id, visibilityChanged }) => {
        if (id === desktopParts.details && visibilityChanged) follow();
      }),
    );
    this._register(
      viewsService.onDidChangeActiveView((part) => {
        if (part === desktopParts.details) follow();
      }),
    );
    this._register(webpageService.onDidChange(follow));
    this._register(toDisposable(() => this.cancel()));
  }

  readonly attachList = (element: HTMLElement | null): (() => void) | undefined => {
    if (!element) return undefined;
    this.list = element;
    this.schedule();
    return () => {
      if (this.list === element) this.list = undefined;
    };
  };

  revealAnnotation(annotationId: string): void {
    this.pending = annotationId;
    this.schedule();
  }

  /** 等界面提交后再测量位置。 */
  private schedule(): void {
    if (this.frame !== undefined || !this.pending) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      this.flush();
    });
  }

  private flush(): void {
    const id = this.pending;
    if (!id) return;
    if (!this.webpageService.getState().info.value?.annotations.some((item) => item.id === id)) {
      this.pending = undefined;
      return;
    }
    const list = this.list;
    if (!list || !this.isVisible()) return;
    const card = Array.from(list.children).find(
      (child) => child instanceof HTMLElement && child.dataset.annotationId === id,
    );
    if (!card) return;
    this.pending = undefined;
    const listBox = list.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    if (cardBox.top < listBox.top) {
      list.scrollTop += cardBox.top - listBox.top;
    } else if (cardBox.bottom > listBox.bottom) {
      list.scrollTop += Math.min(cardBox.top - listBox.top, cardBox.bottom - listBox.bottom);
    }
  }

  private isVisible(): boolean {
    return (
      this.layoutService.getPart(desktopParts.details).visible &&
      this.viewsService.getActiveView(desktopParts.details) === AnnotationListViewId.id
    );
  }

  private annotationLength(): number {
    return this.webpageService.getState().info.value?.annotations.length ?? 0;
  }

  private cancel(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }
}
