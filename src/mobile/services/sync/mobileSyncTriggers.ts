import type { MobileHostService } from '../host/mobileHostService';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import type { LibraryService } from '@/services/library/common/libraryService';
import type { WebpageService } from '@/services/webpage/common/webpageService';
import type { MobileRouterService } from '../router/mobileRouterService';
import { getActiveMobileTab, type MobileTabId } from '../routes/mobileRoutes';

const TAB_SYNC_COOLDOWN_MS = 10_000;

function shouldSyncOnTabEnter(tab: MobileTabId | undefined): boolean {
  return tab === 'inbox' || tab === 'library' || tab === 'search';
}

/** 移动端前台恢复、网络恢复与进入内容 Tab 时自动触发后台同步。 */
export class MobileSyncTriggers extends Disposable {
  private activeTab: MobileTabId | undefined;
  private lastSyncedAt: number;

  constructor(
    private readonly libraryService: LibraryService,
    private readonly webpageService: WebpageService,
    private readonly routerService: MobileRouterService,
    host?: MobileHostService,
  ) {
    super();
    this.activeTab = getActiveMobileTab(this.routerService.location.pathname);
    this.lastSyncedAt = this.libraryService.getState().syncStatus === 'error' ? 0 : Date.now();

    const external = host?.storage;
    const cloud = () => {
      void external?.sync().catch(() => undefined);
    };
    if (external) {
      this._register(
        external.onDocumentsChanged((scope) => {
          if (this.isReady())
            void this.webpageService.refreshDocuments(scope).catch(() => undefined);
        }),
      );
      cloud();
    }
    if (host?.onActiveChange)
      this._register(
        host.onActiveChange((active) => {
          if (active && this.isReady()) {
            this.webpageService.requestSync('foreground');
            cloud();
          }
        }),
      );
    const requestForegroundSync = () => {
      if (this.isReady() && document.visibilityState === 'visible') {
        this.webpageService.requestSync('foreground');
        cloud();
      }
    };
    const requestNetworkSync = () => {
      if (this.isReady()) {
        this.webpageService.requestSync('network-online');
        cloud();
      }
    };
    this._register(
      this.webpageService.onDidSync(() => {
        this.lastSyncedAt = Date.now();
      }),
    );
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
    window.addEventListener('online', requestNetworkSync);
    if (!host?.onActiveChange) document.addEventListener('visibilitychange', requestForegroundSync);
    this._register(
      toDisposable(() => {
        window.removeEventListener('focus', requestForegroundSync);
        window.removeEventListener('online', requestNetworkSync);
        document.removeEventListener('visibilitychange', requestForegroundSync);
      }),
    );
  }

  private requestTabSync(): void {
    if (!this.isReady() || document.visibilityState !== 'visible') return;
    const { syncStatus } = this.libraryService.getState();
    if (syncStatus === 'syncing') return;
    const now = Date.now();
    if (syncStatus !== 'error' && now - this.lastSyncedAt < TAB_SYNC_COOLDOWN_MS) return;
    this.lastSyncedAt = now;
    this.webpageService.requestSync('foreground');
  }

  private isReady(): boolean {
    return this.libraryService.getState().phase === 'ready';
  }
}
