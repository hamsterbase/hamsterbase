import { Readability } from '@mozilla/readability';
import {
  parseWebpage,
  render,
  type RichTextDocument,
  type WebpageDocument,
} from '@hamsterbase-vendor/hast/index.mjs';
import type { Author, Time } from '@hamsterbase-vendor/hast/types/parser/swast/swast.js';
import { SnapshotDocument, type SnapshotFormat } from '@hamsterbase-vendor/snapshot-to-html';
import { astToMarkdown, htmlToMarkdown } from './astToMarkdown';
import type { SupportedLocale } from '../i18n/messages';

export interface SnapshotInputData {
  readonly html: string;
  readonly sourceUrl?: string;
  readonly fileName?: string;
}

export type ConversionEngine = 'hast' | 'readability';

export interface ConversionResult {
  readonly title: string;
  readonly author?: string;
  readonly publishedAt?: string;
  readonly tags?: readonly string[];
  readonly sourceUrl?: string;
  readonly lang: string;
  readonly bodyHtml: string;
  readonly markdown: string;
  readonly engine: ConversionEngine;
}

export function detectSnapshotFormat(fileName: string): SnapshotFormat | undefined {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'mhtml' || ext === 'mht') return 'mhtml';
  if (ext === 'webarchive') return 'webarchive';
  return undefined;
}

export async function readSnapshotFile(file: File): Promise<SnapshotInputData> {
  const format = detectSnapshotFormat(file.name);
  if (!format) {
    throw new Error('UNSUPPORTED_FILE');
  }
  const buffer = await file.arrayBuffer();
  const snapshot = SnapshotDocument.from(buffer, { format });
  return {
    html: snapshot.toHtml(),
    sourceUrl: snapshot.sourceUrl,
    fileName: file.name,
  };
}

function inferSourceUrlFromHtml(html: string): string | undefined {
  const singleFile = html.match(
    /<!--\s*Page saved with SingleFile\s*url:\s*(.*?)\s*saved date:\s*(.*?)\s*-->/s,
  );
  if (singleFile?.[1]?.trim()) return singleFile[1].trim();
  const bookmark = html.match(/<!--\s*Hamsterbase_bookmark_link:\s*(.*?)\s*-->/);
  if (bookmark?.[1]?.trim()) return bookmark[1].trim();

  const headDoc = new DOMParser().parseFromString(html.slice(0, 32768), 'text/html');
  const canonical = headDoc.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim();
  if (canonical && /^https?:/i.test(canonical)) return canonical;
  const ogUrl = headDoc.querySelector('meta[property="og:url"]')?.getAttribute('content')?.trim();
  if (ogUrl && /^https?:/i.test(ogUrl)) return ogUrl;
  return undefined;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveAuthors(author?: Author | Author[]): string | undefined {
  if (!author) return undefined;
  const list = Array.isArray(author) ? author : [author];
  const names = list.map((item) => item.name.trim()).filter(Boolean);
  return names.length > 0 ? names.join(', ') : undefined;
}

function resolveIsoDate(time?: Time): string | undefined {
  if (!time) return undefined;
  if (typeof time.timestamp === 'number' && Number.isFinite(time.timestamp)) {
    const date = new Date(time.timestamp);
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  }
  const parsed = Date.parse(time.timeString);
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  return time.timeString.trim() || undefined;
}

function resolveDocumentMeta(doc: WebpageDocument<RichTextDocument>) {
  const firstPost = doc.discussion?.posts[0];
  const author =
    resolveAuthors(doc.article?.author) ??
    resolveAuthors(doc.video?.author) ??
    resolveAuthors(firstPost?.author);
  const publishedAt =
    resolveIsoDate(doc.article?.date) ??
    resolveIsoDate(doc.video?.date) ??
    resolveIsoDate(firstPost?.date);
  const rawTags = doc.article?.tags ?? doc.video?.tags ?? [];
  const tags = rawTags.map((tag) => tag.label.trim()).filter(Boolean);
  return { author, publishedAt, tags: tags.length > 0 ? tags : undefined };
}

function resolveDocumentTitle(
  doc: WebpageDocument<RichTextDocument>,
  fallbackHtml: string,
): string {
  const title =
    doc.article?.title?.trim() || doc.discussion?.title?.trim() || doc.video?.title?.trim();
  if (title) return title;
  const parsed = new DOMParser().parseFromString(fallbackHtml.slice(0, 16384), 'text/html');
  return parsed.title.trim() || 'Untitled';
}

export async function convertHtmlSnapshot(
  input: SnapshotInputData,
  locale: SupportedLocale,
): Promise<ConversionResult> {
  const effectiveUrl = input.sourceUrl?.trim() || inferSourceUrlFromHtml(input.html) || '';
  const headDoc = new DOMParser().parseFromString(input.html.slice(0, 16384), 'text/html');
  const lang = headDoc.documentElement.lang || '';

  if (effectiveUrl) {
    try {
      const hastResult = await parseWebpage(input.html, { url: effectiveUrl });
      if (hastResult.status === 'ready' && hastResult.document) {
        const bodyHtml = await render(hastResult.document, { locale });
        if (bodyHtml.trim()) {
          const markdown = astToMarkdown(hastResult.document, { sourceUrl: effectiveUrl });
          const meta = resolveDocumentMeta(hastResult.document);
          return {
            title: resolveDocumentTitle(hastResult.document, input.html),
            author: meta.author,
            publishedAt: meta.publishedAt,
            tags: meta.tags,
            sourceUrl: effectiveUrl,
            lang,
            bodyHtml,
            markdown,
            engine: 'hast',
          };
        }
      }
    } catch {
      // 站点解析失败时继续回退到 Readability 通用提取。
    }
  }

  const parsedDoc = new DOMParser().parseFromString(input.html, 'text/html');
  if (/^https?:/i.test(effectiveUrl) && !parsedDoc.querySelector('base[href]')) {
    const base = parsedDoc.createElement('base');
    base.href = effectiveUrl;
    parsedDoc.head.prepend(base);
  }
  const article = new Readability(parsedDoc).parse();
  if (!article?.content || !article.textContent?.trim()) {
    throw new Error('EMPTY_CONTENT');
  }

  const content = parsedDoc.createElement('div');
  content.innerHTML = article.content;

  let title = article.title?.trim() || parsedDoc.title.trim() || 'Untitled';
  const heading = content.querySelector('h1, h2');
  const headingText = heading?.textContent?.trim();
  if (heading && headingText && (!title || title.includes(headingText))) {
    title = headingText;
    heading.remove();
  }

  const byline = article.byline?.trim();
  const showByline = Boolean(byline && !content.textContent?.slice(0, 200).includes(byline));
  const published = article.publishedTime ? new Date(article.publishedTime) : undefined;
  const formattedDate =
    published && !Number.isNaN(published.getTime())
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(published)
      : '';
  const dateHtml = formattedDate
    ? `<time class="post-date" datetime="${escapeHtml(published!.toISOString())}">${escapeHtml(formattedDate)}</time>`
    : '';
  const headerHtml =
    showByline || dateHtml
      ? `<header class="post-header article-byline"><div class="post-identity">${
          showByline
            ? `<div class="post-name-row"><span class="post-author">${escapeHtml(byline!)}</span></div>`
            : ''
        }${dateHtml}</div></header>`
      : '';
  const bodyHtml = `<div><article class="reader-article">${
    title ? `<h1>${escapeHtml(title)}</h1>` : ''
  }${headerHtml}<div class="rich-text">${content.innerHTML}</div></article></div>`;

  const markdown = htmlToMarkdown(content, {
    title,
    byline: showByline ? byline : undefined,
    date: formattedDate || undefined,
    sourceUrl: effectiveUrl || undefined,
  });

  return {
    title,
    author: byline || undefined,
    publishedAt:
      published && !Number.isNaN(published.getTime())
        ? published.toISOString().slice(0, 10)
        : undefined,
    sourceUrl: effectiveUrl || undefined,
    lang,
    bodyHtml,
    markdown,
    engine: 'readability',
  };
}
