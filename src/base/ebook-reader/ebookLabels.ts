import type { MessageKey } from '@/base/locales/common/messages';
import { localize } from '@/base/locales/nls';

export function ebookAuthorsLabel(authors: readonly string[]): string {
  const names = authors.map((name) => name.trim()).filter(Boolean);
  return names.length > 0 ? names.join(' / ') : localize('ebook.unknownAuthor');
}

export function ebookProgressLabel({
  ratio,
  lastReadAt,
}: {
  ratio?: number;
  lastReadAt?: number;
}): string {
  if (ratio === undefined || ratio <= 0)
    return localize(lastReadAt ? 'ebook.reading' : 'ebook.unread');
  if (ratio >= 1) return localize('ebook.finished');
  return localize('ebook.progress', {
    percent: Math.min(99, Math.max(1, Math.round(ratio * 100))),
  });
}

export function ebookFileTypeLabel(fileType: string): string {
  return fileType.toUpperCase();
}

export interface EbookInfoSource {
  readonly title: string;
  readonly authors: readonly string[];
  readonly fileType: string;
  readonly fileName?: string;
  readonly size?: number;
  readonly publisher?: string;
  readonly language?: string;
  readonly publishedAt?: string;
  readonly pages?: number;
  readonly importedAt?: number;
  readonly lastReadAt?: number;
}

/** 语言代码显示为当前界面语言的名称；无法识别时保留原值。 */
function languageLabel(value: string | undefined, locale: string): string | undefined {
  const code = value?.trim();
  if (!code) return undefined;
  try {
    return new Intl.DisplayNames(locale, { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** 书籍信息面板的字段，缺失的字段不显示。 */
export function ebookInfoFields(
  source: EbookInfoSource,
  locale: string,
  formatSize: (bytes: number) => string,
): { key: string; label: string; value: string }[] {
  const date = (time: number) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
  const fields: [string, MessageKey, string | undefined][] = [
    ['title', 'ebook.infoTitle', source.title],
    ['authors', 'ebook.authors', ebookAuthorsLabel(source.authors)],
    ['publisher', 'ebook.publisher', source.publisher],
    ['publishedAt', 'ebook.publishedAt', source.publishedAt],
    ['language', 'ebook.language', languageLabel(source.language, locale)],
    ['fileType', 'ebook.format', ebookFileTypeLabel(source.fileType)],
    ['pages', 'ebook.pages', source.pages ? String(source.pages) : undefined],
    ['size', 'ebook.fileSize', source.size ? formatSize(source.size) : undefined],
    ['fileName', 'ebook.fileName', source.fileName],
    ['importedAt', 'ebook.importedAt', source.importedAt ? date(source.importedAt) : undefined],
    ['lastReadAt', 'ebook.lastRead', source.lastReadAt ? date(source.lastReadAt) : undefined],
  ];
  return fields
    .filter((field): field is [string, MessageKey, string] => Boolean(field[2]?.trim()))
    .map(([key, label, value]) => ({ key, label: localize(label), value }));
}

/** EPUB 简介常带 HTML 标签，展示前转为纯文本。 */
export function ebookPlainDescription(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  if (!/[<&]/.test(value)) return value.trim();
  const text = new DOMParser().parseFromString(value, 'text/html').body.textContent ?? '';
  return text.replace(/\n{3,}/g, '\n\n').trim() || undefined;
}
