import type { IndexedShard } from '../core/adapter.js';
import type { Chapter } from '../types.js';

// Limit the extra line-breaking pass when automatic hyphenation is also enabled.
const prettyWrapLimit = 128;

// A page changes with the viewport. Classify each source paragraph before layout.
export function proseLanguage(p: HTMLElement, text: string) {
  const lang = p.closest('[lang]')?.getAttribute('lang') || '';
  if (/^(zh|zho|chi)(?:[-_]|$)/i.test(lang)) return 'zh';
  if (/^(en|eng)(?:[-_]|$)/i.test(lang)) return 'en';
  if (lang && !/^und$/i.test(lang)) return '';

  // Untagged TXT has no language metadata. Leave other scripts alone.
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text))
    return '';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  return /[a-z]{2}/i.test(text) &&
    !/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\s]/u.test(text)
    ? 'en'
    : '';
}

// Some EPUBs mark a chapter with an empty anchor inside a title paragraph.
// Only use actual TOC targets. Printed-page anchors can occur mid-sentence.
function chapterMarkers(
  article: HTMLElement,
  info: IndexedShard,
  chapters: readonly Chapter[]
) {
  const markers = new Map<Element, string>();
  const { start } = info;
  if (start.kind !== 'entry') return markers;
  const anchors = article.querySelectorAll<HTMLElement>('[data-hb-id]');
  if (!anchors.length) return markers;
  const titles = new Map<string, string>();
  for (const { start: target, title } of chapters) {
    if (
      target.kind === 'entry' &&
      target.href === start.href &&
      target.fragment
    )
      titles.set(target.fragment, title.trim());
  }
  for (const el of anchors) {
    const title = titles.get(el.dataset.hbId!);
    if (title !== undefined) markers.set(el.closest('p') || el, title);
  }
  return markers;
}

/** Publisher spaces stay in the text used by selections. */
export function prepareParagraphs(
  article: HTMLElement,
  info: IndexedShard,
  chapters: readonly Chapter[]
) {
  const markers = chapterMarkers(article, info, chapters);
  // TXT and MOBI storage units can begin in the middle of a chapter.
  let opening =
    info.breakBefore && (info.start.kind === 'entry' || info.unit === 0);
  const blocks = article.querySelectorAll<HTMLElement>(
    'p,h1,h2,h3,h4,h5,h6,[data-hb-id]'
  );
  for (const p of blocks) {
    const title = markers.get(p);
    if (title !== undefined || /^H[1-6]$/.test(p.tagName)) opening = true;
    if (p.tagName !== 'P') continue;
    if (
      p.closest(
        'blockquote,pre,figure,li,td,th,aside,[data-hb-align],[data-hb-role=footnote]'
      ) ||
      p.querySelector('img,svg,br,code,math')
    )
      continue;
    const text = p.textContent || '';
    const trimmed = text.trim();
    if (!trimmed || trimmed === title) continue;
    const prefix = /^[\s\u00a0\u3000]+/.exec(text)?.[0] || '';
    const alreadyIndented = /[\u3000\u00a0]/.test(prefix);
    const lang = proseLanguage(p, text);
    p.dataset.prose = lang;
    if (lang) {
      if (!p.matches(':lang(' + lang + ')')) p.lang = lang;
      if (text.length <= prettyWrapLimit) p.dataset.pretty = '';
    }
    if (!alreadyIndented && (lang === 'zh' || (lang === 'en' && !opening)))
      p.dataset.indent = '';
    opening = false;
    if (alreadyIndented) {
      const walker = article.ownerDocument.createTreeWalker(p, 4);
      let remaining = prefix.length;
      const nodes: Text[] = [];
      while (remaining > 0) {
        const node = walker.nextNode() as Text | null;
        if (!node) break;
        nodes.push(node);
        remaining -= node.length;
      }
      remaining = prefix.length;
      for (const node of nodes) {
        const length = Math.min(node.length, remaining);
        if (length < node.length) node.splitText(length);
        const span = article.ownerDocument.createElement('span');
        span.dataset.publisherIndent = '';
        node.replaceWith(span);
        span.append(node);
        remaining -= length;
      }
    }
  }
}
