import type { ReactNode } from 'react';
import '@/library/view/shared/styles/ruleFeedback.css';
import { localize } from '@/base/locales/nls';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { SidebarLayout } from '@/library/view/shared/components/SidebarLayout/SidebarLayout';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { ILayoutService } from '@hamsterbase/workbench';
import { useService } from '@/base/react/useService';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { matchPath, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { DesktopSidebar } from '@/library/view/modules/DesktopSidebar/DesktopSidebar';
import { AnnotationsPage } from '@/library/view/pages/Annotations/AnnotationsPage/AnnotationsPage';
import { WebpagePage } from '@/library/view/pages/Webpages/Library/WebpagePage/WebpagePage';
import { EbookShelfPage } from '@/library/view/pages/Ebooks/EbookShelfPage/EbookShelfPage';
import { LanguagePage } from '@/library/view/pages/Settings/LanguagePage/LanguagePage';
import { AccountPage } from '@/library/view/pages/Settings/AccountPage/AccountPage';
import { TranslationPage } from '@/library/view/pages/Settings/TranslationPage/TranslationPage';
import { ImportPage } from '@/library/view/pages/Settings/ImportPage/ImportPage';
import { LibraryPage } from '@/library/view/pages/Settings/LibraryPage/LibraryPage';
import { ThemePage } from '@/library/view/pages/Settings/ThemePage/ThemePage';
import { PrivacyPage } from '@/library/view/pages/Settings/PrivacyPage/PrivacyPage';
import { SettingsLayout } from '@/library/view/shared/components/SettingsLayout/SettingsLayout';
import {
  DESKTOP_ANNOTATIONS_PATH,
  DESKTOP_EBOOKS_PATH,
  DESKTOP_EBOOK_ROUTE,
  DESKTOP_WEBPAGES_LIBRARY_PATH,
  DESKTOP_WEBPAGE_ROUTE,
  DESKTOP_SETTINGS_PATH,
  DESKTOP_SETTINGS_THEME_PATH,
} from '@/library/services/desktop-routes/desktopRoutes';
import { IWebpageBrowsingService } from '@/library/services/webpage-browsing/webpageBrowsingService';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { DesktopOverlayHost } from '@/library/view/DesktopOverlayHost/DesktopOverlayHost';
import { appStyles } from '@/library/view/LibraryWorkbench/styles/appStyles';

export interface LibraryWorkbenchProps {
  readonly syncButton: ReactNode;
  readonly storageSettings: ReactNode;
  readonly desktopSettings?: ReactNode;
  readonly inboxServerSettings?: ReactNode;
  readonly hasLegacyFolderImport?: boolean;
  readonly cacheDescription?: string;
  readonly compactSidebar?: boolean;
  readonly sidebarFooter?: ReactNode;
}

export function LibraryWorkbench({
  syncButton,
  storageSettings,
  desktopSettings,
  inboxServerSettings,
  hasLegacyFolderImport,
  cacheDescription,
  compactSidebar,
  sidebarFooter,
}: LibraryWorkbenchProps) {
  const location = useLocation();
  const ebooks = useService(IEbookService);
  const layoutService = useService(ILayoutService);
  const preferences = useService(IPreferencesService);
  const browsing = useService(IWebpageBrowsingService);
  const interaction = useService(IWebpageInteractionService);
  useWatchEvent(
    layoutService.onDidChangePart,
    (change) => change.id === desktopParts.primarySidebar,
  );
  useWatchEvent(preferences.onDidChangeReaderAppearance);
  useWatchEvent(ebooks.onDidChange);
  useWatchEvent(browsing.onDidChange);
  useWatchEvent(interaction.onDidChangeReaderMode);
  const primarySidebar = layoutService.getPart(desktopParts.primarySidebar);
  const expanded = !(primarySidebar?.visible ?? true);
  const expandedPaperTheme = (() => {
    if (!expanded) return undefined;
    if (location.pathname.startsWith(DESKTOP_EBOOKS_PATH) && ebooks.available) {
      const ebookId = matchPath(DESKTOP_EBOOK_ROUTE, location.pathname)?.params.ebookId;
      const hasBook = !!ebookId && ebooks.getState().items.some((item) => item.id === ebookId);
      const theme = preferences.readerAppearance.paperTheme;
      return hasBook && theme !== 'app' ? theme : undefined;
    }
    if (location.pathname.startsWith(DESKTOP_WEBPAGES_LIBRARY_PATH)) {
      const theme = preferences.readerAppearance.paperTheme;
      return browsing.state.selected &&
        interaction.readerMode.displayMode === 'reader' &&
        theme !== 'app'
        ? theme
        : undefined;
    }
    return undefined;
  })();

  return (
    <>
      <main
        className={appStyles.Root}
        data-desktop-library=""
        data-reader-theme={expandedPaperTheme}
      >
        <div className="hb-macos-titlebar bg-surface" aria-hidden />
        <div className={appStyles.Frame}>
          <div className={appStyles.Content}>
            <div className={appStyles.RouteContent}>
              <Routes>
                <Route
                  element={
                    <SidebarLayout
                      compactNavigationKey={compactSidebar ? location.key : undefined}
                      resizeHandleInset={24}
                      sidebar={<DesktopSidebar syncButton={syncButton} footer={sidebarFooter} />}
                      sidebarLabel={localize('library.sidebar')}
                      resizeLabel={localize('layout.resizeSidebar')}
                      sidebarId={desktopTestIds.primarySidebar}
                      sidebarTestId={desktopTestIds.primarySidebar}
                      defaultSidebarWidth={244}
                      minSidebarWidth={200}
                      maxSidebarWidth={360}
                      minContentWidth={600}
                      sidebarWidth={primarySidebar?.size ?? 244}
                      onSidebarWidthChange={(width) =>
                        layoutService.setSize(desktopParts.primarySidebar, width)
                      }
                      expanded={expanded}
                      onExpandedChange={(next) =>
                        layoutService.setVisible(desktopParts.primarySidebar, !next)
                      }
                    >
                      <Outlet />
                    </SidebarLayout>
                  }
                >
                  <Route element={<WebpagePage />} path={DESKTOP_WEBPAGE_ROUTE} />
                  <Route element={<AnnotationsPage />} path={DESKTOP_ANNOTATIONS_PATH} />
                  {ebooks.available && (
                    <Route element={<EbookShelfPage />} path={DESKTOP_EBOOK_ROUTE} />
                  )}
                </Route>
                <Route
                  element={
                    <SettingsLayout
                      compactSidebar={compactSidebar}
                      hasDesktopSettings={Boolean(desktopSettings)}
                    />
                  }
                  path={DESKTOP_SETTINGS_PATH}
                >
                  <Route
                    index
                    element={
                      <Navigate replace to={DESKTOP_SETTINGS_THEME_PATH} state={location.state} />
                    }
                  />
                  <Route path="language" element={<LanguagePage />} />
                  <Route path="translation" element={<TranslationPage />} />
                  {desktopSettings ? <Route path="desktop" element={desktopSettings} /> : null}
                  <Route
                    path="library"
                    element={
                      <LibraryPage
                        storageSettings={storageSettings}
                        cacheDescription={cacheDescription}
                      />
                    }
                  />
                  <Route
                    path="import"
                    element={
                      <ImportPage
                        inboxServerSettings={inboxServerSettings}
                        hasLegacyFolderImport={hasLegacyFolderImport}
                      />
                    }
                  />
                  <Route path="theme" element={<ThemePage />} />
                  <Route path="privacy" element={<PrivacyPage />} />
                  <Route path="account" element={<AccountPage />} />
                </Route>
                <Route
                  element={
                    <Navigate replace to={DESKTOP_SETTINGS_THEME_PATH} state={location.state} />
                  }
                  path="/settings"
                />
                <Route element={<Navigate replace to={DESKTOP_WEBPAGES_LIBRARY_PATH} />} path="*" />
              </Routes>
            </div>
          </div>
        </div>
      </main>
      <DesktopOverlayHost />
    </>
  );
}
