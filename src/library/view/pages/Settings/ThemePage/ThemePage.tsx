import { isBrowserThemePreference } from '@/base/browser/browserPreferences';
import { localize } from '@/base/locales/nls';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { SettingsGroup } from '@hamsterbase-modules/ui';

export function ThemePage() {
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeTheme);
  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('common.theme')}</h1>
      </header>
      <SettingsGroup
        items={[
          {
            id: 'theme',
            type: 'select',
            title: localize('common.theme'),
            description: localize('settings.themeDescription'),
            value: preferences.themePreference,
            options: [
              { value: 'system', label: localize('common.themeSystem') },
              { value: 'light', label: localize('common.light') },
              { value: 'dark', label: localize('common.dark') },
              { value: 'eink', label: localize('common.themeEink') },
            ],
            onChange: (value) => {
              if (isBrowserThemePreference(value)) preferences.setTheme(value);
            },
          },
        ]}
      />
    </>
  );
}
