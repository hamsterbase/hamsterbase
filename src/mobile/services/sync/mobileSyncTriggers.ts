import type { MobileHostService } from '../host/mobileHostService';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import type { LibraryService } from '@/services/library/common/libraryService';
import type { WebpageService } from '@/services/webpage/common/webpageService';
import type { MobileRouterService } from '../router/mobileRouterService';
import { getActiveMobileTab, type MobileTabId } from '../routes/mobileRoutes';

function shouldSyncOnTabEnter(tab: MobileTabId | undefined): boolean {
  return tab === 'inbox' || tab === 'library' || tab === 'search';
}

/** 移动端前台恢复与进入内容 Tab 时自动触发后台同步。 */
export class MobileSyncTriggers extends Disposable {
  private activeTab: MobileTabId | undefined;

  constructor(
    private readonly libraryService: LibraryService,
    private readonly webpageService: WebpageService,
    private readonly routerService: MobileRouterService,
    host?: MobileHostService,
  ) {
    super();
    this.activeTab = getActiveMobileTab(this.routerService.location.pathname);
    // 原生文件夹库由宿主统一切换 Runtime 的轮询和前台同步。
    if (host?.onActiveChange && !host.storage)
      this._register(
        host.onActiveChange((active) => {
          if (active && this.isReady()) {
            this.webpageService.requestSync('foreground');
          }
        }),
      );
    const requestForegroundSync = () => {
      if (this.isReady() && document.visibilityState === 'visible') {
        this.webpageService.requestSync('foreground');
      }
    };
    this._register(
      this.routerService.onDidChangeLocation(() => {
        const nextTab = getActiveMobileTab(this.routerService.location.pathname);
        const previousTab = this.activeTab;
        this.activeTab = nextTab;
        if (nextTab === previousTab || !shouldSyncOnTabEnter(nextTab)) return;
        this.requestTabSync();
      }),
    );
    if (!host?.onActiveChange) window.addEventListener('focus', requestForegroundSync);
    if (!host?.onActiveChange) document.addEventListener('visibilitychange', requestForegroundSync);
    this._register(
      toDisposable(() => {
        window.removeEventListener('focus', requestForegroundSync);
        document.removeEventListener('visibilitychange', requestForegroundSync);
      }),
    );
  }

  private requestTabSync(): void {
    if (!this.isReady() || document.visibilityState !== 'visible') return;
    this.webpageService.requestSync('tab');
  }

  private isReady(): boolean {
    return this.libraryService.getState().phase === 'ready';
  }
}
