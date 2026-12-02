import './translationPage.css';
import { useId } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ITranslationService } from '@/services/translation/common/translationService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileTranslationSettingsForm } from './components/MobileTranslationSettingsForm/MobileTranslationSettingsForm';

/** 移动端翻译设置二级页：复用移动端轻底色表单、无边框设置分组、单选弹窗与底部操作栏。 */
export function TranslationPage() {
  const service = useService(ITranslationService);
  const formId = useId();
  useWatchEvent(service.onDidChange);

  return (
    <main
      className={
        service.ready ? 'm-page has-bottom-bar m-translation-page' : 'm-page m-translation-page'
      }
      data-testid="mobile-translation-page"
    >
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('translation.title')}</h1>
      </div>

      {service.error ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {service.error}
          </div>
        </div>
      ) : null}

      {service.ready ? (
        <MobileTranslationSettingsForm formId={formId} config={service.config} actions={service} />
      ) : !service.error ? (
        <MobileSkeleton rows={4} />
      ) : null}
    </main>
  );
}
