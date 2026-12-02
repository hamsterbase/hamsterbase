import { getCurrentLocale, LANGUAGE_STORAGE_KEY, type AppLocale } from '../common/locale';
import { configMessages } from '../common/messages';

initializeLocale(readConfiguredLanguage());

export function initializeLocale(configLanguage: string): AppLocale {
  configMessages(configLanguage);
  const locale = getCurrentLocale();
  document.documentElement.lang = locale;
  return locale;
}

export function setLocale(locale: AppLocale): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, locale);
  } catch {
    // 隐私模式下 localStorage 可能不可用；刷新后将回退到浏览器语言。
  }
  window.location.reload();
}

function readConfiguredLanguage(): string {
  try {
    return localStorage.getItem(LANGUAGE_STORAGE_KEY) ?? navigator.language;
  } catch {
    return navigator.language;
  }
}
