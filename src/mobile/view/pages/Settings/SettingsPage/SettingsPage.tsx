import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { ArrowUpRight, ChevronRight, LogOut } from 'lucide-react';
import { Link } from 'react-router';
import { getCurrentLocale, languageOptions } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IAnalyticsService, privacyPolicyUrl } from '@/platform/analytics/common/analytics';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { IAccountService } from '@/services/account/common/accountService';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { IMobileLaunch } from '@/mobile/services/launch/mobileLaunch';
import {
  MOBILE_SETTINGS_ACCOUNT_PATH,
  MOBILE_TRANSLATION_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { MobileSelectDialog } from '@/mobile/view/shared/components/MobileSelectDialog/MobileSelectDialog';
import { MobileSwitch } from '@/mobile/view/shared/components/MobileSwitch/MobileSwitch';

import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { LibraryStorageSettings } from './LibraryStorageSettings/LibraryStorageSettings';

import './clipboardSettings.css';

/** 移动端设置页：Linear 风格的无边框浅灰圆角分组、双三角弹窗选择与右置退出操作。 */
export function SettingsPage() {
  const imports = useService(IWebImportHost);
  useWatchEvent(imports.onDidChange);
  const host = useService(IMobileHostService);
  const launch = useService(IMobileLaunch);
  const preferences = useService(IPreferencesService);
  const navigation = useService(ILibraryNavigationService);
  const accounts = useService(IAccountService);
  const analytics = useService(IAnalyticsService);

  useWatchEvent(preferences.onDidChangeTheme);
  useWatchEvent(accounts.onDidChange);
  useWatchEvent(analytics.onDidChange);

  const { account } = accounts;
  const accountSummary = account
    ? account.allProductsUnlocked
      ? localize('account.unlocked')
      : account.account
    : localize('account.signedOut');

  return (
    <main className="m-page m-settings-page" data-testid="mobile-settings-page">
      <div className="m-page-header">
        <h1 className="m-page-title">{localize('settings.title')}</h1>
      </div>

      {imports.native?.platform !== 'ios' && (
        <section className="m-section">
          <div className="m-settings-group">
            <Link
              to={MOBILE_SETTINGS_ACCOUNT_PATH}
              className="m-settings-row"
              data-testid="mobile-settings-account"
            >
              <span className="m-settings-label">{localize('account.title')}</span>
              <span className="m-sheet-value">
                <span>{accountSummary}</span>
                <ChevronRight
                  aria-hidden
                  size={16}
                  strokeWidth={1.75}
                  className="m-sheet-chevrons"
                />
              </span>
            </Link>
          </div>
        </section>
      )}

      <section className="m-section">
        <div className="m-settings-group">
          <MobileSelectDialog
            variant="sheet-row"
            label={localize('common.theme')}
            value={preferences.theme}
            options={[
              { value: 'light', label: localize('common.light') },
              { value: 'dark', label: localize('common.dark') },
            ]}
            testId="mobile-settings-theme"
            onChange={(next) => preferences.setTheme(next)}
          />
          <MobileSelectDialog
            variant="sheet-row"
            label={localize('common.language')}
            value={preferences.locale}
            options={languageOptions}
            testId="mobile-settings-language"
            onChange={(next) => {
              if (next !== preferences.locale) preferences.setLocale(next);
            }}
          />
          {!imports.native?.hideTranslationEntries && (
            <Link
              className="m-settings-row"
              to={MOBILE_TRANSLATION_PATH}
              data-testid="mobile-settings-translation"
            >
              <span className="m-settings-label">{localize('translation.title')}</span>
              <ChevronRight
                aria-hidden
                size={16}
                strokeWidth={1.75}
                className="m-settings-trailing-icon"
              />
            </Link>
          )}
        </div>
      </section>

      {imports.native && (
        <section className="m-section" data-testid="clipboard-settings">
          <h2 className="m-section-title">{localize('import.section')}</h2>
          <div className="m-settings-group">
            <div className="m-settings-row m-import-setting-row">
              <div className="m-settings-label">
                {localize('import.clipboardSetting')}
                <div className="m-import-setting-hint">{localize('import.clipboardHint')}</div>
              </div>
              <MobileSwitch
                checked={imports.enabled}
                label={localize('import.clipboardSetting')}
                testId="clipboard-enabled"
                onChange={(v) => imports.setEnabled(v)}
              />
            </div>
          </div>
          {imports.enabled && imports.native.platform === 'ios' && (
            <p className="m-import-setting-footnote">{localize('import.iosPasteHint')}</p>
          )}
        </section>
      )}
      <section className="m-section">
        <div className="m-settings-group">
          <div className="m-settings-row">
            <span className="m-settings-label">{localize('settings.analytics')}</span>
            <MobileSwitch
              checked={analytics.enabled}
              label={localize('settings.analytics')}
              testId="mobile-settings-analytics"
              onChange={(checked) => analytics.setEnabled(checked)}
            />
          </div>
          <a
            onClick={
              host.onActiveChange
                ? (event) => {
                    event.preventDefault();
                    host.openExternal(event.currentTarget.href);
                  }
                : undefined
            }
            href={privacyPolicyUrl(getCurrentLocale())}
            target="_blank"
            rel="noopener noreferrer"
            className="m-settings-row"
            data-testid="mobile-settings-privacy-policy"
          >
            <span className="m-settings-label">{localize('settings.privacyPolicy')}</span>
            <ArrowUpRight
              aria-hidden
              size={17}
              strokeWidth={1.75}
              className="m-settings-trailing-icon"
            />
          </a>
        </div>
      </section>

      <LibraryStorageSettings />

      <section className="m-section">
        <div className="m-settings-group">
          <button
            type="button"
            className="m-settings-row is-danger"
            data-testid="mobile-switch-library"
            onClick={() => void navigation.openPicker()}
          >
            <span className="m-settings-label">
              {localize(launch.mode === 'experience' ? 'experience.exit' : 'library.switch')}
            </span>
            <LogOut aria-hidden size={17} strokeWidth={1.75} className="m-settings-trailing-icon" />
          </button>
        </div>
      </section>
    </main>
  );
}
