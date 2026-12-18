import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { SettingsGroup, type SettingsItem } from '@hamsterbase-modules/ui-mobile';
import { Link } from 'react-router';
import { isBrowserThemePreference } from '@/base/browser/browserPreferences';
import { languageOptions } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { IAccountService } from '@hamsterbase/account';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { IMobileLaunch } from '@/mobile/services/launch/mobileLaunch';
import {
  MOBILE_SETTINGS_ABOUT_PATH,
  MOBILE_SETTINGS_ACCOUNT_PATH,
  MOBILE_SETTINGS_LIBRARY_PATH,
  MOBILE_SETTINGS_READING_PATH,
  MOBILE_TRANSLATION_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';

/** 移动端设置首页：只放常用设置和二级页入口，低频项与危险操作收进各自的二级页。 */
export function SettingsPage() {
  const imports = useService(IWebImportHost);
  useWatchEvent(imports.onDidChange);
  const host = useService(IMobileHostService);
  const launch = useService(IMobileLaunch);
  const preferences = useService(IPreferencesService);
  const navigation = useService(ILibraryNavigationService);
  const accounts = useService(IAccountService);

  useWatchEvent(preferences.onDidChangeTheme);
  useWatchEvent(accounts.onDidChange);

  const { account } = accounts;
  const accountSummary = account
    ? account.allProductsUnlocked
      ? localize('account.unlocked')
      : account.account
    : localize('account.signedOut');

  const featureItems: SettingsItem[] = [];
  if (host.storage || host.connectionExport)
    featureItems.push({
      id: 'library',
      type: 'link',
      title: localize('library.title'),
      href: MOBILE_SETTINGS_LIBRARY_PATH,
      'data-testid': 'mobile-settings-library',
    });
  if (host.volumeKey)
    featureItems.push({
      id: 'reading',
      type: 'link',
      title: localize('settings.reading'),
      href: MOBILE_SETTINGS_READING_PATH,
      'data-testid': 'mobile-settings-reading',
    });
  if (!imports.native?.hideTranslationEntries)
    featureItems.push({
      id: 'translation',
      type: 'link',
      title: localize('translation.title'),
      href: MOBILE_TRANSLATION_PATH,
      'data-testid': 'mobile-settings-translation',
    });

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
          items={[
            {
              id: 'theme',
              type: 'select',
              title: localize('common.theme'),
              value: preferences.themePreference,
              options: [
                { value: 'system', label: localize('common.themeSystem') },
                { value: 'light', label: localize('common.light') },
                { value: 'dark', label: localize('common.dark') },
                { value: 'eink', label: localize('common.themeEink') },
              ],
              'data-testid': 'mobile-settings-theme',
              onChange: (value) => {
                if (isBrowserThemePreference(value)) preferences.setTheme(value);
              },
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
            ...(imports.native?.readClipboard
              ? [
                  {
                    id: 'clipboard',
                    type: 'switch',
                    title: localize('import.clipboardSetting'),
                    checked: imports.enabled,
                    'data-testid': 'clipboard-enabled',
                    onChange: (checked) => imports.setEnabled(checked),
                  } satisfies SettingsItem,
                ]
              : []),
          ]}
        />
      </section>

      {featureItems.length > 0 && (
        <section className="m-section">
          <SettingsGroup
            renderLink={({ href, ...props }) => <Link {...props} to={href} />}
            items={featureItems}
          />
        </section>
      )}

      <section className="m-section">
        <SettingsGroup
          renderLink={({ href, ...props }) => <Link {...props} to={href} />}
          items={[
            {
              id: 'about',
              type: 'link',
              title: localize('settings.about'),
              href: MOBILE_SETTINGS_ABOUT_PATH,
              'data-testid': 'mobile-settings-about',
            },
          ]}
        />
      </section>

      <section className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'switch-library',
              type: 'button',
              title: localize(launch.mode === 'experience' ? 'experience.exit' : 'library.switch'),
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
