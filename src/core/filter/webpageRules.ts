import type { WebpageContent } from '@/core/documentModels';
import { localize } from '@/base/locales/nls';
export type WebpageRuleItem = WebpageContent & { readonly domain: string };
export const ruleFields = {
  title: 'string',
  url: 'string',
  domain: 'string',
  isRead: 'boolean',
  isOpened: 'boolean',
  isFavorite: 'boolean',
  tags: 'list',
  fileType: 'enum',
  size: 'number',
  createdAt: 'number',
  importedAt: 'number',
  updatedAt: 'number',
} as const satisfies Record<keyof WebpageRuleItem, string>;

export function webpageDomain(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.hostname.toLowerCase().replace(/^www\./, '')
      : '';
  } catch {
    return '';
  }
}
export function webpageRuleItem(entry: WebpageContent): WebpageRuleItem {
  return { ...entry, domain: webpageDomain(entry.url) };
}
export function ruleConstants(now: number) {
  return {
    NOW: now,
    TODAY: new Date(now).setHours(0, 0, 0, 0),
    HOUR: 3600000,
    DAY: 86400000,
    WEEK: 7 * 86400000,
    KB: 1024,
    MB: 1024 * 1024,
  };
}
/** 内置「待读」列表：没打开过，且最近 14 天内添加。 */
export function isToRead(
  entry: Pick<WebpageContent, 'isOpened' | 'importedAt'>,
  now = Date.now(),
): boolean {
  const { TODAY, DAY } = ruleConstants(now);
  return !entry.isOpened && entry.importedAt >= TODAY - 14 * DAY;
}
export const ruleStarters = [
  { name: 'view.starterFavorite', rule: 'item.isFavorite && !item.isRead' },
  { name: 'view.starterRecent', rule: 'item.importedAt >= TODAY - 7 * DAY' },
  { name: 'view.starterUntagged', rule: 'item.tags.length === 0' },
  { name: 'view.starterDomain', rule: "item.domain === 'github.com'" },
  { name: 'view.starterMhtml', rule: "item.fileType === 'mhtml'" },
  { name: 'view.starterLarge', rule: 'item.size > 2 * MB' },
] as const;
export function ruleReference() {
  return [
    [
      localize('view.fields'),
      Object.entries(ruleFields)
        .map(([key, type]) => 'item.' + key + ': ' + type)
        .join(', ') +
        '\n' +
        localize('view.fieldNotes'),
    ],
    [localize('view.constants'), localize('view.constantNotes')],
    [localize('view.operators'), localize('view.operatorNotes')],
    [localize('view.methods'), localize('view.methodNotes')],
  ] as const;
}
export function smartViewAiPrompt(): string {
  return [
    localize('view.promptTask'),
    ...ruleReference().map(([label, body]) => label + '\n' + body),
    ...ruleStarters.map((s) => localize(s.name) + ' → ' + s.rule),
    "item.title.toLowerCase().includes('react')",
    localize('view.promptOutput'),
  ].join('\n\n');
}
