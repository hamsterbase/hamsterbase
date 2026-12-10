import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { BrowserTheme, BrowserThemePreference } from '@/base/browser/browserPreferences';
import type { AppLocale } from '@/base/locales/common/locale';
import type { ReaderAppearance } from '@/base/webpage-reader/readerAppearance';

export type Theme = BrowserTheme;
export type ThemePreference = BrowserThemePreference;
export interface PreferencesService {
  readonly theme: Theme;
  readonly themePreference: ThemePreference;
  readonly locale: AppLocale;
  readonly onDidChangeTheme: Event<void>;
  readonly readerAppearance: ReaderAppearance;
  readonly onDidChangeReaderAppearance: Event<void>;
  updateReaderAppearance(change: Partial<ReaderAppearance>): void;
  readonly volumeKeyPaging: boolean;
  readonly onDidChangeVolumeKeyPaging: Event<void>;
  setVolumeKeyPaging(enabled: boolean): void;
  setTheme(theme: ThemePreference): void;
  setLocale(locale: AppLocale): void;
}
export const IPreferencesService = createDecorator<PreferencesService>('hamsterbase.preferences');
