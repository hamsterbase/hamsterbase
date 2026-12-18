import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { BrowserTheme, BrowserThemePreference } from '@/base/browser/browserPreferences';
import type { AppLocale } from '@/base/locales/common/locale';
import type { ReaderAppearance, ReaderDevice } from '@/base/webpage-reader/readerAppearance';

export type Theme = BrowserTheme;
export type ThemePreference = BrowserThemePreference;
export type ReaderToolScene = 'ebook' | 'webpage' | 'bookmark';
/** 阅读页工具的排列：order 为全部可配置工具的顺序，前 visible 个常驻底栏。 */
export interface ReaderToolLayout {
  readonly order: readonly string[];
  readonly visible: number;
}
export interface PreferencesService {
  readonly device: ReaderDevice;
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
  /** 阅读页工具排列，未自定义时为 undefined；只存本机，不随资料库同步。 */
  readerTools(scene: ReaderToolScene): ReaderToolLayout | undefined;
  setReaderTools(scene: ReaderToolScene, layout: ReaderToolLayout | undefined): void;
  readonly onDidChangeReaderTools: Event<void>;
  setTheme(theme: ThemePreference): void;
  setLocale(locale: AppLocale): void;
}
export const IPreferencesService = createDecorator<PreferencesService>('hamsterbase.preferences');
