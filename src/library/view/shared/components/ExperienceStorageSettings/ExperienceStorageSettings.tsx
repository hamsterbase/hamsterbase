import { SettingsGroup } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';

export function ExperienceStorageSettings() {
  return (
    <SettingsGroup
      title={localize('settings.libraryStorage')}
      items={[
        {
          id: 'storage-type',
          type: 'label',
          title: localize('settings.libraryStorageType'),
          variant: 'strong',
          value: localize('experience.storage'),
          description: localize('settings.libraryExperienceNotice'),
        },
      ]}
    />
  );
}
