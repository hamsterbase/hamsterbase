import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { AnnotationListViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { AnnotationListViewModel } from '@/library/view/modules/DesktopDetailsSidebar/view-models/AnnotationListViewModel';
import { DESKTOP_WEBPAGES_LIBRARY_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { ActivePathContext } from '@/library/workbench/navigation/navigationService';
import { IViewsService, type ViewsService } from '@/library/workbench/views/viewsService';
import { ContextKeyExpr } from '@hamsterbase/foundation/contextkey';

/** 注册详情栏中的批注列表视图，并以它为详情栏的默认视图。 */
export class DetailsViewContribution {
  constructor(@IViewsService viewsService: ViewsService) {
    viewsService.registerView(AnnotationListViewId, {
      when: ContextKeyExpr.regex(
        ActivePathContext.key,
        new RegExp(`^${DESKTOP_WEBPAGES_LIBRARY_PATH}`),
      ),
      part: desktopParts.details,
      ctor: AnnotationListViewModel,
    });
    viewsService.registerPartDefault(desktopParts.details, AnnotationListViewId.id);
  }
}
