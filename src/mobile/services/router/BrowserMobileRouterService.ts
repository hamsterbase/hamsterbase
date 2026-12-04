import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import type {
  MobileHistoryAction,
  MobileRouterLike,
  MobileRouterLocation,
  MobileRouterNavigateOptions,
  MobileRouterService,
  MobileRouterState,
} from './mobileRouterService';

function readWindowLocation(): MobileRouterLocation {
  // 路由把历史记录标识写在 history.state 中；挂载路由前没有时使用与路由相同的默认值。
  const state = window.history.state as { readonly key?: unknown; readonly usr?: unknown } | null;
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    state: state?.usr,
    key: typeof state?.key === 'string' ? state.key : 'default',
  };
}

function toHistoryAction(action: string): MobileHistoryAction {
  return action === 'PUSH' || action === 'REPLACE' ? action : 'POP';
}

export class BrowserMobileRouterService extends Disposable implements MobileRouterService {
  declare readonly _serviceBrand: undefined;
  private currentLocation = readWindowLocation();
  private currentHistoryAction: MobileHistoryAction = 'POP';
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChangeLocation = this.changeEmitter.event;
  private router: MobileRouterLike | undefined;

  get location(): MobileRouterLocation {
    return this.currentLocation;
  }

  get historyAction(): MobileHistoryAction {
    return this.currentHistoryAction;
  }

  attach(router: MobileRouterLike): void {
    this.router = router;
    this.update(router.state);
    this._register(toDisposable(router.subscribe((state) => this.update(state))));
  }

  navigate(to: string, options?: MobileRouterNavigateOptions): void {
    if (!this.router) throw new Error(localize('error.navigationNotReady'));
    void this.router.navigate(to, options);
  }

  private update({ location, historyAction }: MobileRouterState): void {
    if (
      this.currentLocation.pathname === location.pathname &&
      this.currentLocation.search === location.search &&
      this.currentLocation.hash === location.hash &&
      this.currentLocation.key === location.key
    ) {
      return;
    }
    this.currentLocation = location;
    this.currentHistoryAction = toHistoryAction(historyAction);
    this.changeEmitter.fire();
  }
}
