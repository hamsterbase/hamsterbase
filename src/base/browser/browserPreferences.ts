import { Emitter } from '@hamsterbase/foundation/event';
import { localize } from '@/base/locales/nls';

export interface StringStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function mergeStoredPreferences<T extends object>(
  key: string,
  change: Partial<T>,
  normalized: T,
): string {
  const storage = browserLocalStorage();
  const raw = storage.getItem(key);
  let stored: unknown;
  try {
    stored = raw && JSON.parse(raw);
  } catch {
    stored = undefined;
  }
  const patch = Object.fromEntries(
    Object.keys(change).map((field) => [field, normalized[field as keyof T]]),
  );
  const previous = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  const next = JSON.stringify({ ...previous, ...patch });
  storage.setItem(key, next);
  return next;
}

export type BrowserTheme = 'light' | 'dark' | 'eink';
export type BrowserThemePreference = 'system' | BrowserTheme;
export type NativeThemePreference = 'light' | 'dark' | undefined;

export function isBrowserThemePreference(value: string): value is BrowserThemePreference {
  return value === 'system' || value === 'light' || value === 'dark' || value === 'eink';
}

export const THEME_STORAGE_KEY = 'theme';
const systemThemeQuery = '(prefers-color-scheme: dark)';
const themeChanged = new Emitter<void>();
export const onDidChangeBrowserTheme = themeChanged.event;
let appliedPreference: BrowserThemePreference | undefined;
export function currentBrowserTheme(): BrowserTheme {
  const value = document.documentElement.dataset.theme;
  if (value === 'dark' || value === 'eink') return value;
  return 'light';
}
function applyTheme(theme: BrowserTheme): boolean {
  if (document.documentElement.dataset.theme === theme) return false;
  document.documentElement.dataset.theme = theme;
  return true;
}

export function browserLocalStorage(): StringStorage {
  if (typeof localStorage === 'undefined') {
    throw new Error(localize('error.localStorageUnavailable'));
  }
  return localStorage;
}

/** 主题用独立 key 同步读取，确保首帧渲染前即可生效。 */
export function initializeBrowserPreferences(): void {
  refreshBrowserTheme();
  window.matchMedia(systemThemeQuery).addEventListener('change', refreshBrowserTheme);
}

export function refreshBrowserTheme(): void {
  const preference = getBrowserThemePreference();
  const changed = applyTheme(resolveBrowserTheme(preference)) || preference !== appliedPreference;
  appliedPreference = preference;
  if (changed) themeChanged.fire();
}

export function getBrowserThemePreference(): BrowserThemePreference {
  const stored = readPreference(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark' || stored === 'eink' || stored === 'system') {
    return stored;
  }
  return 'system';
}

/** 原生启动页与系统栏仅区分浅色/深色/跟随系统；墨水屏按浅色处理，避免黑底闪烁。 */
export function getNativeThemePreference(): NativeThemePreference {
  const preference = getBrowserThemePreference();
  if (preference === 'system') return undefined;
  return preference === 'dark' ? 'dark' : 'light';
}

export function resolveBrowserTheme(preference: BrowserThemePreference): BrowserTheme {
  if (preference === 'system') {
    return window.matchMedia(systemThemeQuery).matches ? 'dark' : 'light';
  }
  return preference;
}

export function getBrowserTheme(): BrowserTheme {
  return resolveBrowserTheme(getBrowserThemePreference());
}

export function setBrowserTheme(preference: BrowserThemePreference): void {
  const previousPreference = appliedPreference ?? getBrowserThemePreference();
  writePreference(THEME_STORAGE_KEY, preference);
  const resolved = resolveBrowserTheme(preference);
  const changed = applyTheme(resolved) || preference !== previousPreference;
  appliedPreference = preference;
  if (changed) {
    themeChanged.fire();
  }
}

function readPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 隐私模式下 localStorage 可能不可用；当前会话内仍然立即生效。
  }
}
