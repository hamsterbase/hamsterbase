import { useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import type { AccountAction } from '@/services/account/common/accountService';

/** 移动端登录/注册表单：独立挂载与卸载，登出后不会残留前一个账户的密码与明文状态。 */
export function MobileAccountCredentialsForm({
  busy,
  error,
  onModeChange,
  onSubmit,
}: {
  readonly busy: boolean;
  readonly error?: string;
  readonly onModeChange?: () => void;
  readonly onSubmit: (action: AccountAction, email: string, password: string) => void;
}) {
  const [action, setAction] = useState<AccountAction>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const login = action === 'login';

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!busy) onSubmit(action, email, password);
  };

  return (
    <>
      <div className="m-account-tabs" role="tablist" aria-orientation="horizontal">
        <button
          type="button"
          role="tab"
          aria-selected={login}
          className="m-account-tab"
          disabled={busy}
          onClick={() => {
            setAction('login');
            onModeChange?.();
          }}
        >
          {localize('account.login')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!login}
          className="m-account-tab"
          disabled={busy}
          onClick={() => {
            setAction('register');
            onModeChange?.();
          }}
        >
          {localize('account.register')}
        </button>
      </div>

      <p className="m-account-hint">{localize('account.credentialsHint')}</p>

      <form className="m-form" onSubmit={handleSubmit}>
        <label className="m-field">
          <span className="m-field-label">{localize('account.email')}</span>
          <div className="m-input-box">
            <input
              className="m-input"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              spellCheck={false}
              required
              maxLength={255}
              disabled={busy}
              placeholder={localize('account.emailPlaceholder')}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
        </label>

        <div className="m-field">
          <span className="m-field-label">{localize('account.password')}</span>
          <div className="m-input-box">
            <input
              className="m-input"
              type={showPassword ? 'text' : 'password'}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete={login ? 'current-password' : 'new-password'}
              spellCheck={false}
              required
              disabled={busy}
              aria-label={localize('account.password')}
              placeholder={localize('account.passwordPlaceholder')}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="m-copy"
              aria-label={localize(showPassword ? 'common.hide' : 'common.show')}
              disabled={busy}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? (
                <EyeOff aria-hidden size={18} strokeWidth={1.7} />
              ) : (
                <Eye aria-hidden size={18} strokeWidth={1.7} />
              )}
            </button>
          </div>
        </div>

        {error ? (
          <div className="m-error-box" role="alert">
            {error}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="m-float-action is-solid is-full m-account-submit"
        >
          {localize(login ? 'account.login' : 'account.register')}
        </button>
      </form>
    </>
  );
}
