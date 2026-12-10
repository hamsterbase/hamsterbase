import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';

export type TranslationMode = 'bilingual' | 'translated-only';
export interface TranslationConnection {
  baseUrl: string;
  model: string;
  apiKey: string;
}
export function configuredTranslationConnection({ connection }: TranslationConfig) {
  return connection.baseUrl.trim() && connection.model.trim() && connection.apiKey.trim()
    ? connection
    : undefined;
}

export interface TranslationPreferences {
  targetLanguage: string;
  displayMode: TranslationMode;
}
export interface TranslationSettingsUpdate {
  connection?: Partial<TranslationConnection>;
  preferences?: Partial<TranslationPreferences>;
}
export interface TranslationConfig extends TranslationPreferences {
  schemaVersion: 1;
  connection: TranslationConnection & { type: 'openai-compatible' };
}

export function defaultTranslationConfig(): TranslationConfig {
  return {
    schemaVersion: 1,
    connection: { type: 'openai-compatible', baseUrl: '', model: '', apiKey: '' },
    targetLanguage: 'app',
    displayMode: 'bilingual',
  };
}

export const translationLanguages = [
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'it',
  'pt',
  'ru',
] as const;

export function languageName(code: string) {
  if (code === 'app') return localize('translation.appLanguage');
  return new Intl.DisplayNames([getCurrentLocale()], { type: 'language' }).of(code) ?? code;
}

const appLocaleToTranslationTarget = {
  'en-US': 'en',
  'zh-CN': 'zh-CN',
  'de-DE': 'de',
  'ja-JP': 'ja',
} as const;

export function resolveTranslationTarget(target: string) {
  if (target !== 'app') return target;
  return appLocaleToTranslationTarget[getCurrentLocale()];
}

/** 桌面失焦时可逐项保存，启用翻译需要完整的连接配置。 */
export function normalizeConnection(
  connection: TranslationConnection,
  { allowIncomplete = false } = {},
): TranslationConnection {
  const baseUrl = connection.baseUrl.trim();
  const model = connection.model.trim();
  const apiKey = connection.apiKey.trim();
  if (!allowIncomplete && (!baseUrl || !model || !apiKey))
    throw new Error(localize('translation.missingFields'));
  if (!baseUrl) return { baseUrl, model, apiKey };
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(localize('translation.invalidEndpoint'));
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash)
    throw new Error(localize('translation.invalidEndpoint'));
  return { baseUrl: url.href, model, apiKey };
}
