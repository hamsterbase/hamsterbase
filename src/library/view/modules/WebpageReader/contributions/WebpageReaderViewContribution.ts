import { ReaderViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { WebpageReaderViewModel } from '@/library/view/modules/WebpageReader/view-models/WebpageReaderViewModel';
import { DESKTOP_WEBPAGES_LIBRARY_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { ActivePathContext, IViewsService, type ViewsService } from '@hamsterbase/workbench';
import { ContextKeyExpr } from '@hamsterbase/foundation/contextkey';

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
