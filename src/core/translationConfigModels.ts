import type { LoroDoc } from 'loro-crdt';
import { z } from 'zod';
import {
  defaultTranslationConfig,
  normalizeConnection,
  type TranslationConfig,
  type TranslationSettingsUpdate,
} from '@/base/webpage-translation/translationConfig';
import { localize } from '@/base/locales/nls';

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

export function readTranslationConfig(doc: LoroDoc): TranslationConfig {
  const root = doc.getMap('translationConfig');
  if (!root.size) return defaultTranslationConfig();
  const parsed = schema.safeParse(root.toJSON());
  if (!parsed.success) throw new Error(localize('translation.unsupportedConfig'));
  return parsed.data;
}

export function writeTranslationConfig(
  doc: LoroDoc,
  { connection, preferences }: TranslationSettingsUpdate,
): TranslationConfig {
  const current = readTranslationConfig(doc);
  const root = doc.getMap('translationConfig');
  const next = schema.parse({
    ...current,
    ...preferences,
    connection: connection
      ? {
          type: 'openai-compatible',
          ...normalizeConnection(
            { ...current.connection, ...connection },
            { allowIncomplete: true },
          ),
        }
      : current.connection,
  });
  if (!root.size || JSON.stringify(current.connection) !== JSON.stringify(next.connection))
    root.set('connection', next.connection);
  for (const key of ['schemaVersion', 'targetLanguage', 'displayMode'] as const) {
    if (root.get(key) !== next[key]) root.set(key, next[key]);
  }
  return next;
}
