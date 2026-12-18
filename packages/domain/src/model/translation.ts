import type { LoroDoc } from 'loro-crdt';
import { z } from 'zod';
import { defaultTranslate, type DomainTranslatePort } from '../ports';
import { DomainError } from './errors';

export type TranslationMode = 'bilingual' | 'translated-only';

export interface TranslationConnection {
  baseUrl: string;
  model: string;
  apiKey: string;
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

export const translationLanguages = Object.freeze([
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
] as const);

export function configuredTranslationConnection({
  connection,
}: TranslationConfig): TranslationConnection | undefined {
  return connection.baseUrl.trim() && connection.model.trim() && connection.apiKey.trim()
    ? connection
    : undefined;
}

export function defaultTranslationConfig(): TranslationConfig {
  return {
    schemaVersion: 1,
    connection: { type: 'openai-compatible', baseUrl: '', model: '', apiKey: '' },
    targetLanguage: 'app',
    displayMode: 'bilingual',
  };
}

/** 桌面失焦时可逐项保存，启用翻译需要完整的连接配置。 */
export function normalizeConnection(
  connection: TranslationConnection,
  {
    allowIncomplete = false,
    translate = defaultTranslate,
  }: { allowIncomplete?: boolean; translate?: DomainTranslatePort } = {},
): TranslationConnection {
  const baseUrl = connection.baseUrl.trim();
  const model = connection.model.trim();
  const apiKey = connection.apiKey.trim();
  if (!allowIncomplete && (!baseUrl || !model || !apiKey)) {
    throw new DomainError('translation.missingFields', undefined, translate);
  }
  if (!baseUrl) return { baseUrl, model, apiKey };
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new DomainError('translation.invalidEndpoint', undefined, translate);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new DomainError('translation.invalidEndpoint', undefined, translate);
  }
  return { baseUrl: url.href, model, apiKey };
}

const schema = z.object({
  schemaVersion: z.literal(1),
  connection: z.object({
    type: z.literal('openai-compatible'),
    baseUrl: z.string(),
    model: z.string(),
    apiKey: z.string(),
  }),
  targetLanguage: z.string(),
  displayMode: z.enum(['bilingual', 'translated-only']),
});

export function readTranslationConfig(
  doc: LoroDoc,
  translate: DomainTranslatePort = defaultTranslate,
): TranslationConfig {
  const root = doc.getMap('translationConfig');
  if (!root.size) return defaultTranslationConfig();
  const parsed = schema.safeParse(root.toJSON());
  if (!parsed.success) throw new DomainError('translation.unsupportedConfig', undefined, translate);
  return parsed.data;
}

export function writeTranslationConfig(
  doc: LoroDoc,
  { connection, preferences }: TranslationSettingsUpdate,
  translate: DomainTranslatePort = defaultTranslate,
): TranslationConfig {
  const current = readTranslationConfig(doc, translate);
  const root = doc.getMap('translationConfig');
  const next = schema.parse({
    ...current,
    ...preferences,
    connection: connection
      ? {
          type: 'openai-compatible',
          ...normalizeConnection(
            { ...current.connection, ...connection },
            { allowIncomplete: true, translate },
          ),
        }
      : current.connection,
  });
  if (!root.size || JSON.stringify(current.connection) !== JSON.stringify(next.connection)) {
    root.set('connection', next.connection);
  }
  for (const key of ['schemaVersion', 'targetLanguage', 'displayMode'] as const) {
    if (root.get(key) !== next[key]) root.set(key, next[key]);
  }
  return next;
}
