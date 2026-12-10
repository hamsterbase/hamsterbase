import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { DesktopPreferencesState } from '@/core/desktopPreferences';

export interface DesktopPreferencesService {
  readonly state: DesktopPreferencesState;
  readonly onDidChange: Event<void>;
  setOpenAtLogin(enabled: boolean): Promise<DesktopPreferencesState>;
  setMinimizeToTray(enabled: boolean): Promise<DesktopPreferencesState>;
}

export const IDesktopPreferencesService = createDecorator<DesktopPreferencesService>(
  'hamsterbase.desktopPreferences',
);
