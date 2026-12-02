export type AppLocale = 'en-US' | 'zh-CN';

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
] as const;

const localeAliases = {
  'en-US': ['en-US', 'en'],
  'zh-CN': ['zh-CN', 'zh'],
} as const;

export function getCurrentLocale(): AppLocale {
  const language = globalThis.language;
  return language && language in localeAliases ? language : 'en-US';
}

export function getValidLocaleKey(configLanguage: string): AppLocale {
  for (const locale of Object.keys(localeAliases) as AppLocale[]) {
    const aliases = localeAliases[locale] as readonly string[];
    if (aliases.includes(configLanguage)) return locale;
  }
  return 'en-US';
}
