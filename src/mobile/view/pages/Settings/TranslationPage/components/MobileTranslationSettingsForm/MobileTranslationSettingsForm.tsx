import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useTranslationSettingsDraft } from '@/base/react/useTranslationSettingsDraft';
import { errorMessage } from '@/base/utils/error';
import { formatBytes } from '@/base/utils/formatBytes';
import {
  languageName,
  translationLanguages,
  type TranslationConfig,
  type TranslationConnection,
  type TranslationMode,
  type TranslationPreferences,
  type TranslationSettingsUpdate,
} from '@/base/webpage-translation/translationConfig';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import {
  MobileSelectDialog,
  type MobileSelectOption,
} from '@/mobile/view/shared/components/MobileSelectDialog/MobileSelectDialog';

interface MobileTranslationSettingsActions {
  save(update: TranslationSettingsUpdate): Promise<void>;
  estimateCache(): Promise<number>;
  clearCache(): Promise<void>;
}

/** 移动端翻译设置表单：使用移动端轻底色输入、无边框设置分组、单选弹窗与底部固定保存栏。 */
export function MobileTranslationSettingsForm({
  formId,
  config,
  actions,
}: {
  readonly formId: string;
  readonly config: TranslationConfig;
  readonly actions: MobileTranslationSettingsActions;
}) {
  const toastService = useService(IMobileToastService);
  const draft = useTranslationSettingsDraft(config, actions, false);
  const { baseUrl, model, apiKey } = draft.connection;
  const { targetLanguage, displayMode } = draft.preferences;

  const [showApiKey, setShowApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [clearing, setClearing] = useState(false);
  const [cacheBytes, setCacheBytes] = useState<number>();

  const mount = useCallback(
    (node: HTMLFormElement | null) => {
      if (!node) return;
      let mounted = true;
      void actions.estimateCache().then(
        (bytes) => {
          if (mounted) setCacheBytes(bytes);
        },
        (error) => {
          if (mounted) setSaveError(errorMessage(error));
        },
      );
      return () => {
        mounted = false;
      };
    },
    [actions],
  );

  const changeConnection = (field: keyof TranslationConnection, value: string) => {
    setSaveError(undefined);
    draft.changeConnection(field, value);
  };

  const changePreferences = (patch: Partial<TranslationPreferences>) => {
    setSaveError(undefined);
    draft.changePreferences(patch);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError(undefined);
    try {
      await draft.submit();
      toastService.show({ message: localize('translation.saved'), variant: 'success' });
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleClearCache = async () => {
    if (clearing || saving) return;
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

  const languages: readonly MobileSelectOption<string>[] = translationLanguages.map((value) => ({
    value,
    label: languageName(value),
  }));

  const modeOptions: readonly MobileSelectOption<TranslationMode>[] = [
    { value: 'bilingual', label: localize('translation.bilingual') },
    { value: 'translated-only', label: localize('translation.translatedOnly') },
  ];

  return (
    <>
      <form id={formId} ref={mount} noValidate onSubmit={(event) => void handleSubmit(event)}>
        <section className="m-section">
          <h2 className="m-section-title">{localize('translation.connection')}</h2>
          <div className="m-form">
            <label className="m-field">
              <span className="m-field-label">{localize('translation.baseUrl')}</span>
              <div className="m-input-box">
                <input
                  className="m-input"
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  disabled={saving}
                  value={baseUrl}
                  onChange={(event) => changeConnection('baseUrl', event.target.value)}
                />
              </div>
            </label>

            <label className="m-field">
              <span className="m-field-label">{localize('translation.model')}</span>
              <div className="m-input-box">
                <input
                  className="m-input"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  disabled={saving}
                  value={model}
                  onChange={(event) => changeConnection('model', event.target.value)}
                />
              </div>
            </label>

            <div className="m-field">
              <span className="m-field-label">{localize('translation.apiKey')}</span>
              <div className="m-input-box">
                <input
                  className="m-input m-mono"
                  type={showApiKey ? 'text' : 'password'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={saving}
                  required
                  aria-label={localize('translation.apiKey')}
                  value={apiKey}
                  onChange={(event) => changeConnection('apiKey', event.target.value)}
                />
                <button
                  type="button"
                  className="m-copy"
                  aria-label={localize(showApiKey ? 'common.hide' : 'common.show')}
                  disabled={saving}
                  onClick={() => setShowApiKey((prev) => !prev)}
                >
                  {showApiKey ? (
                    <EyeOff aria-hidden size={18} strokeWidth={1.7} />
                  ) : (
                    <Eye aria-hidden size={18} strokeWidth={1.7} />
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="m-section m-translation-section">
          <h2 className="m-section-title">{localize('translation.preferences')}</h2>
          <div className="m-settings-group">
            <MobileSelectDialog
              variant="sheet-row"
              label={localize('translation.target')}
              value={targetLanguage}
              options={[{ value: 'app', label: languageName('app') }, ...languages]}
              disabled={saving}
              testId="mobile-translation-target"
              onChange={(next) => changePreferences({ targetLanguage: next })}
            />
            <MobileSelectDialog
              variant="sheet-row"
              label={localize('translation.mode')}
              value={displayMode}
              options={modeOptions}
              disabled={saving}
              testId="mobile-translation-mode"
              onChange={(next) => changePreferences({ displayMode: next })}
            />
          </div>
        </section>

        <section className="m-section m-translation-section">
          <div className="m-settings-group">
            <div className="m-settings-row">
              <span className="m-settings-label">{localize('translation.cache')}</span>
              <span className="m-translation-value">
                {cacheBytes === undefined ? '…' : formatBytes(cacheBytes, getCurrentLocale())}
              </span>
            </div>
            <button
              type="button"
              className="m-settings-row"
              disabled={saving || clearing}
              onClick={() => void handleClearCache()}
            >
              <span className="m-settings-label">{localize('translation.clearCache')}</span>
              <Trash2
                aria-hidden
                size={16}
                strokeWidth={1.75}
                className="m-settings-trailing-icon"
              />
            </button>
          </div>
        </section>

        {saveError ? (
          <div className="m-section">
            <div className="m-error-box" role="alert">
              {saveError}
            </div>
          </div>
        ) : null}
      </form>

      <div className="m-bottom-bar">
        <button
          type="submit"
          form={formId}
          disabled={saving}
          className="m-float-action is-solid is-full"
          data-testid="mobile-translation-save"
        >
          {localize('common.save')}
        </button>
      </div>
    </>
  );
}
