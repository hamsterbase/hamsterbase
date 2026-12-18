import { SettingsGroup } from '@hamsterbase-modules/ui-mobile';
import { Navigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';

/** 移动端阅读二级页：Android 音量键翻页开关。 */
export function ReadingSettingsPage() {
  const host = useService(IMobileHostService);
  const preferences = useService(IPreferencesService);
  useWatchEvent(preferences.onDidChangeVolumeKeyPaging);
  if (!host.volumeKey) return <Navigate replace to={MOBILE_SETTINGS_PATH} />;

  return (
    <main className="m-page" data-testid="mobile-reading-settings-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} title={localize('settings.reading')} />

      <section className="m-section" data-testid="reading-settings">
        <SettingsGroup
          items={[
            {
              id: 'volume-key-paging',
              type: 'switch',
              title: localize('reader.volumeKeyPaging'),
              description: localize('reader.volumeKeyPagingHint'),
              checked: preferences.volumeKeyPaging,
              'data-testid': 'volume-key-paging-enabled',
              onChange: (checked) => preferences.setVolumeKeyPaging(checked),
            },
          ]}
        />
      </section>
    </main>
  );
}
