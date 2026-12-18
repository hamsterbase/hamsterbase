import {
  translationLanguages,
  type TranslationConfig,
  type TranslationSettingsUpdate,
} from '@hamsterbase/domain';
import { Button, SettingsGroup } from '@hamsterbase-modules/ui';
import { useCallback, useState } from 'react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useTranslationSettingsDraft } from '@/base/react/useTranslationSettingsDraft';
import { errorMessage } from '@hamsterbase/base';
import { formatBytes } from '@/base/utils/formatBytes';
import { languageName } from '@/base/webpage-translation/translationConfig';

interface SettingsActions {
  save(update: TranslationSettingsUpdate): Promise<void>;
  estimateCache(): Promise<number>;
  clearCache(): Promise<void>;
}

export function TranslationSettingsForm({
  config,
  actions,
}: {
  config: TranslationConfig;
  actions: SettingsActions;
}) {
  const draft = useTranslationSettingsDraft(config, actions, true);
  const { baseUrl, model, apiKey } = draft.connection;
  const { targetLanguage, displayMode } = draft.preferences;
  const [cacheError, setCacheError] = useState('');
  const [cacheBytes, setCacheBytes] = useState<number>();
  const mount = useCallback(
    (node: HTMLDivElement | null) => {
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
  const languages = translationLanguages.map((value) => ({ value, label: languageName(value) }));

  return (
    <div ref={mount} className="hb-translation-settings grid min-w-0 gap-6">
      <fieldset className="grid min-w-0 gap-3">
        <SettingsGroup
          title={localize('translation.connection')}
          items={[
            {
              id: 'base-url',
              type: 'input',
              title: localize('translation.baseUrl'),
              value: baseUrl,
              onChange: (baseUrl) => draft.changeConnection('baseUrl', baseUrl),
              inputProps: {
                type: 'url',
                required: true,
                autoCapitalize: 'none',
                spellCheck: false,
                onBlur: draft.saveConnection,
              },
            },
            {
              id: 'model',
              type: 'input',
              title: localize('translation.model'),
              value: model,
              onChange: (model) => draft.changeConnection('model', model),
              inputProps: {
                required: true,
                autoCapitalize: 'none',
                spellCheck: false,
                onBlur: draft.saveConnection,
              },
            },
            {
              id: 'api-key',
              type: 'input',
              title: localize('translation.apiKey'),
              value: apiKey,
              onChange: (apiKey) => draft.changeConnection('apiKey', apiKey),
              inputProps: {
                type: 'password',
                required: true,
                autoComplete: 'off',
                onBlur: draft.saveConnection,
              },
            },
          ]}
        />
        {draft.errors.connection && (
          <span role="alert" className="text-danger">
            {draft.errors.connection}
          </span>
        )}
      </fieldset>
      <fieldset className="grid min-w-0 gap-3">
        <SettingsGroup
          title={localize('translation.preferences')}
          items={[
            {
              id: 'target-language',
              type: 'select',
              title: localize('translation.target'),
              value: targetLanguage,
              options: [{ value: 'app', label: languageName('app') }, ...languages],
              onChange: (targetLanguage) => draft.changePreferences({ targetLanguage }),
            },
            {
              id: 'display-mode',
              type: 'select',
              title: localize('translation.mode'),
              value: displayMode,
              options: [
                { value: 'bilingual', label: localize('translation.bilingual') },
                { value: 'translated-only', label: localize('translation.translatedOnly') },
              ],
              onChange: (value) =>
                draft.changePreferences({
                  displayMode: value === 'bilingual' ? 'bilingual' : 'translated-only',
                }),
            },
          ]}
        />
        {draft.errors.preferences && (
          <span role="alert" className="text-danger">
            {draft.errors.preferences}
          </span>
        )}
      </fieldset>
      <SettingsGroup
        items={[
          {
            id: 'translation-cache',
            type: 'custom',
            title: localize('translation.cache'),
            description:
              cacheBytes === undefined ? '…' : formatBytes(cacheBytes, getCurrentLocale()),
            control: (
              <Button
                variant="secondary"
                onClick={async () => {
                  setCacheError('');
                  try {
                    await actions.clearCache();
                    setCacheBytes(await actions.estimateCache());
                  } catch (error) {
                    setCacheError(errorMessage(error));
                  }
                }}
              >
                {localize('translation.clearCache')}
              </Button>
            ),
          },
        ]}
      />
      {cacheError && (
        <span role="alert" className="wrap-anywhere text-danger">
          {cacheError}
        </span>
      )}
    </div>
  );
}
