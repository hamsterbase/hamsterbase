import { SettingsGroup } from '@hamsterbase/ui/mobile';
import { ArrowUpRight } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IAnalyticsService, privacyPolicyUrl } from '@/platform/analytics/common/analytics';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';

/** 移动端关于二级页：安装包版本、匿名访问统计与隐私政策。 */
export function AboutPage() {
  const host = useService(IMobileHostService);
  const analytics = useService(IAnalyticsService);
  useWatchEvent(analytics.onDidChange);

  return (
    <main className="m-page" data-testid="mobile-about-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('settings.about')}</h1>
      </div>

      {host.version && (
        <section className="m-section">
          <SettingsGroup
            items={[
              {
                id: 'version',
                type: 'label',
                title: localize('settings.version'),
                value: <span data-testid="mobile-about-version">{host.version}</span>,
              },
            ]}
          />
        </section>
      )}

      <section className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'analytics',
              type: 'switch',
              title: localize('settings.analytics'),
              checked: analytics.enabled,
              'data-testid': 'mobile-settings-analytics',
              onChange: (checked) => analytics.setEnabled(checked),
            },
            {
              id: 'privacy-policy',
              type: 'link',
              title: localize('settings.privacyPolicy'),
              icon: <ArrowUpRight size={17} strokeWidth={1.75} />,
              href: privacyPolicyUrl(getCurrentLocale()),
              target: '_blank',
              rel: 'noopener noreferrer',
              'data-testid': 'mobile-settings-privacy-policy',
              onClick: host.onActiveChange
                ? (event) => {
                    event.preventDefault();
                    host.openExternal(event.currentTarget.href);
                  }
                : undefined,
            },
          ]}
        />
      </section>
    </main>
  );
}
