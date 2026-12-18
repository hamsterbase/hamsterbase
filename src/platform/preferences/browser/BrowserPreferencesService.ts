import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import {
  browserLocalStorage,
  currentBrowserTheme,
  getBrowserThemePreference,
  mergeStoredPreferences,
  onDidChangeBrowserTheme,
  setBrowserTheme,
} from '@/base/browser/browserPreferences';
import { setLocale } from '@/base/locales/browser/config';
import { getCurrentLocale } from '@/base/locales/common/locale';
import {
  DEFAULT_READER_APPEARANCE,
  normalizeReaderAppearance,
  type ReaderAppearance,
  type ReaderDevice,
} from '@/base/webpage-reader/readerAppearance';
import type {
  PreferencesService,
  ReaderToolLayout,
  ReaderToolScene,
} from '../common/preferencesService';

const VOLUME_KEY_PAGING_KEY = 'hamsterbase.volumeKeyPaging';
const READER_TOOLS_KEY = 'hamsterbase.readerTools.';

function parseReaderToolLayout(value: unknown): ReaderToolLayout | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { order, visible } = value as Record<string, unknown>;
  if (!Array.isArray(order) || !order.every((id) => typeof id === 'string')) return undefined;
  if (typeof visible !== 'number' || !Number.isInteger(visible) || visible < 0) return undefined;
  return { order, visible };
}

/** Web 与 Electron 共用本机偏好，手机与桌面各自保存阅读排版。 */
export class BrowserPreferencesService extends Disposable implements PreferencesService {
  readonly onDidChangeTheme = onDidChangeBrowserTheme;
  private readonly appearanceChanged = this._register(new Emitter<void>());
  readonly onDidChangeReaderAppearance = this.appearanceChanged.event;
  private readonly volumeKeyPagingChanged = this._register(new Emitter<void>());
  readonly onDidChangeVolumeKeyPaging = this.volumeKeyPagingChanged.event;
  private readonly readerToolsChanged = this._register(new Emitter<void>());
  readonly onDidChangeReaderTools = this.readerToolsChanged.event;
  private readonly readerToolsCache = new Map<ReaderToolScene, ReaderToolLayout | undefined>();
  private readonly appearanceKey: string;
  private appearance = DEFAULT_READER_APPEARANCE;
  private storedAppearance: string | null = null;
  private volumeKeyPagingValue = false;

  constructor(readonly device: ReaderDevice = 'desktop') {
    super();
    this.appearanceKey = `hamsterbase.readerAppearance.${device}`;
    this.readAppearance();
    this.readVolumeKeyPaging();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === this.appearanceKey) {
        if (this.readAppearance()) this.appearanceChanged.fire();
      }
      if (event.key === null || event.key === VOLUME_KEY_PAGING_KEY) {
        if (this.readVolumeKeyPaging()) this.volumeKeyPagingChanged.fire();
      }
      if (event.key === null || event.key.startsWith(READER_TOOLS_KEY)) {
        this.readerToolsCache.clear();
        this.readerToolsChanged.fire();
      }
    };
    window.addEventListener('storage', onStorage);
    this._register(toDisposable(() => window.removeEventListener('storage', onStorage)));
  }

  get readerAppearance(): ReaderAppearance {
    return this.appearance;
  }

  get volumeKeyPaging(): boolean {
    return this.volumeKeyPagingValue;
  }

  private readVolumeKeyPaging(): boolean {
    let raw: string | null;
    try {
      raw = browserLocalStorage().getItem(VOLUME_KEY_PAGING_KEY);
    } catch {
      return false;
    }
    const next = raw === 'true';
    if (next === this.volumeKeyPagingValue) return false;
    this.volumeKeyPagingValue = next;
    return true;
  }

  setVolumeKeyPaging(enabled: boolean): void {
    if (this.volumeKeyPagingValue === enabled) return;
    this.volumeKeyPagingValue = enabled;
    try {
      browserLocalStorage().setItem(VOLUME_KEY_PAGING_KEY, String(enabled));
    } catch {
      // 存储不可写时仍保留本次会话的设置。
    }
    this.volumeKeyPagingChanged.fire();
  }

  readerTools(scene: ReaderToolScene): ReaderToolLayout | undefined {
    if (this.readerToolsCache.has(scene)) return this.readerToolsCache.get(scene);
    let layout: ReaderToolLayout | undefined;
    try {
      layout = parseReaderToolLayout(
        JSON.parse(browserLocalStorage().getItem(READER_TOOLS_KEY + scene) ?? 'null'),
      );
    } catch {
      layout = undefined;
    }
    this.readerToolsCache.set(scene, layout);
    return layout;
  }

  setReaderTools(scene: ReaderToolScene, layout: ReaderToolLayout | undefined): void {
    this.readerToolsCache.set(scene, layout);
    try {
      if (layout) browserLocalStorage().setItem(READER_TOOLS_KEY + scene, JSON.stringify(layout));
      else browserLocalStorage().removeItem(READER_TOOLS_KEY + scene);
    } catch {
      // 存储不可写时仍保留本次会话的设置。
    }
    this.readerToolsChanged.fire();
  }

  private readAppearance(): boolean {
    let raw: string | null;
    try {
      raw = browserLocalStorage().getItem(this.appearanceKey);
    } catch {
      return false;
    }
    if (raw === this.storedAppearance) return false;
    this.storedAppearance = raw;
    try {
      this.appearance = normalizeReaderAppearance(raw && JSON.parse(raw), this.device);
    } catch {
      this.appearance = DEFAULT_READER_APPEARANCE;
    }
    return true;
  }

  updateReaderAppearance(change: Partial<ReaderAppearance>): void {
    // 先合并其他窗口可能刚写入的选项，避免调字号时覆盖其纸张选择。
    this.readAppearance();
    this.appearance = normalizeReaderAppearance({ ...this.appearance, ...change }, this.device);
    try {
      this.storedAppearance = mergeStoredPreferences(this.appearanceKey, change, this.appearance);
    } catch {
      // 存储不可写时仍保留本次会话的排版。
    }
    this.appearanceChanged.fire();
  }

  get theme() {
    return currentBrowserTheme();
  }
  get themePreference() {
    return getBrowserThemePreference();
  }
  get locale() {
    return getCurrentLocale();
  }
  readonly setTheme = setBrowserTheme;
  readonly setLocale = setLocale;
}
