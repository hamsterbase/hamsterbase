import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ITranslationService } from '@/services/translation/common/translationService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileTranslationSettings } from './components/MobileTranslationSettings/MobileTranslationSettings';

/** 移动端翻译设置二级页：接口配置收进翻译服务三级页，阅读偏好修改后立即保存。 */
export function TranslationPage() {
  const service = useService(ITranslationService);
  useWatchEvent(service.onDidChange);

  return (
    <main className="m-page" data-testid="mobile-translation-page">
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
        <MobileTranslationSettings config={service.config} actions={service} />
      ) : !service.error ? (
        <MobileSkeleton rows={4} />
      ) : null}
    </main>
  );
}
