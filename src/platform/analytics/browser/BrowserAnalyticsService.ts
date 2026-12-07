import type { AnalyticsService } from '../common/analytics';
import type {
  AnalyticsEventName,
  AnalyticsEventPayload,
  AnalyticsTrackArgs,
} from '../common/analyticsEvents';
import { trackBrowserAnalyticsEvent } from './BrowserAnalytics';
import {
  isAnalyticsEnabled,
  onDidChangeAnalyticsPreference,
  setAnalyticsEnabled,
} from './analyticsPreference';

/** 设置页读写访问统计开关并转发行为埋点；上报由启动时创建的 BrowserAnalytics 根据同一偏好执行。 */
export class BrowserAnalyticsService implements AnalyticsService {
  declare readonly _serviceBrand: undefined;
  readonly onDidChange = onDidChangeAnalyticsPreference;

  get enabled(): boolean {
    return isAnalyticsEnabled();
  }

  setEnabled(enabled: boolean): void {
    setAnalyticsEnabled(enabled);
  }

  track<K extends AnalyticsEventName>(...args: AnalyticsTrackArgs<K>): void {
    trackBrowserAnalyticsEvent(args[0], args[1] as AnalyticsEventPayload | undefined);
  }
}
