import { SettingsGroup, type SettingsItem } from '@hamsterbase-modules/ui';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { useDesktopToast } from '@/library/view/overlays/DesktopToast/useDesktopToast';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { IDesktopPreferencesService } from '@/apps/electron-renderer/services/desktop-preferences/desktopPreferencesService';

export function DesktopAppSettings({ isMacos }: { readonly isMacos: boolean }) {
  const preferences = useService(IDesktopPreferencesService);
  const toast = useDesktopToast();
  useWatchEvent(preferences.onDidChange);
  const [pendingKey, setPendingKey] = useState<'openAtLogin' | 'minimizeToTray'>();

  const state = preferences.state;

  const update = async (
    key: 'openAtLogin' | 'minimizeToTray',
    operation: () => Promise<unknown>,
  ) => {
    if (pendingKey) return;
    setPendingKey(key);
    try {
      await operation();
    } catch (cause) {
      toast({ message: errorMessage(cause), variant: 'error' });
    } finally {
      setPendingKey(undefined);
    }
  };

  const items: SettingsItem[] = [
    ...(state.openAtLoginSupported
      ? [
          {
            id: 'desktop-open-at-login',
            type: 'switch' as const,
            title: localize('desktop.openAtLogin'),
            description: localize('desktop.openAtLoginDescription'),
            checked: state.openAtLogin,
            disabled: pendingKey === 'openAtLogin',
            onChange: (enabled: boolean) =>
              void update('openAtLogin', () => preferences.setOpenAtLogin(enabled)),
          },
        ]
      : []),
    {
      id: 'desktop-minimize-to-tray',
      type: 'switch',
      title: localize(isMacos ? 'desktop.keepInMenuBar' : 'desktop.minimizeToTray'),
      description: localize(
        isMacos ? 'desktop.keepInMenuBarDescription' : 'desktop.minimizeToTrayDescription',
      ),
      checked: state.minimizeToTray,
      disabled: pendingKey === 'minimizeToTray',
      onChange: (enabled) =>
        void update('minimizeToTray', () => preferences.setMinimizeToTray(enabled)),
    },
  ];

  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('settings.desktop')}</h1>
      </header>
      <SettingsGroup items={items} />
    </>
  );
}
