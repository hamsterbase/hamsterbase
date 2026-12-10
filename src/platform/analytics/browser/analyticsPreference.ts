import { Emitter } from '@hamsterbase/foundation/event';

/** 独立的存储键，未设置时使用宿主默认值。Electron 各窗口共用同一来源的 localStorage。 */
export const ANALYTICS_STORAGE_KEY = 'hamsterbase.analytics';

const changed = new Emitter<void>();
export const onDidChangeAnalyticsPreference = changed.event;
/** localStorage 不可用时，开关只在本次会话内生效。 */
let sessionValue: boolean | undefined;
let defaultEnabled = true;

export function setAnalyticsDefault(enabled: boolean): void {
  defaultEnabled = enabled;
}

export function isAnalyticsEnabled(): boolean {
  if (sessionValue !== undefined) return sessionValue;
  try {
    const value = window.localStorage.getItem(ANALYTICS_STORAGE_KEY);
    return value === 'on' || (value !== 'off' && defaultEnabled);
  } catch {
    return defaultEnabled;
  }
}

export function setAnalyticsEnabled(enabled: boolean): void {
  try {
    if (enabled && defaultEnabled) window.localStorage.removeItem(ANALYTICS_STORAGE_KEY);
    else window.localStorage.setItem(ANALYTICS_STORAGE_KEY, enabled ? 'on' : 'off');
    sessionValue = undefined;
  } catch {
    sessionValue = enabled;
  }
  changed.fire();
}
