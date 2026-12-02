import { useState } from 'react';
import { Button, Form, Segmented } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { utilityStyles } from '@/library/view/shared/styles/utilityStyles';
import type { AccountAction } from '@/services/account/common/accountService';
import { accountSettingsStyles as styles } from '../../styles/accountSettingsStyles';

export function AccountCredentialsForm({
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
  const login = action === 'login';

  return (
    <div className="flex flex-col">
      <div className={styles.CredentialsHeader}>
        <p className={styles.CredentialsHint}>{localize('account.credentialsHint')}</p>
        <Segmented<AccountAction>
          className="w-auto shrink-0"
          disabled={busy}
          value={action}
          items={[
            { value: 'login', label: localize('account.login') },
            { value: 'register', label: localize('account.register') },
          ]}
          onChange={(next) => {
            setAction(next);
            onModeChange?.();
          }}
        />
      </div>
      <Form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSubmit(action, email, password);
        }}
        items={[
          {
            id: 'email',
            type: 'input',
            inputType: 'email',
            label: localize('account.email'),
            placeholder: localize('account.emailPlaceholder'),
            value: email,
            onChange: setEmail,
            autoComplete: 'username',
            required: true,
            maxLength: 255,
            disabled: busy,
          },
          {
            id: 'password',
            type: 'password',
            label: localize('account.password'),
            placeholder: localize('account.passwordPlaceholder'),
            value: password,
            onChange: setPassword,
            autoComplete: login ? 'current-password' : 'new-password',
            showLabel: localize('common.show'),
            hideLabel: localize('common.hide'),
            required: true,
            disabled: busy,
          },
        ]}
        footer={
          <div className="flex w-full flex-col gap-3">
            {error ? (
              <div className={utilityStyles.ErrorBox} role="alert">
                {error}
              </div>
            ) : null}
            <div className={styles.CredentialsFooter}>
              <Button type="submit" loading={busy}>
                {localize(login ? 'account.login' : 'account.register')}
              </Button>
            </div>
          </div>
        }
      />
    </div>
  );
}
