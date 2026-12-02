import { ReaderViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { WebpageReaderViewModel } from '@/library/view/modules/WebpageReader/view-models/WebpageReaderViewModel';
import { DESKTOP_WEBPAGES_LIBRARY_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { ActivePathContext } from '@/library/workbench/navigation/navigationService';
import { IViewsService, type ViewsService } from '@/library/workbench/views/viewsService';
import { ContextKeyExpr } from '@hamsterbase/foundation/contextkey';

/** 注册正文视图：位于网页库时可用。 */
export class WebpageReaderViewContribution {
  constructor(@IViewsService viewsService: ViewsService) {
    viewsService.registerView(ReaderViewId, {
      when: ContextKeyExpr.regex(
        ActivePathContext.key,
        new RegExp(`^${DESKTOP_WEBPAGES_LIBRARY_PATH}`),
      ),
      ctor: WebpageReaderViewModel,
    });
  }
}
