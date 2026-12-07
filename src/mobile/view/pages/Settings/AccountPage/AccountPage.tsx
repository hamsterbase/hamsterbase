import { SettingsGroup, type SettingsItem } from '@hamsterbase/ui/mobile';
import './styles/accountPage.css';
import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight, Check, Copy, LogOut, RefreshCw } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize, type MessageKey } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@/base/utils/error';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import {
  ANALYTICS_EVENTS,
  type AccountUpgradeTarget,
} from '@/platform/analytics/common/analyticsEvents';
import { IAccountService } from '@/services/account/common/accountService';
import { FREE_WEBPAGE_LIMIT } from '@/services/webpage/common/webpageService';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import {
  MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH,
  MOBILE_SETTINGS_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';

/** 移动端 HamsterBase Cloud 账户与权益二级页：未登录时只给出登录入口，登录表单在独立的三级页。 */
export function AccountPage() {
  const analytics = useService(IAnalyticsService);
  const host = useService(IMobileHostService);
  const accounts = useService(IAccountService);
  const clipboard = useService(IClipboardService);
  const toastService = useService(IMobileToastService);
  useWatchEvent(accounts.onDidChange);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const { account } = accounts;
  const unlocked = account?.allProductsUnlocked === true;
  const accountId = account?.accountId;
  const website =
    getCurrentLocale() === 'zh-CN' ? 'https://hamsterbase.com/zh/' : 'https://hamsterbase.com/';
  const redeem = new URL('redeem/', website);
  const redeemParams = new URLSearchParams();
  if (account) redeemParams.set('email', account.account);
  if (accountId) redeemParams.set('accountId', accountId);
  if (redeemParams.size > 0) redeem.hash = redeemParams.toString();

  const run = async (operation: () => Promise<void>, success?: MessageKey) => {
    setError(undefined);
    setBusy(true);
    try {
      await operation();
      if (success) toastService.show({ message: localize(success), variant: 'success' });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const copyAccountId = async (value: string) => {
    try {
      await clipboard.writeText(value);
      toastService.show({ message: localize('common.copied'), variant: 'success' });
    } catch (cause) {
      toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  };

  const externalIcon = <ArrowUpRight size={16} strokeWidth={1.75} />;
  const externalLink = (
    id: string,
    title: string,
    href: string,
    target: AccountUpgradeTarget,
  ): SettingsItem => ({
    id,
    type: 'link',
    title,
    href,
    icon: externalIcon,
    target: '_blank',
    rel: 'noopener noreferrer',
    'data-external-link': true,
    onClick: (event) => {
      analytics.track(ANALYTICS_EVENTS.ACCOUNT_UPGRADE_CLICK, { target });
      if (host.onActiveChange) {
        event.preventDefault();
        host.openExternal(event.currentTarget.href);
      }
    },
  });
  const accountIdItem: SettingsItem = {
    id: 'account-id',
    type: 'label',
    title: localize('account.id'),
    description: accountId ? (
      <span className="m-mono m-account-id-value">{accountId}</span>
    ) : (
      localize('account.idPending')
    ),
    value: accountId ? (
      <button
        type="button"
        className="m-copy"
        aria-label={localize('account.copyId')}
        disabled={busy}
        onClick={() => void copyAccountId(accountId)}
      >
        <Copy aria-hidden size={15} strokeWidth={1.7} />
      </button>
    ) : undefined,
  };

  return (
    <main className="m-page m-account-page" data-testid="mobile-account-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('account.title')}</h1>
      </div>

      <section className="m-section">
        <SettingsGroup
          title={localize('account.sectionPlan')}
          items={[
            {
              id: 'plan',
              type: 'label',
              title: localize('account.webpageStorage'),
              description: unlocked
                ? localize('account.unlimited')
                : localize('account.limitDescription', { limit: FREE_WEBPAGE_LIMIT }),
              value: (
                <span className={unlocked ? 'm-pill is-success' : 'm-pill is-muted'}>
                  {unlocked ? <Check aria-hidden size={12} strokeWidth={2.2} /> : null}
                  {localize(unlocked ? 'account.unlocked' : 'account.locked')}
                </span>
              ),
            },
            ...(unlocked
              ? []
              : [externalLink('buy', localize('account.buy'), website + 'pricing/', 'pricing')]),
            ...(!unlocked && account
              ? [externalLink('redeem', localize('account.redeem'), redeem.href, 'redeem')]
              : []),
          ]}
        />
      </section>

      {account ? (
        <>
          <section className="m-section">
            <SettingsGroup
              title={localize('account.sectionAccount')}
              items={[
                {
                  id: 'email',
                  type: 'label',
                  title: localize('account.email'),
                  value: account.account,
                },
                ...(unlocked ? [] : [accountIdItem]),
                {
                  id: 'refresh',
                  type: 'button',
                  title: localize('account.refresh'),
                  icon: (
                    <RefreshCw
                      size={16}
                      strokeWidth={1.75}
                      className={busy ? 'm-spin' : undefined}
                    />
                  ),
                  disabled: busy,
                  onClick: () => void run(() => accounts.refresh(), 'account.refreshed'),
                },
              ]}
            />
          </section>

          {error ? (
            <div className="m-section">
              <div className="m-error-box" role="alert">
                {error}
              </div>
            </div>
          ) : null}

          <section className="m-section">
            <SettingsGroup
              items={[
                {
                  id: 'logout',
                  type: 'button',
                  title: localize('account.logout'),
                  icon: <LogOut size={17} strokeWidth={1.75} />,
                  danger: true,
                  disabled: busy,
                  onClick: () => void run(() => accounts.logout()),
                },
              ]}
            />
          </section>
        </>
      ) : (
        <section className="m-section">
          <SettingsGroup
            renderLink={({ href, ...props }) => <Link {...props} to={href} />}
            items={[
              {
                id: 'sign-in',
                type: 'link',
                title: localize('account.sectionAccount'),
                value: localize('account.signedOut'),
                href: MOBILE_SETTINGS_ACCOUNT_LOGIN_PATH,
                'data-testid': 'mobile-account-sign-in',
              },
            ]}
          />
        </section>
      )}
    </main>
  );
}
