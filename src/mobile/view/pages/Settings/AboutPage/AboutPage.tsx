import { SettingsGroup, type SettingsItem } from '@hamsterbase/ui/mobile';
import { ArrowUpRight } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IAnalyticsService, privacyPolicyUrl } from '@/platform/analytics/common/analytics';
import { IMobileAppUpdateService } from '@/platform/app-update/common/mobileAppUpdateService';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';

/** 移动端关于二级页：安装包版本、Android 软件更新检查、匿名访问统计与隐私政策。 */
export function AboutPage() {
  const host = useService(IMobileHostService);
  const updates = useService(IMobileAppUpdateService);
  const toast = useService(IMobileToastService);
  const analytics = useService(IAnalyticsService);
  useWatchEvent(updates.onDidChange);
  useWatchEvent(analytics.onDidChange);

  const checkUpdates = async () => {
    const result = await updates.check(true);
    if (!result) return;
    if (result.status === 'disabled') {
      toast.show({ message: localize('updates.disabled'), variant: 'info' });
    } else if (result.status === 'not-available') {
      toast.show({ message: localize('updates.not-available'), variant: 'success' });
    } else if (result.status === 'error') {
      toast.show({
        message: localize('updates.checkFailed', { message: result.message }),
        variant: 'error',
      });
    }
  };

  const versionItems: SettingsItem[] = [];
  if (host.version) {
    versionItems.push({
      id: 'version',
      type: 'label',
      title: localize('settings.version'),
      value: <span data-testid="mobile-about-version">{host.version}</span>,
    });
  }
  if (updates.supported) {
    versionItems.push(
      {
        id: 'check-updates',
        type: 'button',
        title: localize(updates.checking ? 'updates.checking' : 'updates.checkNow'),
        disabled: updates.checking,
        'data-testid': 'mobile-about-check-updates',
        onClick: () => void checkUpdates(),
      },
      {
        id: 'automatic-updates',
        type: 'switch',
        title: localize('updates.automatic'),
        checked: updates.automatic,
        disabled: !updates.canCheckUpdates,
        'data-testid': 'mobile-about-automatic-updates',
        onChange: (checked) => updates.setAutomatic(checked),
      },
    );
  }

  return (
    <main className="m-page" data-testid="mobile-about-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('settings.about')}</h1>
      </div>

      {versionItems.length > 0 && (
        <section className="m-section">
          <SettingsGroup items={versionItems} />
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
