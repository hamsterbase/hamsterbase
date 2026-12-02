import { Divider, Segmented, Spinner } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import {
  AnnotationListViewId,
  IWebpageInteractionService,
  WEBPAGE_INFO_VIEW_ID,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import { useService } from '@/base/react/useService';
import { ILayoutService } from '@/library/workbench/layout/layoutService';
import { IViewsService } from '@/library/workbench/views/viewsService';
import { CircleAlert } from 'lucide-react';
import { contentStyles } from '@/library/view/shared/styles/contentStyles';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { DesktopAnnotationPanel } from '@/library/view/modules/DesktopDetailsSidebar/components/DesktopAnnotationPanel/DesktopAnnotationPanel';
import { WebpageInfoPanel } from '@/library/view/modules/DesktopDetailsSidebar/components/WebpageInfoPanel/WebpageInfoPanel';

/** 详情栏模块：批注与网页信息；开合由 layout 保存，当前视图由 views 保存。 */
export function DesktopDetailsSidebar() {
  const webpageService = useService(IWebpageService);
  const layoutService = useService(ILayoutService);
  const viewsService = useService(IViewsService);
  const interactionService = useService(IWebpageInteractionService);
  useWatchEvent(webpageService.onDidChange);
  const webpageState = webpageService.getState();
  useWatchEvent(
    layoutService.onDidChangePart,
    ({ id, visibilityChanged }) => id === desktopParts.details && visibilityChanged,
  );
  const open = layoutService.getPart(desktopParts.details).visible;
  useWatchEvent(viewsService.onDidChangeActiveView, (part) => part === desktopParts.details);
  const view =
    viewsService.getActiveView(desktopParts.details) === WEBPAGE_INFO_VIEW_ID
      ? 'info'
      : 'annotations';
  useWatchEvent(interactionService.onDidChangeActiveAnnotation);
  const { activeAnnotationId } = interactionService;
  const webpageId = webpageState.selectedId;
  const selected = Boolean(webpageId);
  const phase = webpageId ? webpageState.info.phase : 'idle';
  const error = webpageState.info.error;
  const webpage = webpageState.info.value?.metadata;
  const onViewChange = (next: 'annotations' | 'info') =>
    viewsService.setActiveView(
      desktopParts.details,
      next === 'annotations' ? AnnotationListViewId.id : WEBPAGE_INFO_VIEW_ID,
    );
  return (
    <aside
      id={desktopTestIds.annotationSidebar}
      data-testid={desktopTestIds.annotationSidebar}
      aria-label={localize('library.details')}
      aria-hidden={!open}
      inert={!open}
      style={open ? undefined : { width: 0, borderLeftWidth: 0, visibility: 'hidden' }}
      className={annotationStyles.Sidebar}
    >
      <Divider edge="left" />
      <div className={annotationStyles.SidebarInner}>
        <div className={annotationStyles.SidebarTabs}>
          <Segmented<'annotations' | 'info'>
            aria-label={localize('library.details')}
            value={view}
            onChange={onViewChange}
            items={[
              {
                value: 'annotations',
                label: localize('library.annotations'),
                id: 'desktop-details-tab-annotations',
                'aria-controls': 'desktop-details-panel-annotations',
                'data-testid': desktopTestIds.contentAnnotations,
              },
              {
                value: 'info',
                label: localize('library.info'),
                id: 'desktop-details-tab-info',
                'aria-controls': 'desktop-details-panel-info',
                'data-testid': desktopTestIds.contentInfo,
              },
            ]}
          />
        </div>
        <div className={annotationStyles.SidebarSurface}>
          <div
            role="tabpanel"
            id="desktop-details-panel-annotations"
            aria-labelledby="desktop-details-tab-annotations"
            data-active={view === 'annotations'}
            className={
              view === 'annotations' ? annotationStyles.TabPanel : contentStyles.HiddenView
            }
          >
            {phase === 'loading' ? (
              <div className={annotationStyles.Empty} role="status">
                <Spinner aria-hidden className="size-[24px]" strokeWidth={1.3} />
                <p>{localize('common.loading')}</p>
              </div>
            ) : phase === 'error' ? (
              <div className={annotationStyles.Empty} role="alert">
                <CircleAlert aria-hidden size={24} strokeWidth={1.3} />
                <p>{error ?? localize('library.webpageInfoLoadFailed')}</p>
              </div>
            ) : (
              <DesktopAnnotationPanel
                key={webpageId}
                webpageId={webpageId}
                annotations={webpageState.info.value?.annotations ?? []}
                activeAnnotationId={activeAnnotationId}
                onDelete={(id) => interactionService.deleteAnnotation(id)}
                onFocus={(id) => interactionService.activateFromList(id)}
                onUpdate={(owner, id, changes) =>
                  webpageService.updateAnnotation(owner, id, changes)
                }
              />
            )}
          </div>
          <div
            role="tabpanel"
            id="desktop-details-panel-info"
            aria-labelledby="desktop-details-tab-info"
            data-active={view === 'info'}
            className={view === 'info' ? annotationStyles.TabPanel : contentStyles.HiddenView}
          >
            <WebpageInfoPanel webpage={webpage} phase={phase} selected={selected} error={error} />
          </div>
        </div>
      </div>
    </aside>
  );
}
