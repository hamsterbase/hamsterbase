import { SettingsGroup } from '@hamsterbase-modules/ui';
import { ArrowUpRight } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { IAnalyticsService, privacyPolicyUrl } from '@/platform/analytics/common/analytics';

export function PrivacyPage() {
  const analytics = useService(IAnalyticsService);
  useWatchEvent(analytics.onDidChange);
  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('settings.privacy')}</h1>
      </header>
      <SettingsGroup
        items={[
          {
            id: 'analytics',
            type: 'switch',
            title: localize('settings.analytics'),
            description: localize('settings.analyticsDescription'),
            checked: analytics.enabled,
            onChange: (checked) => analytics.setEnabled(checked),
          },
          {
            id: 'privacy-policy',
            type: 'custom',
            title: localize('settings.privacyPolicy'),
            description: localize('settings.privacyPolicyDescription'),
            control: (
              <a
                data-external-link
                className={settingsStyles.ExternalLink}
                href={privacyPolicyUrl(getCurrentLocale())}
                target="_blank"
                rel="noopener noreferrer"
              >
                {localize('settings.privacyPolicyAction')}
                <ArrowUpRight aria-hidden size={13} strokeWidth={1.8} />
              </a>
            ),
          },
        ]}
      />
    </>
  );
}
