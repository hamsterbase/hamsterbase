import type { Book, ReaderStyleOptions } from '../types.js';

// Only changed text nodes in the mounted window need a second string.
const originals = new WeakMap<Node, string>();
const converted = new WeakSet<Document>();
const edges = new WeakMap<
  Node,
  { before: string; after: string; eligible: boolean }
>();

// Annotation targets may split a converted text node. Keep source offsets
// aligned and leave the page-window context on the two outer edges only.
const fragments = new WeakSet<Node>();
export function splitSource(node: Text, offset: number) {
  const tail = node.splitText(offset);
  fragments.add(tail);
  const text = originals.get(node);
  if (text !== undefined) {
    originals.set(node, text.slice(0, offset));
    originals.set(tail, text.slice(offset));
  }
  const edge = edges.get(node);
  if (edge) {
    edges.set(tail, { ...edge, before: '' });
    edge.after = '';
  }
  return tail;
}

export function rejoinSource(parent: Element) {
  // As with normalize(), but only undo our own splits.
  for (const tail of Array.from(parent.childNodes)) {
    const head = tail.previousSibling;
    if (!fragments.has(tail) || head?.nodeType !== 3) continue;
    if (originals.has(head) || originals.has(tail))
      originals.set(head, sourceText(head) + sourceText(tail));
    const edge = edges.get(head);
    if (edge) edge.after = edges.get(tail)?.after ?? '';
    (head as Text).appendData((tail as Text).data);
    tail.remove();
  }
}

export const generated = '[data-translation],[data-pdf-translation]';

// Read live nodes so a bilingual selection retains the original Chinese text
// alongside the displayed script, without including any inserted translations.
export function sourceText(root: Node, range?: Range, display = false) {
  const filter =
    root.nodeType === 1 && !!(root as Element).querySelector(generated);
  if (!filter && (display || !converted.has(root.ownerDocument!)))
    return range ? range.toString() : root.textContent || '';
  function read(node: Node) {
    const value =
      (!display ? originals.get(node) : undefined) ?? node.textContent ?? '';
    return range
      ? value.slice(
          node === range.startContainer ? range.startOffset : 0,
          node === range.endContainer ? range.endOffset : undefined
        )
      : value;
  }
  if (root.nodeType === 3) return read(root);
  const walker = root.ownerDocument!.createTreeWalker(root, 4);
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    if (
      (!range || range.intersectsNode(node)) &&
      (!filter || !node.parentElement?.closest(generated))
    )
      text += read(node);
  return text;
}

// Range.deleteContents shortens the node at the edge of a page window.
// Keep one adjacent character so toggling later sees the same context.
export function trimSource(
  node: Node,
  index: number,
  side: 'before' | 'after',
  language?: string
) {
  if (node.nodeType !== 3) return;
  const text = sourceText(node);
  const before = side === 'before';
  const el = node.parentElement!;
  const convert = eligible(el, text, language);
  let adjacent = text.charAt(before ? index - 1 : index);
  // At an inline boundary the missing neighbour can be in a sibling.
  // A fully trimmed text node still marks its side of the boundary.
  const block = el.closest('[data-hb-o],article');
  if (convert && !adjacent && block) {
    const walker = node.ownerDocument!.createTreeWalker(block, 4);
    walker.currentNode = node;
    const next = before ? walker.previousNode() : walker.nextNode();
    if (next && next.parentElement!.closest('[data-hb-o],article') === block) {
      const value = sourceText(next);
      if (eligible(next.parentElement!, value, language))
        adjacent = value.charAt(before ? value.length - 1 : 0);
    }
  }
  edges.set(node, {
    before: before ? adjacent : '',
    after: before ? '' : adjacent,
    eligible: convert,
  });
  if (originals.has(node))
    originals.set(node, before ? text.slice(index) : text.slice(0, index));
}

function eligible(el: Element, text: string, language?: string) {
  if (
    !/[\u3400-\u9fff]/.test(text) ||
    el.closest('pre,code,svg,math,rt,rp,' + generated)
  )
    return false;
  const lang = el.closest('[lang]')?.getAttribute('lang') || language;
  if (lang && !/^und$/i.test(lang))
    return /^(zh|cmn|yue)(?:$|[-_])/i.test(lang);
  return !/[\u3040-\u30ff\uac00-\ud7af]/.test(text);
}

// Stage a bounded batch in the worker. Inline tags and the spans created for
// long paragraphs can split a word. Keep the node boundaries just for painting.
export async function prepareChinese(
  articles: readonly HTMLElement[],
  book: Book,
  script: ReaderStyleOptions['chineseScript'],
  signal: AbortSignal
) {
  const nodes: { node: Text; text: string; run: number; start: number }[] = [];
  const texts: string[] = [];
  const restore = !script || script === 'original';
  const language = book.index.metadata.language;
  for (const article of articles) {
    if (article.className !== 'flow') continue;
    const walker = article.ownerDocument.createTreeWalker(article, 4);
    let previous: Element | undefined;
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const original = originals.get(node);
      if (restore && original === undefined) continue;
      const text = original ?? node.data;
      const el = node.parentElement!;
      const edge = edges.get(node);
      if (!restore && !(edge?.eligible ?? eligible(el, text, language))) {
        previous = undefined;
        continue;
      }
      const block = el.closest('[data-hb-o]') || article;
      if (previous !== block) texts.push('');
      previous = block;
      const run = texts.length - 1;
      if (edge) texts[run] += edge.before;
      nodes.push({ node, text, run, start: texts[run].length });
      texts[run] += text;
      if (edge) texts[run] += edge.after;
    }
  }
  const display =
    restore || !texts.length
      ? texts
      : await book.convertChinese(texts, script, signal);
  return () => {
    // Replacing CharacterData moves native range endpoints to zero. Preserve
    // direction as well as both offsets when switching a live selection.
    const sel = articles[0]?.ownerDocument.getSelection();
    const anchor = sel?.anchorNode,
      focus = sel?.focusNode;
    const anchorOffset = sel?.anchorOffset,
      focusOffset = sel?.focusOffset;
    let moved = false;
    for (const { node, text, run, start } of nodes) {
      const value = display[run].slice(start, start + text.length);
      if (value === text) originals.delete(node);
      else {
        originals.set(node, text);
        converted.add(node.ownerDocument);
      }
      if (node.data === value) continue;
      moved ||= node === anchor || node === focus;
      node.data = value;
    }
    if (moved && anchor && focus)
      sel!.setBaseAndExtent(anchor, anchorOffset!, focus, focusOffset!);
  };
}
