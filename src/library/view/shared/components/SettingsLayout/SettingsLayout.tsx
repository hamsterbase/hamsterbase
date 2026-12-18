import { SidebarLayout } from '@/library/view/shared/components/SidebarLayout/SidebarLayout';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import {
  AppWindow,
  ChevronLeft,
  CircleUserRound,
  Database,
  Download,
  Languages,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Link, Outlet, useLinkClickHandler, useLocation } from 'react-router';
import { SidebarGroup } from '@hamsterbase-modules/ui';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import {
  DESKTOP_SETTINGS_DESKTOP_PATH,
  DESKTOP_SETTINGS_IMPORT_PATH,
  DESKTOP_SETTINGS_LIBRARY_PATH,
  DESKTOP_SETTINGS_ACCOUNT_PATH,
  DESKTOP_SETTINGS_THEME_PATH,
  DESKTOP_SETTINGS_TRANSLATION_PATH,
  DESKTOP_SETTINGS_LANGUAGE_PATH,
  DESKTOP_SETTINGS_PRIVACY_PATH,
  DESKTOP_WEBPAGES_LIBRARY_PATH,
} from '@/library/services/desktop-routes/desktopRoutes';

export function SettingsLayout({
  compactSidebar,
  hasDesktopSettings,
}: {
  compactSidebar?: boolean;
  hasDesktopSettings?: boolean;
}) {
  const location = useLocation();
  const imports = useService(IWebImportHost);
  const onAccountClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_ACCOUNT_PATH, {
    state: location.state,
  });
  const onThemeClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_THEME_PATH, {
    state: location.state,
  });
  const onLanguageClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_LANGUAGE_PATH, {
    state: location.state,
  });
  const onLibraryClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_LIBRARY_PATH, {
    state: location.state,
  });
  const onImportClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_IMPORT_PATH, {
    state: location.state,
  });
  const onPrivacyClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_PRIVACY_PATH, {
    state: location.state,
  });
  const onTranslationClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_TRANSLATION_PATH, {
    state: location.state,
  });
  const onDesktopClick = useLinkClickHandler<HTMLElement>(DESKTOP_SETTINGS_DESKTOP_PATH, {
    state: location.state,
  });
  const returnTo =
    typeof location.state?.returnTo === 'string' &&
    location.state.returnTo.startsWith(DESKTOP_WEBPAGES_LIBRARY_PATH)
      ? location.state.returnTo
      : DESKTOP_WEBPAGES_LIBRARY_PATH;
  return (
    <main className={settingsStyles.Root} data-testid={desktopTestIds.settings}>
      <SidebarLayout
        compactNavigationKey={compactSidebar ? location.key : undefined}
        resizeHandleInset={24}
        className={settingsStyles.Body}
        contentClassName={settingsStyles.Content}
        sidebarLabel={localize('settings.title')}
        resizeLabel={localize('layout.resizeSidebar')}
        sidebarTestId={desktopTestIds.settingsSidebar}
        defaultSidebarWidth={244}
        minSidebarWidth={200}
        maxSidebarWidth={360}
        minContentWidth={400}
        sidebar={
          <div className={settingsStyles.SidebarInner}>
            <div className={settingsStyles.NavigationHeader}>
              <Link
                to={returnTo}
                className={settingsStyles.Back}
                data-testid={desktopTestIds.settingsBack}
              >
                <ChevronLeft aria-hidden size={14} strokeWidth={1.5} />
                {localize('settings.backToApp')}
              </Link>
            </div>
            <nav className={settingsStyles.Navigation} aria-label={localize('settings.title')}>
              <SidebarGroup
                className={settingsStyles.NavigationGroup}
                title={localize('settings.general')}
                items={[
                  {
                    id: 'theme',
                    href: DESKTOP_SETTINGS_THEME_PATH,
                    icon: <Sun size={16} strokeWidth={1.5} />,
                    label: localize('common.theme'),
                    active: location.pathname === DESKTOP_SETTINGS_THEME_PATH,
                    onClick: onThemeClick,
                  },
                  {
                    id: 'language',
                    href: DESKTOP_SETTINGS_LANGUAGE_PATH,
                    icon: <Languages size={16} strokeWidth={1.5} />,
                    label: localize('common.language'),
                    active: location.pathname === DESKTOP_SETTINGS_LANGUAGE_PATH,
                    onClick: onLanguageClick,
                  },
                  {
                    id: 'privacy',
                    href: DESKTOP_SETTINGS_PRIVACY_PATH,
                    icon: <ShieldCheck size={16} strokeWidth={1.5} />,
                    label: localize('settings.privacy'),
                    active: location.pathname === DESKTOP_SETTINGS_PRIVACY_PATH,
                    onClick: onPrivacyClick,
                  },
                  ...(imports.native?.hideTranslationEntries
                    ? []
                    : [
                        {
                          id: 'translation',
                          href: DESKTOP_SETTINGS_TRANSLATION_PATH,
                          icon: <Languages size={16} strokeWidth={1.5} />,
                          label: localize('translation.title'),
                          active: location.pathname === DESKTOP_SETTINGS_TRANSLATION_PATH,
                          onClick: onTranslationClick,
                        },
                      ]),
                  ...(hasDesktopSettings
                    ? [
                        {
                          id: 'desktop',
                          href: DESKTOP_SETTINGS_DESKTOP_PATH,
                          icon: <AppWindow size={16} strokeWidth={1.5} />,
                          label: localize('settings.desktop'),
                          active: location.pathname === DESKTOP_SETTINGS_DESKTOP_PATH,
                          onClick: onDesktopClick,
                        },
                      ]
                    : []),
                ]}
              />
              <SidebarGroup
                className={settingsStyles.NavigationGroup}
                title={localize('settings.library')}
                items={[
                  {
                    id: 'library',
                    href: DESKTOP_SETTINGS_LIBRARY_PATH,
                    icon: <Database size={16} strokeWidth={1.5} />,
                    label: localize('settings.libraryOverview'),
                    active: location.pathname === DESKTOP_SETTINGS_LIBRARY_PATH,
                    onClick: onLibraryClick,
                  },
                  ...(!imports.native
                    ? [
                        {
                          id: 'import',
                          href: DESKTOP_SETTINGS_IMPORT_PATH,
                          icon: <Download size={16} strokeWidth={1.5} />,
                          label: localize('import.section'),
                          active: location.pathname === DESKTOP_SETTINGS_IMPORT_PATH,
                          onClick: onImportClick,
                        },
                      ]
                    : []),
                ]}
              />
              {imports.native?.platform !== 'ios' && (
                <SidebarGroup
                  className={settingsStyles.NavigationGroup}
                  title={localize('account.sectionAccount')}
                  items={[
                    {
                      id: 'account',
                      href: DESKTOP_SETTINGS_ACCOUNT_PATH,
                      icon: <CircleUserRound size={16} strokeWidth={1.5} />,
                      label: localize('account.title'),
                      active: location.pathname === DESKTOP_SETTINGS_ACCOUNT_PATH,
                      onClick: onAccountClick,
                    },
                  ]}
                />
              )}
            </nav>
          </div>
        }
      >
        <div className={settingsStyles.ContentInner}>
          <Outlet />
        </div>
      </SidebarLayout>
    </main>
  );
}
