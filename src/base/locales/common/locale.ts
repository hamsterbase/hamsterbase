export type AppLocale = 'en-US' | 'zh-CN' | 'de-DE' | 'ja-JP';

export const LANGUAGE_STORAGE_KEY = 'language';

export const languageOptions = [
  {
    label: 'English',
    value: 'en-US',
  },
  {
    label: '简体中文',
    value: 'zh-CN',
  },
  {
    label: 'Deutsch',
    value: 'de-DE',
  },
  {
    label: '日本語',
    value: 'ja-JP',
  },
] as const;

const localePrefixes: readonly (readonly [AppLocale, string])[] = [
  ['zh-CN', 'zh'],
  ['de-DE', 'de'],
  ['ja-JP', 'ja'],
  ['en-US', 'en'],
];

const supportedLocales = new Set<AppLocale>(['en-US', 'zh-CN', 'de-DE', 'ja-JP']);

export function getCurrentLocale(): AppLocale {
  const language = globalThis.language;
  return language && supportedLocales.has(language) ? language : 'en-US';
}

export function getValidLocaleKey(configLanguage: string): AppLocale {
  const normalized = configLanguage.trim().replace(/_/g, '-').toLowerCase();
  if (!normalized) return 'en-US';
  for (const [locale, prefix] of localePrefixes) {
    if (normalized === prefix || normalized.startsWith(`${prefix}-`)) return locale;
  }
  return 'en-US';
}
