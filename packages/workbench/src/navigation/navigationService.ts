import type { Event } from '@hamsterbase/foundation/event';
import { RawContextKey } from '@hamsterbase/foundation/contextkey';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

/** 当前路由的 pathname，供视图的显示条件等 context key 表达式使用。 */
export const ActivePathContext = new RawContextKey<string>('activePath', '');

export interface NavigationLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly state: unknown;
}

export interface NavigateOptions {
  readonly replace?: boolean;
  readonly state?: unknown;
}

/** 与 react-router 数据路由兼容的最小接口，workbench 不直接依赖路由库。 */
export interface NavigationRouter {
  readonly state: { readonly location: NavigationLocation };
  subscribe(listener: (state: { readonly location: NavigationLocation }) => void): () => void;
  navigate(to: string, options?: NavigateOptions): Promise<void>;
}

/** 在 React 之外订阅路由，把位置变化通知给 service。 */
export interface NavigationService {
  readonly location: NavigationLocation;
  readonly onDidChangeLocation: Event<void>;
  readonly _serviceBrand: undefined;
  /** 由装配层在创建路由后调用一次。 */
  attach(router: NavigationRouter): void;
  /** 路由生效、位置变化已通知后完成。 */
  navigate(to: string, options?: NavigateOptions): Promise<void>;
}

export const INavigationService = createDecorator<NavigationService>(
  'hamsterbase.navigationService',
);
