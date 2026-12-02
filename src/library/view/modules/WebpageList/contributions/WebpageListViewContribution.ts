import { WebpageListViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { WebpageListViewModel } from '@/library/view/modules/WebpageList/view-models/WebpageListViewModel';
import { DESKTOP_WEBPAGES_LIBRARY_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { ActivePathContext } from '@/library/workbench/navigation/navigationService';
import { IViewsService, type ViewsService } from '@/library/workbench/views/viewsService';
import { ContextKeyExpr } from '@hamsterbase/foundation/contextkey';

/** 注册网页列表视图：位于网页库时可用。 */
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
