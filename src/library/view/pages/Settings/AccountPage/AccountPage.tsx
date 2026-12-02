import { localize } from '@/base/locales/nls';
import { CloudAccountSettings } from '@/library/view/modules/CloudAccountSettings/CloudAccountSettings';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';

export function AccountPage() {
  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('account.title')}</h1>
      </header>
      <CloudAccountSettings />
    </>
  );
}
