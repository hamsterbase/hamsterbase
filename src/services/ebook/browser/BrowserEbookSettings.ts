import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { browserLocalStorage, mergeStoredPreferences } from '@/base/browser/browserPreferences';
import {
  DEFAULT_EBOOK_SETTINGS,
  DEFAULT_MOBILE_EBOOK_SETTINGS,
  normalizeEbookSettings,
  type EbookSettings,
} from '@/base/ebook-reader/ebookSettings';
import type { PreferencesService } from '@/platform/preferences/common/preferencesService';

const SETTINGS_KEY = 'hamsterbase.ebookSettings.desktop';
const MOBILE_SETTINGS_KEY = 'hamsterbase.ebookSettings.mobile';

export class BrowserEbookSettings extends Disposable {
  private readonly changed = this._register(new Emitter<void>());
  readonly onDidChange = this.changed.event;
  private readonly mobile: boolean;
  private readonly defaults: EbookSettings;
  private current: EbookSettings;
  private stored: string | null = null;

  constructor(private readonly preferences: PreferencesService) {
    super();
    this.mobile = preferences.device === 'mobile';
    this.defaults = this.mobile ? DEFAULT_MOBILE_EBOOK_SETTINGS : DEFAULT_EBOOK_SETTINGS;
    const settingsKey = this.mobile ? MOBILE_SETTINGS_KEY : SETTINGS_KEY;
    this.current = {
      ...this.defaults,
      paperTheme: preferences.readerAppearance.paperTheme,
    };
    this.read();
    const onStorage = (event: StorageEvent) => {
      if ((event.key === null || event.key === settingsKey) && this.read()) this.changed.fire();
    };
    window.addEventListener('storage', onStorage);
    this._register(toDisposable(() => window.removeEventListener('storage', onStorage)));
    this._register(
      preferences.onDidChangeReaderAppearance(() => {
        const { paperTheme } = preferences.readerAppearance;
        if (this.current.paperTheme === paperTheme) return;
        this.current = { ...this.current, paperTheme };
        this.changed.fire();
      }),
    );
  }

  get value() {
    return this.current;
  }

  private read(): boolean {
    let raw: string | null;
    try {
      raw = this.mobile
        ? browserLocalStorage().getItem(MOBILE_SETTINGS_KEY)
        : browserLocalStorage().getItem(SETTINGS_KEY);
    } catch {
      return false;
    }
    if (raw === this.stored) return false;
    this.stored = raw;
    let next: EbookSettings;
    try {
      next = normalizeEbookSettings(raw && JSON.parse(raw), this.defaults);
    } catch {
      next = this.defaults;
    }
    this.current = { ...next, paperTheme: this.preferences.readerAppearance.paperTheme };
    return true;
  }

  update(change: Partial<EbookSettings>) {
    this.read();
    const { paperTheme, ...typography } = change;
    this.current = normalizeEbookSettings({ ...this.current, ...change }, this.defaults);
    if (Object.keys(typography).length) {
      try {
        this.stored = this.mobile
          ? mergeStoredPreferences(MOBILE_SETTINGS_KEY, typography, this.current)
          : mergeStoredPreferences(SETTINGS_KEY, typography, this.current);
      } catch {
        // 存储不可写时仍保留本次会话的设置。
      }
    }
    if (paperTheme !== undefined) {
      this.preferences.updateReaderAppearance({ paperTheme: this.current.paperTheme });
    }
    this.changed.fire();
  }
}
