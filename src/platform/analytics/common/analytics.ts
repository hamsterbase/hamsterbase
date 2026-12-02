import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { AppLocale } from '@/base/locales/common/locale';

/** 访问统计中区分宿主平台的标签。 */
export type AnalyticsPlatform =
  | 'web'
  | 'mobile-web'
  | 'android'
  | 'ios'
  | 'macos'
  | 'windows'
  | 'linux';

/** 匿名访问统计的开关，默认开启，关闭后立即停止上报。 */
export interface AnalyticsService {
  readonly _serviceBrand: undefined;
  readonly enabled: boolean;
  readonly onDidChange: Event<void>;
  setEnabled(enabled: boolean): void;
}

export const IAnalyticsService = createDecorator<AnalyticsService>('hamsterbase.analytics');

/** 官网上说明访问统计的隐私政策。 */
export function privacyPolicyUrl(locale: AppLocale): string {
  return locale === 'zh-CN'
    ? 'https://hamsterbase.com/next/zh/legal/privacy/'
    : 'https://hamsterbase.com/next/legal/privacy/';
}
