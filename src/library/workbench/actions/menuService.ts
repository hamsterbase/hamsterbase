import type { Event } from '@hamsterbase/foundation/event';
import type { ContextKeyExpression } from '@hamsterbase/foundation/contextkey';
import { createDecorator, type ServicesAccessor } from '@hamsterbase/foundation/instantiation';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';

/** 菜单标识；类型参数是渲染菜单时传给各 Action 的上下文。 */
export class MenuId<C> {
  declare private readonly contextType: C;
  constructor(readonly id: string) {}
}

/**
 * 菜单中的一项操作（参考 VS Code 的 registerAction2 / MenuRegistry）：
 * 标题、图标、可见与可用条件和执行函数在一处声明，菜单组件只负责渲染。
 */
export interface MenuAction<C> {
  readonly id: string;
  readonly menu: MenuId<C>;
  /** 同一菜单内按 order 从小到大排列。 */
  readonly order: number;
  readonly label: (context: C) => string;
  readonly title?: (context: C) => string;
  readonly ariaLabel?: (context: C) => string;
  /** 图标由渲染方解释，workbench 不依赖界面库。 */
  readonly icon?: unknown;
  readonly testId?: string;
  readonly danger?: boolean;
  readonly separatorBefore?: boolean;
  /** 选择后保持菜单打开，由执行函数自行决定何时关闭。 */
  readonly keepOpen?: boolean;
  /** 链接项的地址；存在时渲染为链接。 */
  readonly href?: (context: C) => string;
  readonly when?: ContextKeyExpression;
  readonly visible?: (context: C) => boolean;
  readonly enabled?: (context: C) => boolean;
  /** event 是界面库传入的原始选择事件。 */
  readonly run: (accessor: ServicesAccessor, context: C, event: unknown) => void | Promise<void>;
}

export interface MenuService {
  readonly _serviceBrand: undefined;
  readonly onDidChange: Event<string>;
  registerAction<C>(action: MenuAction<C>): IDisposable;
  /** 返回菜单中满足 when 条件的 Action，已按 order 排序。 */
  getActions<C>(menu: MenuId<C>): readonly MenuAction<C>[];
}

export const IMenuService = createDecorator<MenuService>('hamsterbase.menuService');
