import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';

/** library 就绪后，窗口回到前台时请求后台同步。 */
export class WebpageSyncTriggersContribution extends Disposable {
  constructor(
    @ILibraryService private readonly libraryService: LibraryService,
    @IWebpageService private readonly webpageService: WebpageService,
  ) {
    super();
    const onVisible = () => {
      if (this.libraryReady() && document.visibilityState === 'visible')
        this.webpageService.requestSync('foreground');
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    this._register(
      toDisposable(() => {
        window.removeEventListener('focus', onVisible);
        document.removeEventListener('visibilitychange', onVisible);
      }),
    );
  }

  private libraryReady(): boolean {
    return this.libraryService.getState().phase === 'ready';
  }
}
