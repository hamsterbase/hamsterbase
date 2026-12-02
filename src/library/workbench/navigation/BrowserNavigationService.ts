import { Emitter } from '@hamsterbase/foundation/event';
import { localize } from '@/base/locales/nls';
import { IContextKeyService, type IContextKey } from '@hamsterbase/foundation/contextkey';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import {
  ActivePathContext,
  type NavigateOptions,
  type NavigationLocation,
  type NavigationRouter,
  type NavigationService,
} from './navigationService';

export class BrowserNavigationService extends Disposable implements NavigationService {
  declare readonly _serviceBrand: undefined;
  private currentLocation = windowLocation();
  private readonly locationEmitter = this._register(new Emitter<void>());
  readonly onDidChangeLocation = this.locationEmitter.event;
  private readonly activePath: IContextKey<string>;
  private router: NavigationRouter | undefined;

  constructor(@IContextKeyService contextKeyService: IContextKeyService) {
    super();
    this.activePath = ActivePathContext.bindTo(contextKeyService);
    this.activePath.set(this.location.pathname);
  }

  get location(): NavigationLocation {
    return this.currentLocation;
  }

  attach(router: NavigationRouter): void {
    this.router = router;
    this.update(router.state.location);
    this._register(toDisposable(router.subscribe((state) => this.update(state.location))));
  }

  navigate(to: string, options?: NavigateOptions): Promise<void> {
    if (!this.router) throw new Error(localize('error.navigationNotReady'));
    return this.router.navigate(to, options);
  }

  private update(location: NavigationLocation): void {
    const current = this.location;
    if (
      current.pathname === location.pathname &&
      current.search === location.search &&
      current.hash === location.hash &&
      current.state === location.state
    )
      return;
    // 先更新 context key，让视图的显示条件在业务 service 收到通知前生效。
    this.currentLocation = location;
    this.activePath.set(location.pathname);
    this.locationEmitter.fire();
  }
}

function windowLocation(): NavigationLocation {
  return {
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    state: undefined,
  };
}
