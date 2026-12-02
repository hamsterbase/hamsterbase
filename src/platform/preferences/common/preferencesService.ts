import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { AppLocale } from '@/base/locales/common/locale';
import type { ReaderAppearance } from '@/base/webpage-reader/readerAppearance';

export type Theme = 'light' | 'dark';
export interface PreferencesService {
  readonly theme: Theme;
  readonly locale: AppLocale;
  readonly onDidChangeTheme: Event<void>;
  readonly readerAppearance: ReaderAppearance;
  readonly onDidChangeReaderAppearance: Event<void>;
  updateReaderAppearance(change: Partial<ReaderAppearance>): void;
  setTheme(theme: Theme): void;
  setLocale(locale: AppLocale): void;
}
export const IPreferencesService = createDecorator<PreferencesService>('hamsterbase.preferences');
