import { BrowserAccount } from '@hamsterbase/account';
import { IAnalyticsService, type AnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';

export class BrowserAccountService extends BrowserAccount {
  constructor(@IAnalyticsService analytics: AnalyticsService) {
    super((action, unlocked) => {
      analytics.track(ANALYTICS_EVENTS.ACCOUNT_AUTH_SUCCESS, { action, unlocked });
    });
  }
}
