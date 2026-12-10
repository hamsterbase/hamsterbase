import deDE from '../de-DE.json';
import enUS from '../en-US.json';
import jaJP from '../ja-JP.json';
import zhCN from '../zh-CN.json';
import { getValidLocaleKey, type AppLocale } from './locale';

export type MessageKey = keyof typeof zhCN;
export type MessageDictionary = Record<MessageKey, string>;

declare global {
  var language: AppLocale | undefined;
  var i18nMessages: MessageDictionary | undefined;
}

const messages = {
  'en-US': enUS,
  'zh-CN': zhCN,
  'de-DE': deDE,
  'ja-JP': jaJP,
} satisfies Record<AppLocale, MessageDictionary>;

export function configMessages(configLanguage: string): void {
  const locale = getValidLocaleKey(configLanguage);
  globalThis.language = locale;
  globalThis.i18nMessages = messages[locale];
}
