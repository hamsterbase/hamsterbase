import type { Event } from '@hamsterbase/foundation/event';
import { RawContextKey } from '@hamsterbase/foundation/contextkey';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export const WebpageListFocus = new RawContextKey<boolean>('webpageListFocus', false);
export const WebpageListHasNext = new RawContextKey<boolean>('webpageListHasNext', false);
export const WebpageListHasPrevious = new RawContextKey<boolean>('webpageListHasPrevious', false);
export const WebpageListHasCurrent = new RawContextKey<boolean>('webpageListHasCurrent', false);

export interface WebpageListNavigationState {
  /** 键盘光标所在的网页；与“已打开网页”不同，方向键移动后延迟才打开。 */
  readonly cursorId?: string;
  readonly focused: boolean;
}

/**
 * 网页列表的导航状态：可见顺序、键盘光标、焦点与延迟打开都由服务持有，
 * 界面只渲染状态并上报事件。
 */
export interface WebpageListNavigationService {
  readonly _serviceBrand: undefined;
  getState(): WebpageListNavigationState;
  readonly onDidChange: Event<void>;
  /** 更新当前可见的网页顺序；光标失效时回落到已选中网页，再回落到第一条。 */
  setItems(ids: readonly string[], selectedId: string | undefined): void;
  /** 已打开网页变化：光标跟随，并取消尚未触发的延迟打开。 */
  setOpened(id: string | undefined): void;
  setFocused(focused: boolean): void;
  /** 立即打开指定网页（点击）。 */
  open(id: string): void;
  selectNext(): void;
  selectPrevious(): void;
  /** 立即打开光标所在网页。 */
  openCurrent(): void;
  /** 键盘移动光标后请求把它滚动到可见区域；点击和路由变化不触发。 */
  onDidRequestReveal(listener: (id: string) => void): () => void;
  /** 订阅打开请求；实际的路由跳转由浏览 service 完成。 */
  onDidRequestOpen(listener: (id: string) => void): () => void;
  /** 列表离开界面时清空状态并取消延迟打开。 */
  reset(): void;
}

export const IWebpageListNavigationService = createDecorator<WebpageListNavigationService>(
  'hamsterbase.webpageListNavigationService',
);
