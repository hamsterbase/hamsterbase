import {
  normalizeConnection,
  type TranslationConfig,
  type TranslationConnection,
  type TranslationSettingsUpdate,
} from '@hamsterbase/domain';
import { Eye, EyeOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useTranslationSettingsDraft } from '@/base/react/useTranslationSettingsDraft';
import { errorMessage } from '@hamsterbase/base';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';

interface MobileTranslationConnectionActions {
  save(update: TranslationSettingsUpdate): Promise<void>;
}

/** 移动端翻译服务表单：轻底色输入与底部固定保存栏，只保存接口配置。 */
export function MobileTranslationConnectionForm({
  formId,
  config,
  actions,
  onSaved,
}: {
  readonly formId: string;
  readonly config: TranslationConfig;
  readonly actions: MobileTranslationConnectionActions;
  readonly onSaved: () => void;
}) {
  const toastService = useService(IMobileToastService);
  const draft = useTranslationSettingsDraft(config, actions, false);
  const { baseUrl, model, apiKey } = draft.connection;

  const [showApiKey, setShowApiKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();

  const changeConnection = (field: keyof TranslationConnection, value: string) => {
    setSaveError(undefined);
    draft.changeConnection(field, value);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError(undefined);
    try {
      await actions.save({
        connection: normalizeConnection(draft.connection, { translate: localize }),
      });
    } catch (error) {
      setSaveError(errorMessage(error));
      setSaving(false);
      return;
    }
    toastService.show({ message: localize('translation.saved'), variant: 'success' });
    onSaved();
  };

  return (
    <>
      <form id={formId} noValidate onSubmit={(event) => void handleSubmit(event)}>
        <section className="m-section">
          <h2 className="m-section-title m-form-title">{localize('translation.connection')}</h2>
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
