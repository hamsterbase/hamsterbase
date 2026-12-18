import { WebpageListViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { WebpageListViewModel } from '@/library/view/modules/WebpageList/view-models/WebpageListViewModel';
import { DESKTOP_WEBPAGES_LIBRARY_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { ActivePathContext, IViewsService, type ViewsService } from '@hamsterbase/workbench';
import { ContextKeyExpr } from '@hamsterbase/foundation/contextkey';

export class WebpageListViewContribution {
  constructor(@IViewsService viewsService: ViewsService) {
    viewsService.registerView(WebpageListViewId, {
      when: ContextKeyExpr.regex(
        ActivePathContext.key,
        new RegExp(`^${DESKTOP_WEBPAGES_LIBRARY_PATH}`),
      ),
      ctor: WebpageListViewModel,
    });
  }
}
