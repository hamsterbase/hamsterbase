import type { BookAnnotation, EbookMarkTheme, SearchHit } from '../interface.js';

const temporary = new WeakSet<BookAnnotation>();
export function isSearchMark(annotation: BookAnnotation) {
  return temporary.has(annotation);
}

export function searchMark(hit: SearchHit, id: string): BookAnnotation {
  const start = hit.location;
  const end = {
    ...start,
    source: { ...start.source, char: (start.source.char ?? 0) + hit.matchLength },
  };
  const mark: BookAnnotation = {
    id,
    range: { start, end },
    text: hit.excerpt.slice(hit.matchOffset, hit.matchOffset + hit.matchLength),
    style: 'highlight',
    color: 'var(--hb-search-hit, rgb(255 210 0 / 40%))',
  };
  temporary.add(mark);
  return mark;
}

export function markTheme(
  doc: Document,
  { dark, colors, searchBorder, pageFrame }: EbookMarkTheme
) {
  const overlay = doc.getElementById('overlay');
  if (!overlay) return;
  overlay.style.mixBlendMode = dark ? 'screen' : 'multiply';
  overlay.style.setProperty('--hb-highlight-opacity', dark ? '0.5' : '1');
  for (const [name, pair] of Object.entries(colors)) {
    overlay.style.setProperty('--hb-highlight-' + name, pair.highlight);
    overlay.style.setProperty('--hb-underline-' + name, pair.underline);
  }
  overlay.style.setProperty('--hb-search-border', searchBorder);
  overlay.style.setProperty(
    '--hb-search-hit',
    dark ? 'rgb(255 255 255 / 16%)' : 'rgb(0 0 0 / 16%)'
  );
  let style = doc.getElementById('ebook-mark-theme');
  if (!style) {
    style = doc.createElement('style');
    style.id = 'ebook-mark-theme';
    doc.head.append(style);
  }
  style.textContent =
    '#overlay [data-style=highlight]{opacity:var(--hb-highlight-opacity)}' +
    '#overlay [data-search-hit]{opacity:1;outline:1px solid var(--hb-search-border)}' +
    (pageFrame
      ? `article.fixed{box-shadow:0 2px 10px ${pageFrame.shadow}}article.fixed::after{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 1px ${pageFrame.border}}`
      : '');
}
