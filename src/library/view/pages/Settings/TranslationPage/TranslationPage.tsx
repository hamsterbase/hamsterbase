import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ITranslationService } from '@/services/translation/common/translationService';
import { settingsStyles } from '@/library/view/shared/styles/settingsStyles';
import { TranslationSettingsForm } from './components/TranslationSettingsForm/TranslationSettingsForm';

export function TranslationPage() {
  const service = useService(ITranslationService);
  useWatchEvent(service.onDidChange);
  return (
    <>
      <header className={settingsStyles.PageHeader}>
        <h1 className={settingsStyles.Title}>{localize('translation.title')}</h1>
      </header>
      {service.error && <p role="alert">{service.error}</p>}
      {service.ready ? (
        <TranslationSettingsForm config={service.config} actions={service} />
      ) : (
        !service.error && <p>{localize('common.loading')}</p>
      )}
    </>
  );
}
