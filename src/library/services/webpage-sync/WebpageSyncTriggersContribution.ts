import type { Event } from '@hamsterbase/foundation/event';
import type { DocumentChangeScope } from '@/services/synapse/common/libraryDocuments';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';

export interface ExternalLibrarySync {
  readonly onDocumentsChanged: Event<DocumentChangeScope>;
  readonly onActiveChange?: Event<boolean>;
  sync(): Promise<void>;
}

/** library 就绪后，窗口回到前台或网络恢复时请求后台同步。 */
export class WebpageSyncTriggersContribution extends Disposable {
  constructor(
    external: ExternalLibrarySync | undefined,
    @ILibraryService private readonly libraryService: LibraryService,
    @IWebpageService private readonly webpageService: WebpageService,
  ) {
    super();
    if (external)
      this._register(
        external.onDocumentsChanged((scope) => {
          if (this.libraryReady())
            void this.webpageService.refreshDocuments(scope).catch(() => undefined);
        }),
      );
    const cloud = () => {
      if (this.webpageService.isSyncPaused) return;
      void external?.sync().catch(() => undefined);
    };
    const requestForegroundSync = () => {
      if (this.libraryReady() && !this.webpageService.isSyncPaused) {
        this.webpageService.requestSync('foreground');
        cloud();
      }
    };
    const requestNetworkSync = () => {
      if (this.libraryReady() && !this.webpageService.isSyncPaused) {
        this.webpageService.requestSync('network-online');
        cloud();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') requestForegroundSync();
    };
    if (external?.onActiveChange) {
      this._register(
        external.onActiveChange((active) => {
          if (active) requestForegroundSync();
        }),
      );
      cloud();
    } else {
      window.addEventListener('focus', onVisible);
      document.addEventListener('visibilitychange', onVisible);
    }
    window.addEventListener('online', requestNetworkSync);
    this._register(
      toDisposable(() => {
        window.removeEventListener('focus', onVisible);
        window.removeEventListener('online', requestNetworkSync);
        document.removeEventListener('visibilitychange', onVisible);
      }),
    );
  }

  private libraryReady(): boolean {
    return this.libraryService.getState().phase === 'ready';
  }
}
