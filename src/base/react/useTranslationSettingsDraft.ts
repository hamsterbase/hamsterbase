import {
  normalizeConnection,
  type TranslationConfig,
  type TranslationConnection,
  type TranslationPreferences,
  type TranslationSettingsUpdate,
} from '@hamsterbase/domain';
import { useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
interface SettingsWriter {
  save(update: TranslationSettingsUpdate): Promise<void>;
}

export function useTranslationSettingsDraft(
  config: TranslationConfig,
  actions: SettingsWriter,
  autoSave: boolean,
) {
  const [draft, setDraft] = useState<TranslationSettingsUpdate>({});
  const latest = useRef(draft);
  const [errors, setErrors] = useState<Partial<Record<keyof TranslationSettingsUpdate, string>>>(
    {},
  );
  const replace = (next: TranslationSettingsUpdate) => {
    latest.current = next;
    setDraft(next);
  };

  const persist = async (section: keyof TranslationSettingsUpdate) => {
    const patch = latest.current[section];
    if (!patch) return;
    try {
      await actions.save({ [section]: patch });
      // 写入期间可能继续输入，较早的写入不能清除新草稿。
      if (latest.current[section] === patch) replace({ ...latest.current, [section]: undefined });
    } catch (error) {
      if (latest.current[section] === patch)
        setErrors((current) => ({ ...current, [section]: errorMessage(error) }));
    }
  };
  const connection = {
    baseUrl: config.connection.baseUrl,
    model: config.connection.model,
    apiKey: config.connection.apiKey,
    ...draft.connection,
  };
  const preferences = {
    targetLanguage: config.targetLanguage,
    displayMode: config.displayMode,
    ...draft.preferences,
  };

  const changeConnection = (field: keyof TranslationConnection, value: string) => {
    let patch: Partial<TranslationConnection> = { [field]: value };
    if (field === 'baseUrl') patch = { baseUrl: value, apiKey: '' };
    if (field === 'apiKey') patch = { baseUrl: connection.baseUrl, apiKey: value };
    replace({ ...latest.current, connection: { ...latest.current.connection, ...patch } });
    setErrors((current) => ({ ...current, connection: undefined }));
  };
  const changePreferences = (patch: Partial<TranslationPreferences>) => {
    replace({ ...latest.current, preferences: { ...latest.current.preferences, ...patch } });
    setErrors((current) => ({ ...current, preferences: undefined }));
    if (autoSave) void persist('preferences');
  };
  const submit = async () => {
    await actions.save({
      connection: normalizeConnection(connection, { translate: localize }),
      preferences,
    });
    replace({});
  };
  return {
    connection,
    preferences,
    changeConnection,
    changePreferences,
    errors,
    saveConnection: () => void persist('connection'),
    submit,
  };
}
