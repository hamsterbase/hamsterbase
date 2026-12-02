import { Button, Divider, IconButton, ResizeHandle } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { Maximize2, Minimize2, PanelLeft, PanelRight } from 'lucide-react';
import { IExtensionHostService } from '@/platform/chrome-extension/common/extensionHost';
import { libraryStyles } from '@/library/view/shared/styles/libraryStyles';
import { contentStyles } from '@/library/view/shared/styles/contentStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { DesktopDetailsSidebar } from '@/library/view/modules/DesktopDetailsSidebar/DesktopDetailsSidebar';
import { DesktopWebpageActions } from '@/library/view/modules/DesktopWebpageActions/DesktopWebpageActions';
import { WebpageList } from '@/library/view/modules/WebpageList/WebpageList';
import { WebpageReader } from '@/library/view/modules/WebpageReader/WebpageReader';
import { useElementWidth } from '@/library/view/shared/hooks/useElementWidth';
import { useService } from '@/base/react/useService';
import { ILayoutService } from '@/library/workbench/layout/layoutService';

const DEFAULT_LIST_WIDTH = 260;
const MIN_LIST_WIDTH = 220;

/** 网页库页面：只负责列表、正文与详情栏的布局，区域开合与宽度由 layout 保存。 */
export function WebpagePage() {
  const layoutService = useService(ILayoutService);
  const extensionHost = useService(IExtensionHostService);
  useWatchEvent(
    layoutService.onDidChangePart,
    ({ id, visibilityChanged }) => id === desktopParts.webpageList || visibilityChanged,
  );
  const readingExpanded = !layoutService.getPart(desktopParts.primarySidebar).visible;
  const detailsOpen = layoutService.getPart(desktopParts.details).visible;
  const [availableWidth = 0, observeBody] = useElementWidth();
  const maxListWidth = availableWidth
    ? Math.max(MIN_LIST_WIDTH, Math.min(400, availableWidth - 360))
    : 400;
  const listWidth = Math.min(
    layoutService.getPart(desktopParts.webpageList).size ?? DEFAULT_LIST_WIDTH,
    maxListWidth,
  );

  return (
    <main className={libraryStyles.Root} data-testid={desktopTestIds.library}>
      <div ref={observeBody} className={libraryStyles.Body}>
        <section
          id={desktopTestIds.webpageListPanel}
          data-testid={desktopTestIds.webpageListPanel}
          aria-hidden={readingExpanded}
          inert={readingExpanded}
          style={{
            width: readingExpanded ? 0 : listWidth,
            borderRightWidth: readingExpanded ? 0 : undefined,
          }}
          className={libraryStyles.ListPanel}
        >
          <div className={libraryStyles.ListClip}>
            <WebpageList width={listWidth - 1} />
          </div>
          {readingExpanded ? null : (
            <ResizeHandle
              label={localize('library.resizeList')}
              controls={desktopTestIds.webpageListPanel}
              value={listWidth}
              min={MIN_LIST_WIDTH}
              max={maxListWidth}
              defaultValue={DEFAULT_LIST_WIDTH}
              onChange={(width) => layoutService.setSize(desktopParts.webpageList, width)}
            />
          )}
        </section>

        <section className={contentStyles.Root} data-testid={desktopTestIds.content}>
          <header className={contentStyles.Header}>
            <Divider edge="bottom" />
            <div className={contentStyles.ExpandControl}>
              {extensionHost.isExtension && readingExpanded ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={localize('extension.fullMode')}
                  title={localize('extension.fullMode')}
                  aria-controls={`${desktopTestIds.primarySidebar} ${desktopTestIds.webpageListPanel}`}
                  data-testid={desktopTestIds.readerExpand}
                  onClick={() => layoutService.setVisible(desktopParts.primarySidebar, true)}
                >
                  <PanelLeft aria-hidden size={15} strokeWidth={1.6} />
                  {localize('extension.fullMode')}
                </Button>
              ) : (
                <IconButton
                  type="button"
                  variant="ghost"
                  aria-label={localize(
                    readingExpanded ? 'library.restoreLayout' : 'library.expandReading',
                  )}
                  title={localize(
                    readingExpanded ? 'library.restoreLayout' : 'library.expandReading',
                  )}
                  pressed={readingExpanded}
                  aria-controls={`${desktopTestIds.primarySidebar} ${desktopTestIds.webpageListPanel}`}
                  data-testid={desktopTestIds.readerExpand}
                  onClick={() =>
                    layoutService.setVisible(desktopParts.primarySidebar, readingExpanded)
                  }
                >
                  {readingExpanded ? (
                    <Minimize2
                      aria-hidden
                      className={contentStyles.ExpandIcon}
                      size={16}
                      strokeWidth={1.5}
                    />
                  ) : (
                    <Maximize2
                      aria-hidden
                      className={contentStyles.ExpandIcon}
                      size={16}
                      strokeWidth={1.5}
                    />
                  )}
                </IconButton>
              )}
            </div>
            <DesktopWebpageActions
              trailing={
                <IconButton
                  type="button"
                  aria-label={localize('library.details')}
                  title={localize('library.details')}
                  aria-expanded={detailsOpen}
                  aria-controls={desktopTestIds.annotationSidebar}
                  data-testid={desktopTestIds.contentDetails}
                  variant="ghost"
                  pressed={detailsOpen}
                  onClick={() => layoutService.setVisible(desktopParts.details, !detailsOpen)}
                >
                  <PanelRight aria-hidden size={16} strokeWidth={1.5} />
                </IconButton>
              }
            />
          </header>
          <div className={contentStyles.Body}>
            <div className={contentStyles.Main}>
              <div className={contentStyles.View}>
                <WebpageReader showHeader={false} />
              </div>
            </div>
            <DesktopDetailsSidebar />
          </div>
        </section>
      </div>
    </main>
  );
}
