import { Divider, IconButton } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { Maximize2, Minimize2, PanelRight } from 'lucide-react';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { LibrarySplitLayout } from '@/library/view/shared/components/LibrarySplitLayout/LibrarySplitLayout';
import { contentStyles } from '@/library/view/shared/styles/contentStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { IWebpageBrowsingService } from '@/library/services/webpage-browsing/webpageBrowsingService';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { DesktopDetailsSidebar } from '@/library/view/modules/DesktopDetailsSidebar/DesktopDetailsSidebar';
import { DesktopWebpageActions } from '@/library/view/modules/DesktopWebpageActions/DesktopWebpageActions';
import { WebpageList } from '@/library/view/modules/WebpageList/WebpageList';
import { WebpageReader } from '@/library/view/modules/WebpageReader/WebpageReader';
import { useService } from '@/base/react/useService';
import { ILayoutService } from '@hamsterbase/workbench';

/** 网页库页面：只负责列表、正文与详情栏的布局，区域开合与宽度由 layout 保存。 */
export function WebpagePage() {
  const layoutService = useService(ILayoutService);
  const preferences = useService(IPreferencesService);
  const browsing = useService(IWebpageBrowsingService);
  const interaction = useService(IWebpageInteractionService);
  useWatchEvent(layoutService.onDidChangePart, ({ visibilityChanged }) => visibilityChanged);
  useWatchEvent(preferences.onDidChangeReaderAppearance);
  useWatchEvent(browsing.onDidChange);
  useWatchEvent(interaction.onDidChangeReaderMode);
  const readingExpanded = !layoutService.getPart(desktopParts.primarySidebar).visible;
  const layoutLabel = localize(readingExpanded ? 'library.restoreLayout' : 'library.expandReading');
  const LayoutIcon = readingExpanded ? Minimize2 : Maximize2;
  const detailsOpen = layoutService.getPart(desktopParts.details).visible;
  const readingPaperTheme =
    readingExpanded &&
    browsing.state.selected &&
    interaction.readerMode.displayMode === 'reader' &&
    preferences.readerAppearance.paperTheme !== 'app'
      ? preferences.readerAppearance.paperTheme
      : undefined;

  return (
    <LibrarySplitLayout
      testId={desktopTestIds.library}
      listId={desktopTestIds.webpageListPanel}
      listPart={desktopParts.webpageList}
      resizeLabel={localize('library.resizeList')}
      renderList={(width) => <WebpageList width={width} />}
    >
      <section
        className={contentStyles.Root}
        data-reader-theme={readingPaperTheme}
        data-testid={desktopTestIds.content}
      >
        <header className={contentStyles.Header}>
          <Divider edge="bottom" />
          <div className={contentStyles.ExpandControl}>
            <IconButton
              type="button"
              variant="ghost"
              aria-label={layoutLabel}
              title={layoutLabel}
              pressed={readingExpanded}
              aria-controls={`${desktopTestIds.primarySidebar} ${desktopTestIds.webpageListPanel}`}
              data-testid={desktopTestIds.readerExpand}
              onClick={() => layoutService.setVisible(desktopParts.primarySidebar, readingExpanded)}
            >
              <LayoutIcon
                aria-hidden
                className={contentStyles.ExpandIcon}
                size={16}
                strokeWidth={1.5}
              />
            </IconButton>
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
    </LibrarySplitLayout>
  );
}
