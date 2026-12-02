import enUS from './en-US.json';
import type { MessageKey } from './common/messages';

export type MessageVariables = Readonly<Record<string, string | number>>;

const isPseudo = typeof document !== 'undefined' && document.location.hash.includes('pseudo=true');

export function localize(key: MessageKey, variables?: MessageVariables): string {
  const template = globalThis.i18nMessages?.[key] ?? enUS[key];
  const message = variables
    ? template.replace(/\{\{(\w+)\}\}/g, (placeholder, name: string) => {
        const value = variables[name];
        return value === undefined ? placeholder : String(value);
      })
    : template;

  if (!isPseudo) return message;
  return `［${message.replace(/[aouei]/g, '$&$&')}］`;
}

export type { MessageKey };
