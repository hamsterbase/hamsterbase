import yaml from 'js-yaml';
import type {
  Author,
  Discussion,
  ImageElement,
  ListElement,
  LivePhotoElement,
  Post,
  RastBlockElement,
  RastElement,
  RastInlineElement,
  RichTextDocument,
  TableElement,
  WebpageDocument,
} from '@hamsterbase-modules/hast';

function escapeMarkdownText(text: string): string {
  return text.replace(/([\\`*_{}[\]()#+\-.!|])/g, (match, _p1, offset, full: string) => {
    if (match === '-' || match === '.' || match === '!' || match === '(' || match === ')') {
      return match;
    }
    if (match === '#' && offset > 0 && full[offset - 1] !== '\n') return match;
    return `\\${match}`;
  });
}

function escapeInlineCode(code: string): string {
  const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = '`'.repeat(longest + 1);
  const padded = code.startsWith('`') || code.endsWith('`') ? ` ${code} ` : code;
  return `${fence}${padded}${fence}`;
}

export type ImageUrlMapper = (url: string) => string;

function renderImage(image: ImageElement, mapImageUrl?: ImageUrlMapper): string {
  const alt = (image.alt ?? '').replace(/[\r\n]+/g, ' ').replace(/\]/g, '\\]');
  const title = image.title ? ` "${image.title.replace(/"/g, '\\"')}"` : '';
  const url = image.url && mapImageUrl ? mapImageUrl(image.url) : image.url;
  return `![${alt}](${url}${title})`;
}

function renderLivePhoto(element: LivePhotoElement, mapImageUrl?: ImageUrlMapper): string {
  return renderImage(element.image, mapImageUrl);
}

function renderInline(nodes: readonly RastInlineElement[], mapImageUrl?: ImageUrlMapper): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'BreakElement':
          return '  \n';
        case 'ImageElement':
          return renderImage(node, mapImageUrl);
        case 'MathInlineElement':
          return node.latex ? `$${node.latex}$` : '';
        case 'TextElement': {
          const hasCode = node.marks.some((mark) => mark.type === 'CodeMark');
          let out = hasCode ? escapeInlineCode(node.value) : escapeMarkdownText(node.value);
          if (node.marks.some((mark) => mark.type === 'BoldMark') && out.trim()) {
            out = `**${out}**`;
          }
          const link = node.marks.find((mark) => mark.type === 'LinkMark');
          if (link?.href) {
            out = `[${out}](${link.href})`;
          }
          return out;
        }
      }
    })
    .join('');
}

function indentBlock(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line) => (line ? `${prefix}${line}` : prefix.trimEnd()))
    .join('\n');
}

function renderList(list: ListElement, depth = 0, mapImageUrl?: ImageUrlMapper): string {
  const indent = '  '.repeat(depth);
  return list.content
    .map((item, index) => {
      const marker = list.ordered ? `${index + 1}. ` : '- ';
      const blocks = renderElementSequence(item.content, depth + 1, mapImageUrl);
      const lines = blocks.split('\n');
      const first = lines[0] ?? '';
      const rest = lines
        .slice(1)
        .map((line) => (line ? `${indent}${' '.repeat(marker.length)}${line}` : ''))
        .join('\n');
      return rest ? `${indent}${marker}${first}\n${rest}` : `${indent}${marker}${first}`;
    })
    .join('\n');
}

function renderTable(table: TableElement, mapImageUrl?: ImageUrlMapper): string {
  if (table.content.length === 0) return '';
  const rows = table.content.map((row) =>
    row.content.map((cell) =>
      cell.content
        .map((block) => renderBlock(block, 0, mapImageUrl))
        .join(' ')
        .replace(/\n+/g, '<br>')
        .replace(/\|/g, '\\|')
        .trim(),
    ),
  );
  const colCount = Math.max(...rows.map((row) => row.length), 1);
  const padRow = (row: string[]) =>
    `| ${Array.from({ length: colCount }, (_, i) => row[i] ?? '').join(' | ')} |`;
  const header = padRow(rows[0] ?? []);
  const separator = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = rows.slice(1).map(padRow);
  return [header, separator, ...body].join('\n');
}

function renderBlock(block: RastBlockElement, depth = 0, mapImageUrl?: ImageUrlMapper): string {
  switch (block.type) {
    case 'HeadingElement':
      return `${'#'.repeat(block.level)} ${renderInline(block.content, mapImageUrl).trim()}`;
    case 'ParagraphElement':
      return renderInline(block.content, mapImageUrl).trim();
    case 'CodeBlockElement': {
      const lang = block.language?.trim() ?? '';
      const fence = block.code.includes('```') ? '~~~~' : '```';
      return `${fence}${lang}\n${block.code.replace(/\n$/, '')}\n${fence}`;
    }
    case 'BlockquoteElement': {
      const inner = renderElementSequence(block.content, depth, mapImageUrl);
      return indentBlock(inner, '> ');
    }
    case 'AdmonitionElement': {
      const kindMap = { info: 'NOTE', tip: 'TIP', warning: 'WARNING', danger: 'CAUTION' } as const;
      const title = block.title ? renderInline(block.title, mapImageUrl).trim() : '';
      const body = block.content
        .map((child) => renderBlock(child, depth, mapImageUrl))
        .filter(Boolean)
        .join('\n\n');
      const header = title ? `[!${kindMap[block.kind]}] ${title}` : `[!${kindMap[block.kind]}]`;
      return indentBlock(body ? `${header}\n${body}` : header, '> ');
    }
    case 'ReferenceCardElement': {
      const title = block.title ? renderInline(block.title, mapImageUrl).trim() : block.url;
      const desc = block.description ? renderInline(block.description, mapImageUrl).trim() : '';
      const lines = [`[${title}](${block.url})`];
      if (desc) lines.push(desc);
      return indentBlock(lines.join('\n'), '> ');
    }
    case 'MathBlockElement':
      return block.latex ? `$$\n${block.latex.trim()}\n$$` : '';
    case 'ListElement':
      return renderList(block, depth, mapImageUrl);
    case 'TableElement':
      return renderTable(block, mapImageUrl);
    case 'LivePhotoElement':
      return renderLivePhoto(block, mapImageUrl);
    case 'ImageGalleryElement':
      return block.content
        .map((item) =>
          item.type === 'LivePhotoElement'
            ? renderLivePhoto(item, mapImageUrl)
            : renderImage(item, mapImageUrl),
        )
        .join('\n\n');
    case 'VideoElement': {
      const label = block.title?.trim() || 'Video';
      const target = block.url || block.pageUrl || '';
      return target ? `[${label}](${target})` : label;
    }
  }
}

function renderElementSequence(
  elements: readonly RastElement[],
  depth = 0,
  mapImageUrl?: ImageUrlMapper,
): string {
  const parts: string[] = [];
  let inlineBuffer: RastInlineElement[] = [];

  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const text = renderInline(inlineBuffer, mapImageUrl).trim();
    if (text) parts.push(text);
    inlineBuffer = [];
  };

  for (const element of elements) {
    if (
      element.type === 'TextElement' ||
      element.type === 'ImageElement' ||
      element.type === 'BreakElement' ||
      element.type === 'MathInlineElement'
    ) {
      inlineBuffer.push(element);
      continue;
    }
    flushInline();
    if (
      element.type === 'ListItemElement' ||
      element.type === 'TableRowElement' ||
      element.type === 'TableCellElement'
    ) {
      continue;
    }
    const rendered = renderBlock(element, depth, mapImageUrl);
    if (rendered) parts.push(rendered);
  }
  flushInline();
  return parts.join('\n\n');
}

function renderRichText(doc: RichTextDocument, mapImageUrl?: ImageUrlMapper): string {
  return doc.body
    .map((block) => renderBlock(block, 0, mapImageUrl))
    .filter(Boolean)
    .join('\n\n');
}

function formatAuthors(author?: Author | Author[]): string | undefined {
  if (!author) return undefined;
  const list = Array.isArray(author) ? author : [author];
  const names = list.map((item) => item.name.trim()).filter(Boolean);
  return names.length > 0 ? names.join(', ') : undefined;
}

function renderPost(
  post: Post<RichTextDocument>,
  depth: number,
  mapImageUrl?: ImageUrlMapper,
): string {
  const metaParts: string[] = [];
  if (post.author?.name) metaParts.push(`**${post.author.name}**`);
  if (post.date?.timeString) metaParts.push(post.date.timeString);
  const body = renderRichText(post.content, mapImageUrl);
  const block = [metaParts.join(' · '), body].filter(Boolean).join('\n\n');
  const current = depth > 0 ? indentBlock(block, '> '.repeat(Math.min(depth, 4))) : block;
  const replies = (post.children ?? [])
    .map((child) => renderPost(child, depth + 1, mapImageUrl))
    .filter(Boolean);
  return [current, ...replies].join('\n\n');
}

function renderDiscussion(
  discussion: Discussion<RichTextDocument>,
  hasMainHeading: boolean,
  mapImageUrl?: ImageUrlMapper,
): string {
  const sections: string[] = [];
  if (discussion.title && !hasMainHeading) {
    sections.push(`# ${discussion.title.trim()}`);
  } else if (hasMainHeading && discussion.posts.length > 0) {
    sections.push('---');
  }
  const posts = discussion.posts.map((post) => renderPost(post, 0, mapImageUrl)).filter(Boolean);
  if (posts.length > 0) {
    sections.push(posts.join('\n\n---\n\n'));
  }
  return sections.join('\n\n');
}

export function astToMarkdown(
  document: WebpageDocument<RichTextDocument>,
  options: { sourceUrl?: string; mapImageUrl?: ImageUrlMapper } = {},
): string {
  const { mapImageUrl } = options;
  const sections: string[] = [];
  let hasMainHeading = false;

  if (document.article) {
    const { article } = document;
    if (article.title.trim()) {
      sections.push(`# ${article.title.trim()}`);
      hasMainHeading = true;
    }
    const meta: string[] = [];
    const authorText = formatAuthors(article.author);
    if (authorText) meta.push(authorText);
    if (article.date?.timeString) meta.push(article.date.timeString);
    const pageUrl = article.pageUrl || options.sourceUrl;
    if (pageUrl) meta.push(`<${pageUrl}>`);
    if (meta.length > 0) sections.push(`> ${meta.join(' · ')}`);
    if (article.headerImage) {
      const headerImage = mapImageUrl ? mapImageUrl(article.headerImage) : article.headerImage;
      sections.push(`![](${headerImage})`);
    }
    const body = renderRichText(article.content, mapImageUrl);
    if (body) sections.push(body);
    for (const supplement of article.supplements ?? []) {
      const supParts: string[] = [];
      if (supplement.title) supParts.push(`## ${supplement.title.trim()}`);
      if (supplement.date?.timeString) supParts.push(`*${supplement.date.timeString}*`);
      const supBody = renderRichText(supplement.content, mapImageUrl);
      if (supBody) supParts.push(supBody);
      if (supParts.length > 0) sections.push(supParts.join('\n\n'));
    }
    if (article.tags && article.tags.length > 0) {
      sections.push(article.tags.map((tag) => `#${tag.label.trim()}`).join(' '));
    }
  }

  if (document.video) {
    const { video } = document;
    if (!hasMainHeading && video.title.trim()) {
      sections.push(`# ${video.title.trim()}`);
      hasMainHeading = true;
    }
    if (video.posterUrl) {
      const posterUrl = mapImageUrl ? mapImageUrl(video.posterUrl) : video.posterUrl;
      sections.push(`![](${posterUrl})`);
    }
    if (video.pageUrl) sections.push(`[${video.title || video.pageUrl}](${video.pageUrl})`);
    if (video.description) {
      const desc = renderRichText(video.description, mapImageUrl);
      if (desc) sections.push(desc);
    }
  }

  if (document.discussion) {
    const rendered = renderDiscussion(document.discussion, hasMainHeading, mapImageUrl);
    if (rendered) sections.push(rendered);
  }

  return `${sections.filter(Boolean).join('\n\n').trim()}\n`;
}

function serializeHtmlInline(node: Node, mapImageUrl?: ImageUrlMapper): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\s+/g, ' ');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const children = () =>
    [...el.childNodes].map((child) => serializeHtmlInline(child, mapImageUrl)).join('');
  switch (tag) {
    case 'br':
      return '  \n';
    case 'code':
      return escapeInlineCode(el.textContent ?? '');
    case 'strong':
    case 'b': {
      const text = children().trim();
      return text ? `**${text}**` : '';
    }
    case 'em':
    case 'i': {
      const text = children().trim();
      return text ? `*${text}*` : '';
    }
    case 'del':
    case 's': {
      const text = children().trim();
      return text ? `~~${text}~~` : '';
    }
    case 'a': {
      const href = el.getAttribute('href')?.trim();
      const label = children().trim();
      if (!label) return href ?? '';
      return href ? `[${label}](${href})` : label;
    }
    case 'img': {
      const rawSrc = el.getAttribute('src')?.trim();
      if (!rawSrc) return '';
      const src = mapImageUrl ? mapImageUrl(rawSrc) : rawSrc;
      const alt = (el.getAttribute('alt') ?? '').replace(/[\r\n]+/g, ' ');
      return `![${alt}](${src})`;
    }
    default:
      return children();
  }
}

function serializeHtmlTable(table: HTMLElement, mapImageUrl?: ImageUrlMapper): string {
  const rowEls = [...table.querySelectorAll('tr')];
  if (rowEls.length === 0) return '';
  const rows = rowEls.map((row) =>
    [...row.querySelectorAll('th, td')].map((cell) =>
      serializeHtmlInline(cell, mapImageUrl).replace(/\n+/g, '<br>').replace(/\|/g, '\\|').trim(),
    ),
  );
  const colCount = Math.max(...rows.map((row) => row.length), 1);
  const pad = (row: string[]) =>
    `| ${Array.from({ length: colCount }, (_, i) => row[i] ?? '').join(' | ')} |`;
  return [
    pad(rows[0] ?? []),
    `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`,
    ...rows.slice(1).map(pad),
  ].join('\n');
}

function serializeHtmlBlock(node: Node, listDepth = 0, mapImageUrl?: ImageUrlMapper): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').trim();
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const text = serializeHtmlInline(el, mapImageUrl).trim();
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }

  switch (tag) {
    case 'p':
      return serializeHtmlInline(el, mapImageUrl).trim();
    case 'hr':
      return '---';
    case 'pre': {
      const codeEl = el.querySelector('code');
      const code = (codeEl?.textContent ?? el.textContent ?? '').replace(/\n$/, '');
      const langMatch = codeEl?.className.match(/language-([\w-]+)/);
      const lang = langMatch?.[1] ?? '';
      const fence = code.includes('```') ? '~~~~' : '```';
      return `${fence}${lang}\n${code}\n${fence}`;
    }
    case 'blockquote': {
      const inner = [...el.childNodes]
        .map((child) => serializeHtmlBlock(child, listDepth, mapImageUrl))
        .filter(Boolean)
        .join('\n\n');
      return inner ? indentBlock(inner, '> ') : '';
    }
    case 'ul':
    case 'ol': {
      const ordered = tag === 'ol';
      const indent = '  '.repeat(listDepth);
      const items = [...el.children].filter((child) => child.tagName.toLowerCase() === 'li');
      return items
        .map((li, index) => {
          const marker = ordered ? `${index + 1}. ` : '- ';
          const text = [...li.childNodes]
            .map((child) => {
              if (
                child.nodeType === Node.ELEMENT_NODE &&
                ['ul', 'ol'].includes((child as HTMLElement).tagName.toLowerCase())
              ) {
                return `\n${serializeHtmlBlock(child, listDepth + 1, mapImageUrl)}`;
              }
              return serializeHtmlInline(child, mapImageUrl);
            })
            .join('')
            .trim();
          return `${indent}${marker}${text}`;
        })
        .join('\n');
    }
    case 'table':
      return serializeHtmlTable(el, mapImageUrl);
    case 'figure': {
      const img = el.querySelector('img');
      const caption = el.querySelector('figcaption')?.textContent?.trim();
      const parts: string[] = [];
      if (img) {
        const mdImg = serializeHtmlInline(img, mapImageUrl);
        if (mdImg) parts.push(mdImg);
      } else {
        const inner = [...el.childNodes]
          .map((child) => serializeHtmlBlock(child, listDepth, mapImageUrl))
          .filter(Boolean)
          .join('\n\n');
        if (inner) parts.push(inner);
      }
      if (caption) parts.push(`*${caption}*`);
      return parts.join('\n\n');
    }
    case 'img':
      return serializeHtmlInline(el, mapImageUrl);
    case 'script':
    case 'style':
      return '';
    default: {
      const hasBlockChild = [...el.children].some((child) =>
        [
          'p',
          'div',
          'section',
          'article',
          'header',
          'footer',
          'pre',
          'blockquote',
          'ul',
          'ol',
          'table',
          'figure',
          'h1',
          'h2',
          'h3',
          'h4',
          'h5',
          'h6',
        ].includes(child.tagName.toLowerCase()),
      );
      if (!hasBlockChild) return serializeHtmlInline(el, mapImageUrl).trim();
      return [...el.childNodes]
        .map((child) => serializeHtmlBlock(child, listDepth, mapImageUrl))
        .filter(Boolean)
        .join('\n\n');
    }
  }
}

export function htmlToMarkdown(
  contentRoot: HTMLElement,
  meta: {
    title?: string;
    byline?: string;
    date?: string;
    sourceUrl?: string;
    mapImageUrl?: ImageUrlMapper;
  } = {},
): string {
  const sections: string[] = [];
  if (meta.title?.trim()) sections.push(`# ${meta.title.trim()}`);
  const metaParts = [
    meta.byline?.trim(),
    meta.date?.trim(),
    meta.sourceUrl ? `<${meta.sourceUrl}>` : undefined,
  ].filter(Boolean);
  if (metaParts.length > 0) sections.push(`> ${metaParts.join(' · ')}`);
  const body = [...contentRoot.childNodes]
    .map((child) => serializeHtmlBlock(child, 0, meta.mapImageUrl))
    .filter(Boolean)
    .join('\n\n');
  if (body) sections.push(body);
  return `${sections.join('\n\n').trim()}\n`;
}

export interface MarkdownFrontmatterMeta {
  readonly title?: string;
  readonly author?: string;
  readonly publishedAt?: string;
  readonly sourceUrl?: string;
  readonly tags?: readonly string[];
}

export function buildYamlFrontmatter(meta: MarkdownFrontmatterMeta): string {
  const fields: Record<string, unknown> = {};
  if (meta.title?.trim()) fields.title = meta.title.trim();
  if (meta.author?.trim()) fields.author = meta.author.trim();
  if (meta.publishedAt?.trim()) fields.published = meta.publishedAt.trim();
  if (meta.sourceUrl?.trim()) fields.source = meta.sourceUrl.trim();
  const tags = (meta.tags ?? []).map((tag) => tag.trim()).filter(Boolean);
  if (tags.length > 0) fields.tags = tags;
  if (Object.keys(fields).length === 0) return '';
  const dumped = yaml.dump(fields, { lineWidth: -1, noRefs: true, quotingType: '"' }).trimEnd();
  return `---\n${dumped}\n---\n\n`;
}

export function formatMarkdownWithFrontmatter(
  markdown: string,
  meta: MarkdownFrontmatterMeta,
  includeFrontmatter: boolean,
): string {
  if (!includeFrontmatter) return markdown;
  return `${buildYamlFrontmatter(meta)}${markdown}`;
}
