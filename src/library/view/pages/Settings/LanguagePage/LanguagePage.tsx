import { localize } from '@/base/locales/nls';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { useService } from '@/base/react/useService';
import { languageOptions } from '@/base/locales/common/locale';
import { SettingsGroup } from '@hamsterbase-modules/ui';

export function LanguagePage() {
  const preferences = useService(IPreferencesService);
  const current = preferences.locale;
  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('common.language')}</h1>
      </header>
      <SettingsGroup
        items={[
          {
            id: 'language',
            type: 'select',
            title: localize('common.language'),
            description: localize('settings.languageDescription'),
            value: current,
            options: languageOptions,
            onChange: (value) => {
              const option = languageOptions.find((candidate) => candidate.value === value);
              if (option && option.value !== current) preferences.setLocale(option.value);
            },
          },
        ]}
      />
    </>
  );
}
