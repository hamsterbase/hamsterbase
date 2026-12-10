import type { ReactNode } from 'react';
import '@/library/view/shared/styles/ruleFeedback.css';
import { localize } from '@/base/locales/nls';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { SidebarLayout } from '@/library/view/shared/components/SidebarLayout/SidebarLayout';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { ILayoutService } from '@/library/workbench/layout/layoutService';
import { useService } from '@/base/react/useService';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { DesktopSidebar } from '@/library/view/modules/DesktopSidebar/DesktopSidebar';
import { AnnotationsPage } from '@/library/view/pages/Annotations/AnnotationsPage/AnnotationsPage';
import { WebpagePage } from '@/library/view/pages/Webpages/Library/WebpagePage/WebpagePage';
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
  DESKTOP_WEBPAGES_LIBRARY_PATH,
  DESKTOP_WEBPAGE_ROUTE,
  DESKTOP_SETTINGS_PATH,
  DESKTOP_SETTINGS_THEME_PATH,
} from '@/library/services/desktop-routes/desktopRoutes';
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
  const layoutService = useService(ILayoutService);
  useWatchEvent(
    layoutService.onDidChangePart,
    (change) => change.id === desktopParts.primarySidebar,
  );
  const primarySidebar = layoutService.getPart(desktopParts.primarySidebar);

  return (
    <>
      <main className={appStyles.Root}>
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
                      expanded={!(primarySidebar?.visible ?? true)}
                      onExpandedChange={(expanded) =>
                        layoutService.setVisible(desktopParts.primarySidebar, !expanded)
                      }
                    >
                      <Outlet />
                    </SidebarLayout>
                  }
                >
                  <Route element={<WebpagePage />} path={DESKTOP_WEBPAGE_ROUTE} />
                  <Route element={<AnnotationsPage />} path={DESKTOP_ANNOTATIONS_PATH} />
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
