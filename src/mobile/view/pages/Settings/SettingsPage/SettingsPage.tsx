import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { SettingsGroup } from '@hamsterbase/ui/mobile';
import { ArrowUpRight, LogOut } from 'lucide-react';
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

import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { LibraryStorageSettings } from './LibraryStorageSettings/LibraryStorageSettings';

import './clipboardSettings.css';

/** 移动端设置页：浅灰圆角分组、弹窗单选与右置退出操作。 */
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
          <SettingsGroup
            renderLink={({ href, ...props }) => <Link {...props} to={href} />}
            items={[
              {
                id: 'account',
                type: 'link',
                title: localize('account.title'),
                value: accountSummary,
                href: MOBILE_SETTINGS_ACCOUNT_PATH,
                'data-testid': 'mobile-settings-account',
              },
            ]}
          />
        </section>
      )}

      <section className="m-section">
        <SettingsGroup
          renderLink={({ href, ...props }) => <Link {...props} to={href} />}
          items={[
            {
              id: 'theme',
              type: 'select',
              title: localize('common.theme'),
              value: preferences.theme,
              options: [
                { value: 'light', label: localize('common.light') },
                { value: 'dark', label: localize('common.dark') },
              ],
              'data-testid': 'mobile-settings-theme',
              onChange: (value) => preferences.setTheme(value === 'dark' ? 'dark' : 'light'),
            },
            {
              id: 'language',
              type: 'select',
              title: localize('common.language'),
              value: preferences.locale,
              options: languageOptions,
              'data-testid': 'mobile-settings-language',
              onChange: (value) => {
                const option = languageOptions.find((candidate) => candidate.value === value);
                if (option) preferences.setLocale(option.value);
              },
            },
            ...(imports.native?.hideTranslationEntries
              ? []
              : [
                  {
                    id: 'translation',
                    type: 'link' as const,
                    title: localize('translation.title'),
                    href: MOBILE_TRANSLATION_PATH,
                    'data-testid': 'mobile-settings-translation',
                  },
                ]),
          ]}
        />
      </section>

      {imports.native && (
        <section className="m-section" data-testid="clipboard-settings">
          <SettingsGroup
            title={localize('import.section')}
            items={[
              {
                id: 'clipboard',
                type: 'switch',
                title: localize('import.clipboardSetting'),
                description: localize('import.clipboardHint'),
                checked: imports.enabled,
                'data-testid': 'clipboard-enabled',
                onChange: (checked) => imports.setEnabled(checked),
              },
            ]}
          />
          {imports.enabled && imports.native.platform === 'ios' && (
            <p className="m-import-setting-footnote">{localize('import.iosPasteHint')}</p>
          )}
        </section>
      )}
      <section className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'analytics',
              type: 'switch',
              title: localize('settings.analytics'),
              checked: analytics.enabled,
              'data-testid': 'mobile-settings-analytics',
              onChange: (checked) => analytics.setEnabled(checked),
            },
            {
              id: 'privacy-policy',
              type: 'link',
              title: localize('settings.privacyPolicy'),
              icon: <ArrowUpRight size={17} strokeWidth={1.75} />,
              href: privacyPolicyUrl(getCurrentLocale()),
              target: '_blank',
              rel: 'noopener noreferrer',
              'data-testid': 'mobile-settings-privacy-policy',
              onClick: host.onActiveChange
                ? (event) => {
                    event.preventDefault();
                    host.openExternal(event.currentTarget.href);
                  }
                : undefined,
            },
          ]}
        />
      </section>

      <LibraryStorageSettings />

      <section className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'switch-library',
              type: 'button',
              title: localize(launch.mode === 'experience' ? 'experience.exit' : 'library.switch'),
              icon: <LogOut size={17} strokeWidth={1.75} />,
              danger: true,
              'data-testid': 'mobile-switch-library',
              onClick: () => void navigation.openPicker(),
            },
          ]}
        />
      </section>
    </main>
  );
}
