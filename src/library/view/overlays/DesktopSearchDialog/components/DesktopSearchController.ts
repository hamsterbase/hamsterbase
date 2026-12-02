import type { CatalogEntry } from '@/core/documentModels';
import { WebpageSearchIndex } from '@/core/webpageSearch';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import {
  IWebpageInteractionService,
  type WebpageInteractionService,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import { DesktopOverlayController } from '@/library/workbench/overlay/DesktopOverlayController';
import {
  IDesktopOverlayService,
  type DesktopOverlayInitOptions,
  type DesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';

export const DESKTOP_SEARCH_DIALOG_ID = 'desktop-search-dialog';

const RESULT_LIMIT = 50;

/** 网页搜索面板：输入关键词即时匹配本地目录，方向键切换结果，回车打开。 */
export class DesktopSearchController extends DesktopOverlayController {
  static toggle(instantiationService: IInstantiationService): void {
    const overlays = instantiationService.invokeFunction((accessor) =>
      accessor.get(IDesktopOverlayService),
    );
    const current = overlays.getOverlay<DesktopSearchController>(DESKTOP_SEARCH_DIALOG_ID);
    if (current) {
      current.close();
      return;
    }
    DesktopSearchController.open(instantiationService);
  }

  static open(instantiationService: IInstantiationService): void {
    const overlays = instantiationService.invokeFunction((accessor) =>
      accessor.get(IDesktopOverlayService),
    );
    if (overlays.getOverlay(DESKTOP_SEARCH_DIALOG_ID)) return;
    overlays.createOverlay('dialog', DESKTOP_SEARCH_DIALOG_ID, (options) =>
      instantiationService.createInstance(DesktopSearchController, options),
    );
  }

  private queryValue = '';
  private resultsValue: readonly CatalogEntry[] = [];
  private activeIdValue: string | undefined;
  private indexedItems: readonly CatalogEntry[] | undefined;
  private index = new WebpageSearchIndex([]);
  private list: HTMLElement | undefined;
  /** 打开前的焦点位置，取消搜索时回到这里。 */
  private readonly returnFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : undefined;

  constructor(
    options: DesktopOverlayInitOptions,
    @IDesktopOverlayService desktopOverlayService: DesktopOverlayService,
    @IWebpageService private readonly webpageService: WebpageService,
    @IWebpageInteractionService private readonly interaction: WebpageInteractionService,
  ) {
    super(options, desktopOverlayService);
    this._register(webpageService.onDidChange(() => this.refresh()));
    this.refresh();
  }

  get query(): string {
    return this.queryValue;
  }

  /** 关键词的匹配结果；未输入关键词时为空。 */
  get results(): readonly CatalogEntry[] {
    return this.resultsValue;
  }

  get searching(): boolean {
    return this.queryValue.trim().length > 0;
  }

  get activeId(): string | undefined {
    return this.activeIdValue;
  }

  setQuery(query: string): void {
    if (query === this.queryValue) return;
    this.queryValue = query;
    this.activeIdValue = undefined;
    this.refresh(true);
    if (this.list) this.list.scrollTop = 0;
  }

  /** 指针经过结果时更新当前项；不滚动列表，避免与指针位置冲突。 */
  setActive(id: string): void {
    if (id === this.activeIdValue) return;
    this.activeIdValue = id;
    this.emit();
  }

  /** 处理输入框中的导航键，返回是否已处理。 */
  handleKey(key: string, composing: boolean): boolean {
    if (composing) return false;
    if (key === 'ArrowDown') this.move(1);
    else if (key === 'ArrowUp') this.move(-1);
    else if (key === 'Enter') this.openActive();
    else return false;
    return true;
  }

  openActive(): void {
    if (this.activeIdValue) this.open(this.activeIdValue);
  }

  /** 打开网页后焦点交给网页列表，不回到入口按钮。 */
  open(id: string): void {
    const webpage = this.resultsValue.find((item) => item.id === id);
    if (!webpage) return;
    this.dispose();
    void this.interaction.openWebpage(webpage.id);
  }

  /** 取消搜索（Esc、点击外部、再次按快捷键）时焦点回到打开前的位置。 */
  close(): void {
    const target = this.returnFocus;
    this.dispose();
    if (target?.isConnected) target.focus({ preventScroll: true });
  }

  /** 输入框的 ref 回调；打开面板时获得焦点。 */
  readonly attachInput = (input: HTMLInputElement | null): void => {
    input?.focus({ preventScroll: true });
  };

  /** 结果列表的 ref 回调；键盘切换时让当前项保持可见。 */
  readonly attachList = (element: HTMLElement | null): void => {
    this.list = element ?? undefined;
  };

  private move(delta: number): void {
    const results = this.resultsValue;
    if (results.length === 0) return;
    const current = results.findIndex((webpage) => webpage.id === this.activeIdValue);
    const next = Math.min(Math.max(current + delta, 0), results.length - 1);
    const id = results[next]!.id;
    if (id === this.activeIdValue) return;
    this.activeIdValue = id;
    this.emit();
    this.list
      ?.querySelector<HTMLElement>(`[data-search-result="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }

  /** 目录变化时重建索引；当前项仍在结果中则保留，否则回到第一条。 */
  private refresh(queryChanged = false): void {
    const items = this.webpageService.getState().items;
    if (!queryChanged && items === this.indexedItems) return;
    if (items !== this.indexedItems) {
      this.indexedItems = items;
      this.index = new WebpageSearchIndex(items);
    }
    this.resultsValue = this.index.search(this.queryValue, RESULT_LIMIT);
    if (!this.resultsValue.some((webpage) => webpage.id === this.activeIdValue)) {
      this.activeIdValue = this.resultsValue[0]?.id;
    }
    this.emit();
  }
}
