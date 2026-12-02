import { Emitter } from '@hamsterbase/foundation/event';

/** 独立的存储键，值为 off 表示关闭；未设置时默认开启。Electron 各窗口共用同一来源的 localStorage。 */
export const ANALYTICS_STORAGE_KEY = 'hamsterbase.analytics';

const changed = new Emitter<void>();
export const onDidChangeAnalyticsPreference = changed.event;
/** localStorage 不可用时，开关只在本次会话内生效。 */
let sessionValue: boolean | undefined;

export function isAnalyticsEnabled(): boolean {
  try {
    return window.localStorage.getItem(ANALYTICS_STORAGE_KEY) !== 'off';
  } catch {
    return sessionValue ?? true;
  }
}

export function setAnalyticsEnabled(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.removeItem(ANALYTICS_STORAGE_KEY);
    else window.localStorage.setItem(ANALYTICS_STORAGE_KEY, 'off');
  } catch {
    sessionValue = enabled;
  }
  changed.fire();
}
