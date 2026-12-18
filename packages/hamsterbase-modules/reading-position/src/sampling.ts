import {
  readingBlock,
  LONG_BLOCK_LENGTH,
  TOP_OFFSET,
  caretAtPoint,
  fixedOrStickyAncestor,
  hasEnoughLetters,
  normalize,
  scrolledAncestor,
} from './dom';
import type { ReadingPositionAdapter } from './types';

type Caret = { readonly node: Node; readonly offset: number };
/** 链接与按钮文字占比超过此值的短块视为操作栏（如“回复 赞 举报”），不作为正文锚点。 */
const LINK_DENSITY = 0.6;
const LINK_DENSE_MAX_LENGTH = 80;
const PARAGRAPH_BLOCKS = 'p, li, td, th, blockquote, div, section, article';

export interface ReadingAnchorSample {
  readonly block: Element;
  readonly caret?: Caret;
  /** 命中替代块时记录其可见位置，原文与替代文本的字符偏移不能混用。 */
  readonly presentation?: { readonly element: Element; readonly y: number };
}

/** 视口顶部附近可见正文的单个字符，浏览器无法命中替代块内部文字时保留块内位置。 */
export function findTextPosition(
  window: Window,
  adapter?: ReadingPositionAdapter,
): ReadingAnchorSample | undefined {
  const document = window.document;
  for (const { x, y, hit } of samplePoints(window, TOP_OFFSET, true)) {
    if (fixedOrStickyAncestor(window, hit)) continue;
    const source = adapter?.sourceOf(hit);
    const shadow = source ? hit.shadowRoot : undefined;
    const caret = caretAtPoint(document, x, y, shadow);
    const visibleCaret =
      caret &&
      (hit.contains(caret.node) || shadow?.contains(caret.node)) &&
      isAtSamplePoint(document, caret, x, y) &&
      !fixedOrStickyAncestor(window, caret.node.parentElement!);
    if (source)
      return {
        block: source,
        presentation: { element: hit, y },
        caret: visibleCaret ? caret : undefined,
      };
    if (visibleCaret) return { block: readingBlock(caret.node.parentElement!), caret };
  }
  return undefined;
}

/**
 * 从视口（或内层滚动容器可见区）顶部向下采样，找到第一个不属于固定页头、导航和操作栏的正文块。
 * 固定/吸顶与导航按文字所在元素判断：目录等容器里只有链接时，所属块会越过它们落到整个布局容器上。
 */
export function findReadingAnchorSample(
  window: Window,
  topInset: number,
  requireScrolled: boolean,
  preferredScroller?: Element,
  adapter?: ReadingPositionAdapter,
): ReadingAnchorSample | undefined {
  const startY = preferredScroller
    ? Math.max(topInset, Math.round(preferredScroller.getBoundingClientRect().top) + TOP_OFFSET)
    : topInset;
  const overlay = window.document.elementFromPoint(window.innerWidth / 2, startY);
  const header = overlay && fixedOrStickyAncestor(window, overlay, preferredScroller);
  const bottom = header?.getBoundingClientRect().bottom ?? startY;
  const firstLine = bottom > startY && bottom < window.innerHeight / 2 ? bottom : startY;
  for (let y = firstLine + 6; y <= firstLine + 38; y += 8) {
    const topLine = findTopParagraphLine(
      window,
      y,
      requireScrolled,
      preferredScroller,
      firstLine > startY ? firstLine : 0,
      adapter,
    );
    if (topLine) return topLine;
  }
  let fallback: ReadingAnchorSample | undefined;
  for (const { x, y, hit } of samplePoints(window, startY, requireScrolled, preferredScroller)) {
    const source = adapter?.sourceOf(hit);
    if (source) {
      const presented = samplePresentation(window, hit, source, y, preferredScroller);
      if (presented && hasEnoughLetters(source.textContent ?? '')) return presented;
      fallback ??= presented;
      continue;
    }
    const caret = caretAtPoint(window.document, x, y);
    const node = caret?.node;
    const element = node?.parentElement;
    if (!node || !element || !hit.contains(node)) continue;
    const block = readingBlock(element);
    if (!isAtSamplePoint(window.document, caret!, x, y)) continue;
    if (fixedOrStickyAncestor(window, element, preferredScroller)) continue;
    const text = normalize(block.textContent);
    if (text.length < 4) continue;
    const isChrome = Boolean(element.closest('nav, header, footer')) || isLinkDense(block, text);
    if (hasEnoughLetters(text) && !isChrome) {
      return { block, caret: lineStartCaret(window, block, text, caret!, y, preferredScroller) };
    }
    if (!fallback && !isChrome) fallback = { block, caret };
  }
  if (fallback || requireScrolled) return fallback;

  // 窄栏和稀疏布局的文字可能位于采样网格之间。用实际字形的位置补查，
  // 并通过命中测试排除遮挡或裁剪区域。
  const bounds = preferredScroller?.getBoundingClientRect();
  let nearest: ReadingAnchorSample | undefined;
  let nearestY = Math.min(bounds?.bottom ?? window.innerHeight, window.innerHeight);
  const walker = window.document.createTreeWalker(
    preferredScroller ?? window.document.body,
    NodeFilter.SHOW_TEXT,
  );
  const range = window.document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (
      !parent ||
      !normalize(node.textContent) ||
      parent.closest('nav, header, footer, script, style, noscript')
    )
      continue;
    const block = adapter?.sourceOf(parent) ?? readingBlock(parent);
    const displayed = adapter?.displayedOf(block);
    const box = (displayed ?? parent).getBoundingClientRect();
    if (box.bottom < startY || box.top >= nearestY) continue;
    const text = normalize(block.textContent);
    if (
      text.length < 4 ||
      isLinkDense(block, text) ||
      fixedOrStickyAncestor(window, parent, preferredScroller)
    )
      continue;
    range.selectNodeContents(node);
    for (const rect of displayed ? displayed.getClientRects() : range.getClientRects()) {
      const y = Math.max(startY, rect.top + (displayed ? 1 : rect.height / 2));
      if (y >= nearestY || y >= rect.bottom || rect.width < 1) continue;
      const x = Math.max(0, bounds?.left ?? 0, rect.left) + 1;
      if (x >= Math.min(window.innerWidth, bounds?.right ?? window.innerWidth, rect.right))
        continue;
      const hit = window.document.elementFromPoint(x, y);
      const source = hit && adapter?.sourceOf(hit);
      if (hit && source) {
        const presented = samplePresentation(window, hit, source, y, preferredScroller);
        if (!presented) continue;
        nearest = presented;
        nearestY = y;
        break;
      }
      if (!hit?.contains(node)) continue;
      const caret = caretAtPoint(window.document, x, y);
      if (caret?.node !== node) continue;
      nearest = { block, caret };
      nearestY = y;
      break;
    }
  }
  return nearest;
}

function samplePresentation(
  window: Window,
  hit: Element,
  block: Element,
  y: number,
  scroller?: Element,
): ReadingAnchorSample | undefined {
  if (
    hit.closest('nav, header, footer, aside, [role="navigation"], [role="complementary"]') ||
    fixedOrStickyAncestor(window, hit, scroller)
  )
    return undefined;
  const text = normalize(block.textContent);
  if (text.length < 4 || isLinkDense(block, text)) return undefined;
  return { block, presentation: { element: hit, y } };
}

// 段尾、短行和缩进列表常落在固定采样点之间。先检查顶部实际命中的正文段落，
// 用字形的真实位置确认可见，再取这一行的起始字符。
function findTopParagraphLine(
  window: Window,
  y: number,
  requireScrolled: boolean,
  preferredScroller?: Element,
  minTop = 0,
  adapter?: ReadingPositionAdapter,
): ReadingAnchorSample | undefined {
  const seen = new Set<Element>();
  const bounds = preferredScroller?.getBoundingClientRect();

  const left = Math.max(0, bounds?.left ?? 0);
  const right = Math.min(window.innerWidth, bounds?.right ?? window.innerWidth);
  for (let x = left + 1; x < right; x += 32) {
    const hit = window.document.elementFromPoint(x, y);
    if (
      !hit ||
      (preferredScroller && !preferredScroller.contains(hit)) ||
      (requireScrolled && !scrolledAncestor(hit))
    )
      continue;
    const source = adapter?.sourceOf(hit);
    if (source) {
      if (hasEnoughLetters(source.textContent ?? '')) {
        const presented = samplePresentation(window, hit, source, y, preferredScroller);
        if (presented) return presented;
      }
      continue;
    }
    const block = hit.closest(PARAGRAPH_BLOCKS);
    if (!block || seen.has(block)) continue;
    // 混合容器可能包着整篇文章，只检查采样点附近的文字节点。
    const nested =
      !block.matches('p, li') && block.querySelector('p, li, td, th, div, section, article');
    const pointNode = nested ? caretAtPoint(window.document, x, y)?.node : undefined;
    if (nested && (!pointNode || pointNode.nodeType !== Node.TEXT_NODE || !hit.contains(pointNode)))
      continue;
    if (!nested) seen.add(block);
    if (
      hit.closest('nav, header, footer, aside, [role="navigation"], [role="complementary"]') ||
      fixedOrStickyAncestor(window, block, preferredScroller)
    )
      continue;
    const text = normalize(pointNode ? pointNode.textContent : block.textContent);
    if (!hasEnoughLetters(text)) continue;
    if (
      !nested &&
      isLinkDense(block, text) &&
      !Array.from(block.querySelectorAll('a')).some((link) =>
        hasEnoughLetters(normalize(link.textContent)),
      )
    )
      continue;
    const walker = window.document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const range = window.document.createRange();
    for (
      let node = pointNode ?? walker.nextNode();
      node;
      node = pointNode ? null : walker.nextNode()
    ) {
      if (!normalize(node.textContent)) continue;
      range.selectNodeContents(node);
      const lines = range.getClientRects();
      for (let index = 0; index < lines.length; index++) {
        const rect = lines[index]!;
        // 段尾只剩少量字形时跳过；首行保留，下面的命中测试验证其中心可见。
        if (
          (index > 0 && rect.top + rect.height / 3 < minTop) ||
          rect.bottom <= y ||
          rect.top > y ||
          rect.width < 1
        )
          continue;
        const x = Math.max(left, rect.left) + 0.5;
        const midY = rect.top + rect.height / 2;
        if (!window.document.elementFromPoint(x, midY)?.contains(node)) continue;
        const caret = caretAtPoint(window.document, x, midY);
        if (
          caret?.node === node &&
          !fixedOrStickyAncestor(window, node.parentElement!, preferredScroller)
        )
          return {
            block: node.parentElement!.closest(PARAGRAPH_BLOCKS) ?? block,
            caret,
          };
      }
    }
  }
  return undefined;
}

export function characterRange(document: Document, caret: Caret): Range {
  const range = document.createRange();
  const start = Math.min(caret.offset, caret.node.textContent!.length - 1);
  range.setStart(caret.node, start);
  range.setEnd(caret.node, start + 1);
  return range;
}

function isAtSamplePoint(document: Document, caret: Caret, x: number, y: number): boolean {
  if (caret.node.nodeType !== Node.TEXT_NODE || !caret.node.textContent?.length) return false;
  const rect = characterRange(document, caret).getBoundingClientRect();
  return (
    rect.height > 0 &&
    x >= rect.left - 4 &&
    x <= rect.right + 4 &&
    y >= rect.top - 4 &&
    y <= rect.bottom + 4
  );
}

/** 只统计字母、汉字和数字，分隔符与空白不影响占比。 */
function wordCharacters(text: string | null): number {
  return text?.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}

function isLinkDense(block: Element, text: string): boolean {
  if (text.length > LINK_DENSE_MAX_LENGTH) return false;
  if (block.closest('a, button, [role="button"]')) return true;
  let linkText = 0;
  for (const link of block.querySelectorAll('a, button, [role="button"]')) {
    linkText += wordCharacters(link.textContent);
  }
  return linkText / Math.max(1, wordCharacters(text)) > LINK_DENSITY;
}

/**
 * 超长块按字符定位时改用采样行的行首：中线处的字在更窄的版面里会换到下一行，
 * 原来那一行的开头就被推出视口顶部。
 */
function lineStartCaret(
  window: Window,
  block: Element,
  text: string,
  caret: Caret,
  y: number,
  preferredScroller?: Element,
): Caret {
  if (text.length <= LONG_BLOCK_LENGTH) return caret;
  const left = Math.max(
    block.getBoundingClientRect().left,
    preferredScroller?.getBoundingClientRect().left ?? 0,
    0,
  );
  const start = caretAtPoint(window.document, left + 1, y);
  return start &&
    start.node.nodeType === Node.TEXT_NODE &&
    block.contains(start.node) &&
    isAtSamplePoint(window.document, start, left + 1, y)
    ? start
    : caret;
}

function* samplePoints(
  window: Window,
  topInset: number,
  requireScrolled: boolean,
  preferredScroller?: Element,
): Generator<{ x: number; y: number; hit: Element }> {
  const box = preferredScroller?.getBoundingClientRect();
  const minX = box ? Math.max(0, box.left) : 0;
  const spanX = box
    ? Math.max(1, Math.min(window.innerWidth, box.right) - minX)
    : window.innerWidth;
  const maxY = box ? Math.min(window.innerHeight, box.bottom) : window.innerHeight;
  const limit = Math.min(maxY, Math.max(topInset + 240, maxY * 0.85));
  for (let y = topInset; y < limit; y += 36) {
    for (const ratio of [0.5, 0.3, 0.7, 0.15, 0.85]) {
      const x = minX + spanX * ratio;
      const hit = window.document.elementFromPoint(x, y);
      if (!hit) continue;
      if (preferredScroller && !preferredScroller.contains(hit)) continue;
      if (!requireScrolled || scrolledAncestor(hit)) yield { x, y, hit };
    }
  }
}
