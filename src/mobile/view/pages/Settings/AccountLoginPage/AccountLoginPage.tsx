import './accountLoginPage.css';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@/base/utils/error';
import { IAccountService, type AccountAction } from '@/services/account/common/accountService';
import { MOBILE_SETTINGS_ACCOUNT_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileAccountCredentialsForm } from './components/MobileAccountCredentialsForm/MobileAccountCredentialsForm';

/** 移动端 HamsterBase Cloud 登录/注册三级页：成功后回到账户页。 */
export function AccountLoginPage() {
  const accounts = useService(IAccountService);
  const toastService = useService(IMobileToastService);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const returnToAccount = () => {
    const index: unknown = window.history.state?.idx;
    if (typeof index === 'number' && index > 0) void navigate(-1);
    else void navigate(MOBILE_SETTINGS_ACCOUNT_PATH, { replace: true });
  };

  const submit = async (action: AccountAction, email: string, password: string) => {
    if (busy) return;
    setError(undefined);
    setBusy(true);
    try {
      await accounts.authenticate(action, email, password);
    } catch (cause) {
      // 会话已签发、只是获取资料失败时已算登录，回到账户页再刷新。
      if (!accounts.account) {
        setError(errorMessage(cause));
        setBusy(false);
        return;
      }
      toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
    returnToAccount();
  };

  return (
    <main className="m-page m-account-login-page" data-testid="mobile-account-login-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_ACCOUNT_PATH} backDisabled={busy} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('account.title')}</h1>
      </div>

      <section className="m-section">
        <MobileAccountCredentialsForm
          busy={busy}
          error={error}
          onModeChange={() => setError(undefined)}
          onSubmit={(action, email, password) => void submit(action, email, password)}
        />
      </section>
    </main>
  );
}
