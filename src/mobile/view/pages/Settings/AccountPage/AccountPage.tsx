import './styles/accountPage.css';
import { useState } from 'react';
import { ArrowUpRight, Check, Copy, LogOut, RefreshCw } from 'lucide-react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize, type MessageKey } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@/base/utils/error';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { IAccountService } from '@/services/account/common/accountService';
import { FREE_WEBPAGE_LIMIT } from '@/services/webpage/common/webpageService';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileAccountCredentialsForm } from './components/MobileAccountCredentialsForm/MobileAccountCredentialsForm';

/** 移动端 HamsterBase Cloud 账户与权益二级页：复用移动端无边框分组、16px 轻底色表单与悬浮 Toast。 */
export function AccountPage() {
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

  return (
    <main className="m-page m-account-page" data-testid="mobile-account-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('account.title')}</h1>
      </div>

      <section className="m-section">
        <h2 className="m-section-title">{localize('account.sectionPlan')}</h2>
        <div className="m-settings-group">
          <div className="m-settings-row m-account-status-row">
            <div className="m-account-status-body">
              <div className="m-settings-label">{localize('account.webpageStorage')}</div>
              <div className="m-account-status-desc">
                {unlocked
                  ? localize('account.unlimited')
                  : localize('account.limitDescription', { limit: FREE_WEBPAGE_LIMIT })}
              </div>
            </div>
            <span className={unlocked ? 'm-pill is-success' : 'm-pill is-muted'}>
              {unlocked ? <Check aria-hidden size={12} strokeWidth={2.2} /> : null}
              {localize(unlocked ? 'account.unlocked' : 'account.locked')}
            </span>
          </div>

          {!unlocked ? (
            <a
              onClick={
                host.onActiveChange
                  ? (event) => {
                      event.preventDefault();
                      host.openExternal(event.currentTarget.href);
                    }
                  : undefined
              }
              data-external-link
              href={website + 'pricing/'}
              target="_blank"
              rel="noopener noreferrer"
              className="m-settings-row"
            >
              <span className="m-settings-label">{localize('account.buy')}</span>
              <ArrowUpRight
                aria-hidden
                size={16}
                strokeWidth={1.75}
                className="m-settings-trailing-icon"
              />
            </a>
          ) : null}

          {!unlocked && account ? (
            <a
              onClick={
                host.onActiveChange
                  ? (event) => {
                      event.preventDefault();
                      host.openExternal(event.currentTarget.href);
                    }
                  : undefined
              }
              data-external-link
              href={redeem.href}
              target="_blank"
              rel="noopener noreferrer"
              className="m-settings-row"
            >
              <span className="m-settings-label">{localize('account.redeem')}</span>
              <ArrowUpRight
                aria-hidden
                size={16}
                strokeWidth={1.75}
                className="m-settings-trailing-icon"
              />
            </a>
          ) : null}
        </div>
      </section>

      {account ? (
        <>
          <section className="m-section">
            <h2 className="m-section-title">{localize('account.sectionAccount')}</h2>
            <div className="m-settings-group">
              <div className="m-settings-row">
                <span className="m-settings-label">{localize('account.email')}</span>
                <span className="m-account-value">{account.account}</span>
              </div>

              {!unlocked ? (
                <div className="m-settings-row m-account-id-row">
                  <span className="m-settings-label">{localize('account.id')}</span>
                  {accountId ? (
                    <div className="m-account-id-line">
                      <span className="m-mono m-account-id-value">{accountId}</span>
                      <button
                        type="button"
                        className="m-copy"
                        aria-label={localize('account.copyId')}
                        disabled={busy}
                        onClick={() => void copyAccountId(accountId)}
                      >
                        <Copy aria-hidden size={15} strokeWidth={1.7} />
                      </button>
                    </div>
                  ) : (
                    <span className="m-account-status-desc">{localize('account.idPending')}</span>
                  )}
                </div>
              ) : null}

              <button
                type="button"
                className="m-settings-row"
                disabled={busy}
                onClick={() => void run(() => accounts.refresh(), 'account.refreshed')}
              >
                <span className="m-settings-label">{localize('account.refresh')}</span>
                <RefreshCw
                  aria-hidden
                  size={16}
                  strokeWidth={1.75}
                  className={busy ? 'm-settings-trailing-icon m-spin' : 'm-settings-trailing-icon'}
                />
              </button>
            </div>
          </section>

          {error ? (
            <div className="m-section">
              <div className="m-error-box" role="alert">
                {error}
              </div>
            </div>
          ) : null}

          <section className="m-section">
            <div className="m-settings-group">
              <button
                type="button"
                className="m-settings-row is-danger"
                disabled={busy}
                onClick={() => void run(() => accounts.logout())}
              >
                <span className="m-settings-label">{localize('account.logout')}</span>
                <LogOut
                  aria-hidden
                  size={17}
                  strokeWidth={1.75}
                  className="m-settings-trailing-icon"
                />
              </button>
            </div>
          </section>
        </>
      ) : (
        <section className="m-section">
          <h2 className="m-section-title">{localize('account.sectionAccount')}</h2>
          <MobileAccountCredentialsForm
            busy={busy}
            error={error}
            onModeChange={() => setError(undefined)}
            onSubmit={(action, email, password) =>
              void run(() => accounts.authenticate(action, email, password))
            }
          />
        </section>
      )}
    </main>
  );
}
