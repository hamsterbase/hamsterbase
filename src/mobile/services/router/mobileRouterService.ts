import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface MobileRouterLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly state?: unknown;
  /** 当前历史记录的标识；返回同一条记录时不变，改写地址（replace）时会换新。 */
  readonly key: string;
}

/** 最近一次导航的方式：进入新记录、在历史中前进后退，或改写当前记录。 */
export type MobileHistoryAction = 'PUSH' | 'POP' | 'REPLACE';

export interface MobileRouterState {
  readonly location: MobileRouterLocation;
  readonly historyAction: string;
}

export interface MobileRouterNavigateOptions {
  readonly replace?: boolean;
}

export interface MobileRouterLike {
  readonly state: MobileRouterState;
  subscribe(listener: (state: MobileRouterState) => void): () => void;
  navigate(to: string, options?: MobileRouterNavigateOptions): Promise<void> | void;
}

export interface MobileRouterService {
  readonly _serviceBrand: undefined;
  readonly location: MobileRouterLocation;
  readonly historyAction: MobileHistoryAction;
  readonly onDidChangeLocation: Event<void>;
  attach(router: MobileRouterLike): void;
  navigate(to: string, options?: MobileRouterNavigateOptions): void;
}

export const IMobileRouterService = createDecorator<MobileRouterService>(
  'hamsterbase.mobile.routerService',
);
