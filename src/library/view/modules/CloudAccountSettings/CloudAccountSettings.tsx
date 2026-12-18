import type { MessageKey } from '@/base/locales/common/messages';
import { useId, useState } from 'react';
import {
  Button,
  IconButton,
  SettingsGroup,
  Stack,
  type SettingsItem,
} from '@hamsterbase-modules/ui';
import { ArrowUpRight, Check, Copy, RefreshCw } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { useDesktopToast } from '@/library/view/overlays/DesktopToast/useDesktopToast';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { utilityStyles } from '@/library/view/shared/styles/utilityStyles';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { IAccountService } from '@hamsterbase/account';
import { FREE_LIBRARY_LIMIT } from '@/services/library/common/freeLibraryLimit';
import { AccountCredentialsForm } from './components/AccountCredentialsForm/AccountCredentialsForm';
import { accountSettingsStyles as styles } from './styles/accountSettingsStyles';

export function CloudAccountSettings() {
  const analytics = useService(IAnalyticsService);
  const accounts = useService(IAccountService);
  const clipboard = useService(IClipboardService);
  const toast = useDesktopToast();
  const credentialsHeadingId = useId();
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
      if (success) toast({ message: localize(success), variant: 'success' });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const copyAccountId = async (value: string) => {
    try {
      await clipboard.writeText(value);
      toast({ message: localize('common.copied'), variant: 'success' });
    } catch (cause) {
      toast({ message: errorMessage(cause), variant: 'error' });
    }
  };

  const planItems: SettingsItem[] = [
    {
      id: 'access',
      type: 'custom',
      title: localize('account.libraryStorage'),
      description: unlocked
        ? localize('account.unlimited')
        : localize('account.limitDescription', { limit: FREE_LIBRARY_LIMIT }),
      control: unlocked ? (
        <span className={styles.StatusPillUnlocked}>
          <Check aria-hidden size={13} strokeWidth={2} />
          {localize('account.unlocked')}
        </span>
      ) : (
        <span className={styles.StatusPillLocked}>{localize('account.locked')}</span>
      ),
    },
  ];

  if (!unlocked) {
    planItems.push({
      id: 'buy',
      type: 'custom',
      title: localize('account.buyTitle'),
      description: localize('account.buyDescription'),
      control: (
        <a
          data-external-link
          className={styles.PrimaryLink}
          href={website + 'pricing/'}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() =>
            analytics.track(ANALYTICS_EVENTS.ACCOUNT_UPGRADE_CLICK, { target: 'pricing' })
          }
        >
          {localize('account.buyAction')}
          <ArrowUpRight aria-hidden size={13} strokeWidth={1.9} />
        </a>
      ),
    });
  }

  if (!unlocked && account) {
    planItems.push({
      id: 'redeem',
      type: 'custom',
      title: localize('account.redeemTitle'),
      description: localize('account.redeemDescription'),
      control: (
        <a
          data-external-link
          className={settingsStyles.ExternalLink}
          href={redeem.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() =>
            analytics.track(ANALYTICS_EVENTS.ACCOUNT_UPGRADE_CLICK, { target: 'redeem' })
          }
        >
          {localize('account.redeemAction')}
          <ArrowUpRight aria-hidden size={13} strokeWidth={1.8} />
        </a>
      ),
    });
  }

  const accountItems: SettingsItem[] = account
    ? [
        {
          id: 'email',
          type: 'label',
          title: localize('account.email'),
          variant: 'strong',
          value: account.account,
        },
        ...(!unlocked
          ? [
              {
                id: 'account-id',
                type: 'custom' as const,
                title: localize('account.id'),
                control: accountId ? (
                  <div className={styles.AccountIdRow}>
                    <span className={styles.AccountIdValue}>{accountId}</span>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      aria-label={localize('account.copyId')}
                      title={localize('account.copyId')}
                      disabled={busy}
                      onClick={() => void copyAccountId(accountId)}
                    >
                      <Copy size={14} strokeWidth={1.5} />
                    </IconButton>
                  </div>
                ) : (
                  localize('account.idPending')
                ),
              },
            ]
          : []),
        {
          id: 'refresh',
          type: 'custom',
          title: localize('account.statusTitle'),
          description: localize('account.statusDescription'),
          control: (
            <Button
              size="sm"
              variant="secondary"
              loading={busy}
              icon={<RefreshCw size={13} strokeWidth={1.7} />}
              onClick={() => void run(() => accounts.refresh(), 'account.refreshed')}
            >
              {localize('account.refresh')}
            </Button>
          ),
        },
        {
          id: 'logout',
          type: 'custom',
          title: localize('account.logout'),
          description: localize('account.logoutDescription'),
          control: (
            <Button
              size="sm"
              variant="danger-ghost"
              disabled={busy}
              onClick={() => void run(() => accounts.logout())}
            >
              {localize('account.logout')}
            </Button>
          ),
        },
      ]
    : [];

  return (
    <Stack gap="settings-group">
      <SettingsGroup title={localize('account.sectionPlan')} items={planItems} />

      {account ? (
        <SettingsGroup title={localize('account.sectionAccount')} items={accountItems} />
      ) : (
        <section className={styles.Section} aria-labelledby={credentialsHeadingId}>
          <h2 id={credentialsHeadingId} className={styles.SectionTitle}>
            {localize('account.sectionAccount')}
          </h2>
          <div className={styles.Card}>
            <AccountCredentialsForm
              busy={busy}
              error={error}
              onModeChange={() => setError(undefined)}
              onSubmit={(action, email, password) =>
                void run(() => accounts.authenticate(action, email, password))
              }
            />
          </div>
        </section>
      )}

      {account && error ? (
        <div className={utilityStyles.ErrorBox} role="alert">
          {error}
        </div>
      ) : null}
    </Stack>
  );
}
