import './translationConnectionPage.css';
import { useId } from 'react';
import { useNavigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ITranslationService } from '@/services/translation/common/translationService';
import { MOBILE_TRANSLATION_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileTranslationConnectionForm } from './components/MobileTranslationConnectionForm/MobileTranslationConnectionForm';

/** 移动端翻译服务三级页：编辑 OpenAI 兼容接口，保存后返回进入前的页面。 */
export function TranslationConnectionPage() {
  const service = useService(ITranslationService);
  const formId = useId();
  const navigate = useNavigate();
  useWatchEvent(service.onDidChange);

  const close = () => {
    const index: unknown = window.history.state?.idx;
    if (typeof index === 'number' && index > 0) void navigate(-1);
    else void navigate(MOBILE_TRANSLATION_PATH, { replace: true });
  };

  return (
    <main
      className={
        service.ready
          ? 'm-page has-bottom-bar m-translation-connection-page'
          : 'm-page m-translation-connection-page'
      }
      data-testid="mobile-translation-connection-page"
    >
      <MobileTopBar backTo={MOBILE_TRANSLATION_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('translation.service')}</h1>
      </div>

      {service.error ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {service.error}
          </div>
        </div>
      ) : null}

      {service.ready ? (
        <MobileTranslationConnectionForm
          formId={formId}
          config={service.config}
          actions={service}
          onSaved={close}
        />
      ) : !service.error ? (
        <MobileSkeleton rows={3} />
      ) : null}
    </main>
  );
}
