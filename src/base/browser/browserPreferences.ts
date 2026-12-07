import { Emitter } from '@hamsterbase/foundation/event';
import { localize } from '@/base/locales/nls';

export interface StringStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type BrowserTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'theme';
const systemThemeQuery = '(prefers-color-scheme: dark)';
const themeChanged = new Emitter<void>();
export const onDidChangeBrowserTheme = themeChanged.event;
export function currentBrowserTheme(): BrowserTheme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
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
  if (applyTheme(getBrowserTheme())) themeChanged.fire();
}

export function getBrowserThemePreference(): BrowserTheme | undefined {
  const stored = readPreference(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
}

export function getBrowserTheme(): BrowserTheme {
  return (
    getBrowserThemePreference() ?? (window.matchMedia(systemThemeQuery).matches ? 'dark' : 'light')
  );
}

export function setBrowserTheme(theme: BrowserTheme): void {
  const previousPreference = getBrowserThemePreference();
  writePreference(THEME_STORAGE_KEY, theme);
  if (applyTheme(theme) || getBrowserThemePreference() !== previousPreference) themeChanged.fire();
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
