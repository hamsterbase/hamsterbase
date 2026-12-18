import { Event } from '@hamsterbase/foundation/event';
import { enableLivePhotos, parseWebpage, render } from '@hamsterbase-modules/hast';
import hastStyle from '@hamsterbase-modules/hast/style.css?inline';
import { captureReadingPosition } from '@hamsterbase-modules/reading-position';
import type { BrowserTheme } from '@/base/browser/browserPreferences';
import { translationReadingPosition } from '@hamsterbase-modules/webpage-reader';
import { getCurrentLocale } from '@/base/locales/common/locale';
import {
  resolveReaderPaperTheme,
  type ReaderAppearance,
  type ReaderDevice,
} from './readerAppearance';
import discussionStyle from './readerDiscussion.css?inline';
import readerStyle from './readerDocument.css?inline';

interface ReaderDocumentPreferences {
  readonly theme: BrowserTheme;
  readonly readerAppearance: ReaderAppearance;
}

/** 手机行短、手持距离近，同一档行高比桌面略松，默认档沿用移动端原有的 1.8。 */
const lineHeights = {
  desktop: { tight: '1.4', compact: '1.55', comfortable: '1.75', loose: '1.95', relaxed: '2.1' },
  mobile: { tight: '1.45', compact: '1.6', comfortable: '1.8', loose: '2', relaxed: '2.15' },
};
const pageMargins = {
  desktop: {
    xsmall: { maxWidth: '860px', paddingInline: '20px' },
    small: { maxWidth: '780px', paddingInline: '24px' },
    medium: { maxWidth: '680px', paddingInline: '32px' },
    large: { maxWidth: '620px', paddingInline: '40px' },
    xlarge: { maxWidth: '560px', paddingInline: '48px' },
  },
  mobile: {
    xsmall: { maxWidth: '860px', paddingInline: 'clamp(12px, 3vw, 20px)' },
    small: { maxWidth: '780px', paddingInline: 'clamp(16px, 4vw, 26px)' },
    medium: { maxWidth: '680px', paddingInline: 'clamp(20px, 5vw, 32px)' },
    large: { maxWidth: '620px', paddingInline: 'clamp(28px, 7vw, 44px)' },
    xlarge: { maxWidth: '560px', paddingInline: 'clamp(36px, 9vw, 56px)' },
  },
};

function readerStyleProperties(
  { readerAppearance, theme }: ReaderDocumentPreferences,
  device: ReaderDevice,
) {
  const { fontSize, lineHeight, pageMargin, paperTheme } = readerAppearance;
  const margin = pageMargins[device][pageMargin];
  return {
    theme: resolveReaderPaperTheme(paperTheme, theme),
    paperTheme,
    variables: {
      '--hb-reader-font-size': `${fontSize}px`,
      '--hb-reader-line-height': lineHeights[device][lineHeight],
      '--hb-reader-max-width': margin.maxWidth,
      '--hb-reader-padding-inline': margin.paddingInline,
    },
  };
}

/** 在正文 iframe 内绑定实况照片播放并同步排版，保留选区、滚动位置与批注。 */
export function bindReaderDocument(
  root: HTMLElement,
  preferences: ReaderDocumentPreferences & {
    readonly onDidChangeTheme: Event<void>;
    readonly onDidChangeReaderAppearance: Event<void>;
  },
  device: ReaderDevice,
  onLayoutChange?: () => void,
) {
  enableLivePhotos(root.ownerDocument);
  const apply = () => {
    const { theme, paperTheme, variables } = readerStyleProperties(preferences, device);
    root.dataset.theme = theme;
    root.dataset.readerTheme = paperTheme;
    const properties = Object.entries(variables);
    if (properties.every(([name, value]) => root.style.getPropertyValue(name) === value)) return;

    const view = root.ownerDocument.defaultView;
    const restorePosition =
      view && view.scrollY > 0
        ? captureReadingPosition(view, translationReadingPosition)
        : undefined;
    for (const [name, value] of properties) root.style.setProperty(name, value);
    restorePosition?.();
  };
  apply();
  return Event.any(
    preferences.onDidChangeReaderAppearance,
    preferences.onDidChangeTheme,
  )(() => {
    apply();
    onLayoutChange?.();
  });
}

export interface ReaderDocumentExtras {
  readonly cacheKey?: string;
  readonly inlinePayloadsPrefix?: string;
  readonly css?: string;
  readonly variables?: Readonly<Record<string, string>>;
}

interface ExtractedReaderBody {
  readonly lang: string;
  readonly body: string | undefined;
  readonly bytes: number;
}

const MAX_READER_BODY_CACHE = 8;
const MAX_READER_BODY_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_READER_BODY_TOTAL_BYTES = 4 * 1024 * 1024;
const readerBodyCache = new Map<string, ExtractedReaderBody>();
let readerBodyCacheBytes = 0;

function getCachedReaderBody(key: string): ExtractedReaderBody | undefined {
  const cached = readerBodyCache.get(key);
  if (!cached) return undefined;
  readerBodyCache.delete(key);
  readerBodyCache.set(key, cached);
  return cached;
}

function setCachedReaderBody(key: string, value: ExtractedReaderBody): void {
  const existing = readerBodyCache.get(key);
  if (existing) {
    readerBodyCache.delete(key);
    readerBodyCacheBytes -= existing.bytes;
  }
  if (value.bytes > MAX_READER_BODY_ENTRY_BYTES) return;
  readerBodyCache.set(key, value);
  readerBodyCacheBytes += value.bytes;
  while (
    readerBodyCache.size > MAX_READER_BODY_CACHE ||
    readerBodyCacheBytes > MAX_READER_BODY_TOTAL_BYTES
  ) {
    const oldest = readerBodyCache.entries().next().value;
    if (!oldest) break;
    readerBodyCache.delete(oldest[0]);
    readerBodyCacheBytes -= oldest[1].bytes;
  }
}

/**
 * 从网页快照中提取正文，生成阅读模式的完整 HTML 文档。
 * 优先使用 Hast 的站点规则；没有匹配规则或解析失败时由 Readability 兜底，
 * 两者都无法识别正文时返回 undefined。
 */
export async function createReaderDocument(
  snapshotHtml: string,
  url: string,
  preferences: ReaderDocumentPreferences,
  device: ReaderDevice,
  extra?: ReaderDocumentExtras,
): Promise<string | undefined> {
  const locale = getCurrentLocale();
  const cacheKey = extra?.cacheKey
    ? `${extra.cacheKey}\0${extra.inlinePayloadsPrefix ?? ''}\0${url}\0${locale}`
    : undefined;
  let extracted = cacheKey ? getCachedReaderBody(cacheKey) : undefined;
  if (!extracted) {
    const lang = new DOMParser().parseFromString(snapshotHtml.slice(0, 8192), 'text/html')
      .documentElement.lang;
    const body =
      (await renderWithHast(snapshotHtml, url).catch(() => undefined)) ??
      (await renderWithReadability(snapshotHtml, url).catch(() => undefined));
    const normalizedBody = body?.trim() ? body : undefined;
    extracted = {
      lang,
      body: normalizedBody,
      bytes: ((normalizedBody?.length ?? 0) + lang.length) * 2,
    };
    if (cacheKey) setCachedReaderBody(cacheKey, extracted);
  }
  if (!extracted.body) return undefined;
  // 文档以 blob 地址打开，样式中的字体等资源需要以应用地址为基准解析。
  const base = escapeHtml(`${location.origin}/`);
  const { theme, paperTheme, variables } = readerStyleProperties(preferences, device);
  const allVariables = extra?.variables ? { ...variables, ...extra.variables } : variables;
  const style = Object.entries(allVariables)
    .map(([name, value]) => `${name}:${value}`)
    .join(';');
  const extraStyle = extra?.css
    ? `<style data-mobile-reader-style="true">${extra.css}</style>`
    : '';
  return [
    `<!doctype html><html lang="${escapeHtml(extracted.lang)}" data-theme="${theme}" data-reader-theme="${paperTheme}" data-hb-translate-mode="off" style="${escapeHtml(style)}"><head><meta charset="utf-8">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<base href="${base}">`,
    `<style>${hastStyle}</style><style>${readerStyle}</style><style>${discussionStyle}</style>${extraStyle}`,
    `</head><body>${extracted.body}</body></html>`,
  ].join('');
}

async function renderWithHast(snapshotHtml: string, url: string): Promise<string | undefined> {
  const result = await parseWebpage(snapshotHtml, { url });
  if (result.status !== 'ready' || !result.document) return undefined;
  return render(result.document, { locale: getCurrentLocale() });
}

/** 通用正文提取：沿用 Hast 输出的结构与类名，阅读样式无需区分来源。 */
async function renderWithReadability(
  snapshotHtml: string,
  url: string,
): Promise<string | undefined> {
  const { Readability } = await import('@mozilla/readability');
  const document = new DOMParser().parseFromString(snapshotHtml, 'text/html');
  // 让 Readability 按原网页地址把相对链接和图片转换为绝对地址。
  if (/^https?:/i.test(url) && !document.querySelector('base[href]')) {
    const base = document.createElement('base');
    base.href = url;
    document.head.prepend(base);
  }
  const article = new Readability(document).parse();
  if (!article?.content || !article.textContent?.trim()) return undefined;
  const content = document.createElement('div');
  content.innerHTML = article.content;
  // Readability 的标题取自 <title>，常带站点后缀；正文开头已有同名标题时改用正文标题，避免重复。
  let title = article.title?.trim();
  const heading = content.querySelector('h1, h2');
  const headingText = heading?.textContent?.trim();
  if (heading && headingText && (!title || title.includes(headingText))) {
    title = headingText;
    heading.remove();
  }
  // 正文开头已经写明作者时不再重复显示。
  const byline = article.byline?.trim();
  const showByline = byline && !content.textContent?.slice(0, 200).includes(byline);
  const published = article.publishedTime ? new Date(article.publishedTime) : undefined;
  const date =
    published && !Number.isNaN(published.getTime())
      ? `<time class="post-date" datetime="${escapeHtml(published.toISOString())}">${escapeHtml(
          new Intl.DateTimeFormat(getCurrentLocale(), { dateStyle: 'long' }).format(published),
        )}</time>`
      : '';
  const header =
    showByline || date
      ? `<header class="post-header article-byline"><div class="post-identity">${
          showByline
            ? `<div class="post-name-row"><span class="post-author">${escapeHtml(byline)}</span></div>`
            : ''
        }${date}</div></header>`
      : '';
  return `<div><article class="reader-article">${
    title ? `<h1>${escapeHtml(title)}</h1>` : ''
  }${header}<div class="rich-text">${content.innerHTML}</div></article></div>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
