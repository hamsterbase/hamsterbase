import { SettingsGroup } from '@hamsterbase/ui/mobile';
import { Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useTranslationSettingsDraft } from '@/base/react/useTranslationSettingsDraft';
import { errorMessage } from '@/base/utils/error';
import { formatBytes } from '@/base/utils/formatBytes';
import {
  configuredTranslationConnection,
  languageName,
  translationLanguages,
  type TranslationConfig,
  type TranslationSettingsUpdate,
} from '@/base/webpage-translation/translationConfig';
import { MOBILE_TRANSLATION_CONNECTION_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';

interface MobileTranslationSettingsActions {
  save(update: TranslationSettingsUpdate): Promise<void>;
  estimateCache(): Promise<number>;
  clearCache(): Promise<void>;
}

/** 移动端翻译设置：翻译服务入口、即时保存的阅读偏好与本机缓存。 */
export function MobileTranslationSettings({
  config,
  actions,
}: {
  readonly config: TranslationConfig;
  readonly actions: MobileTranslationSettingsActions;
}) {
  const toastService = useService(IMobileToastService);
  const draft = useTranslationSettingsDraft(config, actions, true);
  const { targetLanguage, displayMode } = draft.preferences;
  const connection = configuredTranslationConnection(config);

  const [clearing, setClearing] = useState(false);
  const [cacheBytes, setCacheBytes] = useState<number>();
  const [cacheError, setCacheError] = useState<string>();

  const measure = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      let mounted = true;
      void actions.estimateCache().then(
        (bytes) => {
          if (mounted) setCacheBytes(bytes);
        },
        (error) => {
          if (mounted) setCacheError(errorMessage(error));
        },
      );
      return () => {
        mounted = false;
      };
    },
    [actions],
  );

  const handleClearCache = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await actions.clearCache();
      setCacheBytes(await actions.estimateCache());
    } catch (error) {
      toastService.show({ message: errorMessage(error), variant: 'error' });
    } finally {
      setClearing(false);
    }
  };

  return (
    <>
      <section className="m-section">
        <SettingsGroup
          renderLink={({ href, ...props }) => <Link {...props} to={href} />}
          items={[
            {
              id: 'service',
              type: 'link',
              title: localize('translation.service'),
              value: connection ? connection.model : localize('translation.notConfigured'),
              href: MOBILE_TRANSLATION_CONNECTION_PATH,
              'data-testid': 'mobile-translation-service',
            },
          ]}
        />
      </section>

      <section className="m-section">
        <SettingsGroup
          title={localize('translation.preferences')}
          items={[
            {
              id: 'target',
              type: 'select',
              title: localize('translation.target'),
              value: targetLanguage,
              options: ['app', ...translationLanguages].map((value) => ({
                value,
                label: languageName(value),
              })),
              'data-testid': 'mobile-translation-target',
              onChange: (next) => draft.changePreferences({ targetLanguage: next }),
            },
            {
              id: 'mode',
              type: 'select',
              title: localize('translation.mode'),
              value: displayMode,
              options: [
                { value: 'bilingual', label: localize('translation.bilingual') },
                { value: 'translated-only', label: localize('translation.translatedOnly') },
              ],
              'data-testid': 'mobile-translation-mode',
              onChange: (value) =>
                draft.changePreferences({
                  displayMode: value === 'bilingual' ? 'bilingual' : 'translated-only',
                }),
            },
          ]}
        />
      </section>

      {draft.errors.preferences ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {draft.errors.preferences}
          </div>
        </div>
      ) : null}

      <section ref={measure} className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'cache',
              type: 'label',
              title: localize('translation.cache'),
              value: cacheBytes === undefined ? '…' : formatBytes(cacheBytes, getCurrentLocale()),
            },
            {
              id: 'clear-cache',
              type: 'button',
              title: localize('translation.clearCache'),
              icon: <Trash2 size={16} strokeWidth={1.75} />,
              disabled: clearing,
              onClick: () => void handleClearCache(),
            },
          ]}
        />
      </section>

      {cacheError ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {cacheError}
          </div>
        </div>
      ) : null}
    </>
  );
}
