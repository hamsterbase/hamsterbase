import type { ReadingPositionAdapter } from './types';

/** 跨端书签锚点文字长度：保留更完整的语义句段以降低跨模式误匹配。 */
export const BOOKMARK_TEXT_LENGTH = 64;
/** 锚点前后上下文长度，用于消除重复短句歧义。 */
export const CONTEXT_LENGTH = 32;
/** 超过此长度的单个块（如未分段长文或大代码块）按视口首行字符偏移提取句段。 */
export const LONG_BLOCK_LENGTH = 400;
/** 恢复位置时在目标段落上方保留的距离（兼顾上文语境与首行对齐）。 */
export const TOP_OFFSET = 24;
export const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, td, th, dd, dt';

/** 作为正文锚点至少需要的字母与汉字数；时间、楼层、版本号这类元信息行不足此数。 */
export const MIN_ANCHOR_LETTERS = 8;

export function normalize(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

export function normalizedOffset(block: Element, node: Node, offset: number): number {
  const prefix = block.ownerDocument.createRange();
  prefix.setStart(block, 0);
  prefix.setEnd(node, offset);
  return normalize(prefix.toString()).length;
}

/** 足够作为正文锚点：按字母与汉字计数，数字和标点不计入。 */
export function hasEnoughLetters(text: string): boolean {
  return (text.match(/\p{L}/gu)?.length ?? 0) >= MIN_ANCHOR_LETTERS;
}

export function isRootElement(window: Window, element: Element): boolean {
  const doc = window.document;
  return (
    element === doc.scrollingElement || element === doc.documentElement || element === doc.body
  );
}

export function findScrollContainer(window: Window, start: Element | null): Element | undefined {
  for (let current = start; current; current = current.parentElement) {
    if (isRootElement(window, current)) return undefined;
    if (current.scrollHeight <= current.clientHeight + 2) continue;
    const overflowY = window.getComputedStyle(current).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || current.scrollTop > 0) return current;
  }
  return undefined;
}

/** 元素自身或祖先中最近的固定/吸顶元素（到 `stopAt` 为止，不含 body 与根元素）。 */
export function fixedOrStickyAncestor(
  window: Window,
  element: Element,
  stopAt?: Element,
): Element | undefined {
  const doc = window.document;
  for (
    let current: Element | null = element;
    current && current !== stopAt && current !== doc.body && current !== doc.documentElement;
    current = current.parentElement
  ) {
    const position = window.getComputedStyle(current).position;
    if (position === 'fixed' || position === 'sticky') return current;
  }
  return undefined;
}

export function scrolledAncestor(element: Element): Element | undefined {
  for (let current: Element | null = element; current; current = current.parentElement) {
    if (current.scrollTop > 0) return current;
  }
  return undefined;
}

export function caretAtPoint(
  document: Document,
  x: number,
  y: number,
  shadow?: ShadowRoot | null,
): { readonly node: Node; readonly offset: number } | undefined {
  if (document.caretPositionFromPoint) {
    const position = document.caretPositionFromPoint(
      x,
      y,
      shadow ? { shadowRoots: [shadow] } : undefined,
    );
    if (position?.offsetNode) return { node: position.offsetNode, offset: position.offset };
  }
  if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(x, y);
    if (range) return { node: range.startContainer, offset: range.startOffset };
  }
  return undefined;
}

/** 采样和恢复使用相同的文字归属规则，保留混合容器自己的正文。 */
export function readingBlock(element: Element): Element {
  return element.closest(BLOCKS) ?? element.closest('div, section, article, main') ?? element;
}

export function collectVisibleBlocks(
  document: Document,
  adapter?: ReadingPositionAdapter,
): Element[] {
  const blocks = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (
      !element ||
      !normalize(node.textContent) ||
      element.closest('script, style, template, noscript')
    )
      continue;
    blocks.add(adapter?.sourceOf(element) ?? readingBlock(element));
  }
  return [...blocks].filter(
    (block) =>
      (adapter?.displayedOf(block) ?? block).getClientRects().length &&
      normalize(block.textContent).length >= 4,
  );
}
