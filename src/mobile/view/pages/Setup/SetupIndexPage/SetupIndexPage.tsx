import { ActionSheet, Select } from '@hamsterbase-modules/ui-mobile';
import {
  Archive,
  BookOpen,
  Check,
  ChevronRight,
  Cloud,
  CloudDownload,
  Compass,
  HardDrive,
  Monitor,
  Moon,
  Plus,
  Sun,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { languageOptions } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { formatStorageProviderLabel } from '@hamsterbase/library';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import {
  MOBILE_SETUP_LEGACY_PATH,
  MOBILE_SETUP_NEW_PATH,
  MOBILE_SETUP_RESTORE_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileSetupService } from '@/mobile/services/setup/mobileSetupService';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';

/** 移动端资料库初始化入口页：无框开放式入口列表，与内容页保持统一，新建与连接已有资料库平级呈现。 */
export function SetupIndexPage() {
  const setupService = useService(IMobileSetupService);
  const libraryNavigation = useService(ILibraryNavigationService);
  const preferences = useService(IPreferencesService);
  useWatchEvent(setupService.onDidChange);
  useWatchEvent(preferences.onDidChangeTheme);

  const [busyId, setBusyId] = useState<string>();
  const [localError, setLocalError] = useState<string>();
  const [themeSheetOpen, setThemeSheetOpen] = useState(false);
  const { libraries, loading, error: serviceError, hasLegacyData } = setupService.state;
  const error = localError ?? serviceError;
  const busy = Boolean(busyId);

  const openLibrary = async (libraryId: string) => {
    if (busy) return;
    setBusyId(libraryId);
    setLocalError(undefined);
    try {
      await libraryNavigation.open(libraryId);
    } catch (cause) {
      setLocalError(errorMessage(cause));
      setBusyId(undefined);
    }
  };

  const enterExperience = async () => {
    if (busy) return;
    setBusyId('experience');
    setLocalError(undefined);
    try {
      await setupService.enterExperience?.();
    } catch (cause) {
      setLocalError(errorMessage(cause));
      setBusyId(undefined);
    }
  };

  const hasLibraries = libraries.length > 0;
  const otherWays = (
    <>
      {setupService.enterExperience && (
        <button
          type="button"
          className="m-nav-row is-top"
          disabled={busy}
          data-testid="mobile-setup-experience"
          onClick={() => void enterExperience()}
        >
          <span className="m-nav-row-icon" aria-hidden>
            <Compass size={18} strokeWidth={1.65} />
          </span>
          <div className="m-nav-row-body">
            <div className="m-nav-row-title">
              {localize(busyId === 'experience' ? 'experience.entering' : 'mobile.setupDemoTitle')}
            </div>
            <div className="m-nav-row-subtitle is-wrap">
              {localize('mobile.setupDemoDescription')}
            </div>
          </div>
          <span className="m-nav-row-trailing" aria-hidden>
            <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
          </span>
        </button>
      )}
      {hasLegacyData && (
        <Link
          inert={busy}
          aria-disabled={busy || undefined}
          to={MOBILE_SETUP_LEGACY_PATH}
          className="m-nav-row is-top"
          data-testid="mobile-setup-legacy-export"
        >
          <span className="m-nav-row-icon" aria-hidden>
            <Archive size={18} strokeWidth={1.65} />
          </span>
          <div className="m-nav-row-body">
            <div className="m-nav-row-title">{localize('mobile.legacyDataTitle')}</div>
            <div className="m-nav-row-subtitle is-wrap">
              {localize('mobile.legacyDataDescription')}
            </div>
          </div>
          <span className="m-nav-row-trailing" aria-hidden>
            <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
          </span>
        </Link>
      )}
    </>
  );

  return (
    <main className="m-page is-no-topbar" data-testid="mobile-setup-page">
      <div className="m-setup-toolbar">
        <span className="m-setup-brand">HamsterBase</span>
        <div className="m-setup-toolbar-actions">
          <Select
            aria-label={localize('common.language')}
            className="m-setup-language"
            value={preferences.locale}
            options={languageOptions}
            disabled={busy}
            data-testid="mobile-setup-language"
            onChange={(next) => {
              if (next !== preferences.locale) preferences.setLocale(next);
            }}
          />
          <button
            type="button"
            className="m-icon-button"
            aria-label={localize('mobile.switchTheme')}
            disabled={busy}
            data-testid="mobile-setup-theme"
            onClick={() => setThemeSheetOpen(true)}
          >
            {preferences.theme === 'dark' ? (
              <Sun aria-hidden size={16} strokeWidth={1.65} />
            ) : preferences.theme === 'eink' ? (
              <BookOpen aria-hidden size={16} strokeWidth={1.65} />
            ) : (
              <Moon aria-hidden size={16} strokeWidth={1.65} />
            )}
          </button>
        </div>
      </div>

      <div className="m-setup-header">
        <h1 className="m-setup-title">
          {localize(hasLibraries ? 'libraryManagement.title' : 'libraryManagement.emptyTitle')}
        </h1>
      </div>

      {loading ? (
        <MobileSkeleton rows={3} />
      ) : (
        <>
          {hasLibraries && (
            <section className="m-section m-nav-section">
              <h2 className="m-section-title">{localize('library.title')}</h2>
              <ul className="m-nav-list" data-testid="mobile-library-list">
                {libraries.map(({ libraryId, name, storage }) => (
                  <li key={libraryId}>
                    <button
                      type="button"
                      className="m-nav-row"
                      disabled={busy}
                      data-testid="mobile-library-item"
                      onClick={() => void openLibrary(libraryId)}
                    >
                      <span className="m-nav-row-icon" aria-hidden>
                        {storage.kind === 'folder' ? (
                          <HardDrive size={18} strokeWidth={1.65} />
                        ) : (
                          <Cloud size={18} strokeWidth={1.65} />
                        )}
                      </span>
                      <div className="m-nav-row-body">
                        <div className="m-nav-row-title">{name || storage.displayName}</div>
                        <div className="m-nav-row-subtitle">
                          {storage.kind === 'folder' ? (
                            storage.displayName
                          ) : (
                            <>
                              {formatStorageProviderLabel(storage.kind)} · {storage.displayName}
                            </>
                          )}
                        </div>
                      </div>
                      <span className="m-nav-row-trailing" aria-hidden>
                        <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="m-section m-nav-section">
            {hasLibraries && (
              <h2 className="m-section-title">{localize('libraryManagement.otherWays')}</h2>
            )}
            <div className="m-nav-list">
              <Link
                inert={busy}
                aria-disabled={busy || undefined}
                to={MOBILE_SETUP_NEW_PATH}
                className="m-nav-row is-top"
                data-testid="mobile-setup-add"
              >
                <span className="m-nav-row-icon" aria-hidden>
                  <Plus size={18} strokeWidth={1.7} />
                </span>
                <div className="m-nav-row-body">
                  <div className="m-nav-row-title">{localize('libraryManagement.add')}</div>
                  <div className="m-nav-row-subtitle is-wrap">
                    {localize(
                      setupService.createLocal
                        ? 'mobile.privateCreateHint'
                        : 'mobile.setupAddDescription',
                    )}
                  </div>
                </div>
                <span className="m-nav-row-trailing" aria-hidden>
                  <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
                </span>
              </Link>
              <Link
                inert={busy}
                aria-disabled={busy || undefined}
                to={MOBILE_SETUP_RESTORE_PATH}
                className="m-nav-row is-top"
                data-testid="mobile-setup-restore"
              >
                <span className="m-nav-row-icon" aria-hidden>
                  <CloudDownload size={18} strokeWidth={1.65} />
                </span>
                <div className="m-nav-row-body">
                  <div className="m-nav-row-title">{localize('mobile.setupConnectTitle')}</div>
                  <div className="m-nav-row-subtitle is-wrap">
                    {localize('mobile.setupConnectDescription')}
                  </div>
                </div>
                <span className="m-nav-row-trailing" aria-hidden>
                  <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
                </span>
              </Link>
              {hasLibraries && otherWays}
            </div>
          </section>

          {!hasLibraries && (setupService.enterExperience || hasLegacyData) && (
            <section className="m-section m-nav-section">
              <h2 className="m-section-title">{localize('libraryManagement.otherWays')}</h2>
              <div className="m-nav-list">{otherWays}</div>
            </section>
          )}
        </>
      )}

      {error ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {error}
          </div>
        </div>
      ) : null}

      <ActionSheet
        open={themeSheetOpen}
        aria-label={localize('common.theme')}
        onClose={() => setThemeSheetOpen(false)}
        items={[
          {
            id: 'system',
            label: localize('common.themeSystem'),
            icon:
              preferences.themePreference === 'system' ? (
                <Check size={17} strokeWidth={1.8} />
              ) : (
                <Monitor size={17} strokeWidth={1.65} />
              ),
            onSelect: () => {
              preferences.setTheme('system');
              setThemeSheetOpen(false);
            },
          },
          {
            id: 'light',
            label: localize('common.light'),
            icon:
              preferences.themePreference === 'light' ? (
                <Check size={17} strokeWidth={1.8} />
              ) : (
                <Sun size={17} strokeWidth={1.65} />
              ),
            onSelect: () => {
              preferences.setTheme('light');
              setThemeSheetOpen(false);
            },
          },
          {
            id: 'dark',
            label: localize('common.dark'),
            icon:
              preferences.themePreference === 'dark' ? (
                <Check size={17} strokeWidth={1.8} />
              ) : (
                <Moon size={17} strokeWidth={1.65} />
              ),
            onSelect: () => {
              preferences.setTheme('dark');
              setThemeSheetOpen(false);
            },
          },
          {
            id: 'eink',
            label: localize('common.themeEink'),
            icon:
              preferences.themePreference === 'eink' ? (
                <Check size={17} strokeWidth={1.8} />
              ) : (
                <BookOpen size={17} strokeWidth={1.65} />
              ),
            onSelect: () => {
              preferences.setTheme('eink');
              setThemeSheetOpen(false);
            },
          },
        ]}
      />
    </main>
  );
}
