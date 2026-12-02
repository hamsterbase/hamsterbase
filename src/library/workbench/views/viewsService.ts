import type { Event } from '@hamsterbase/foundation/event';
import type { ContextKeyExpression } from '@hamsterbase/foundation/contextkey';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';

/** 视图标识；类型参数是视图对外的接口。 */
export class ViewId<T extends IDisposable> {
  declare private readonly viewType: T;
  constructor(readonly id: string) {}
}

export interface ViewDescriptor<T extends IDisposable> {
  /** 视图是否可用；不满足时视图被关闭（参考 VS Code 的 when）。 */
  readonly when?: ContextKeyExpression;
  /** 所在区域；openView 会打开该区域并切换到此视图。 */
  readonly part?: string;
  // oxlint-disable-next-line typescript/no-explicit-any -- 构造参数由依赖注入提供。
  readonly ctor: new (...args: any[]) => T;
}

/**
 * 视图机制（参考 VS Code 的 IViewsService）：可用性由显示条件决定，
 * 区域开合由 layout 保存，区域内当前显示的视图由本 service 保存。
 */
export interface ViewsService {
  readonly onDidChangeViews: Event<void>;
  readonly onDidChangeActiveView: Event<string>;
  readonly _serviceBrand: undefined;
  registerView<T extends IDisposable>(id: ViewId<T>, descriptor: ViewDescriptor<T>): IDisposable;
  /** 声明区域的默认视图；区域内视图全部不可用时恢复为默认。 */
  registerPartDefault(part: string, viewId: string): void;
  getView<T extends IDisposable>(id: ViewId<T>): T | undefined;
  /** 打开可用的视图：同时打开所在区域并切换到它；不可用时返回 undefined。 */
  openView<T extends IDisposable>(id: ViewId<T>): Promise<T | undefined>;
  getActiveView(part: string): string | undefined;
  setActiveView(part: string, viewId: string): void;
}

export const IViewsService = createDecorator<ViewsService>('hamsterbase.viewsService');
