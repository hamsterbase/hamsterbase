import {
  LONG_BLOCK_LENGTH,
  TOP_OFFSET,
  collectVisibleBlocks,
  findScrollContainer,
  isRootElement,
  normalize,
  normalizedOffset,
  readingBlock,
} from './dom';
import { measureReadingScroll } from './measure';
import { avoidOverlays, findLeadIn } from './placement';
import type {
  ReadingAnchor,
  ReadingPositionAdapter,
  ReadingScrollMetrics,
  RestoreReadingLocationOptions,
  RestoreReadingLocationResult,
} from './types';

interface SnippetPosition {
  readonly range?: Range;
  /** 两种正文的字符没有一一对应关系，用段内比例定位替代块。 */
  readonly fraction?: number;
}

interface BlockMatch extends SnippetPosition {
  readonly block: Element;
}

/**
 * 按文本上下文锚点恢复阅读位置（带同单位 ratio 消歧，兼容内层滚动容器）；
 * `skipIfShort` 仅用于冷打开恢复，模式切换时应设为 false 以保留短文位置。
 */
export function restoreReadingLocation(
  window: Window,
  anchor: ReadingAnchor,
  options?: RestoreReadingLocationOptions,
): RestoreReadingLocationResult {
  const topOffset = Math.max(TOP_OFFSET, options?.topOffset ?? TOP_OFFSET);
  const rootMetrics = measureReadingScroll(window);
  const query = normalize(anchor.text);
  const adapter = options?.adapter;

  if (query.length >= 4) {
    const match =
      findBestMatchingBlock(window, rootMetrics, query, anchor, adapter) ??
      findSplitText(window.document, query, adapter);
    if (match) {
      const displayed = adapter?.displayedOf(match.block);
      const block = displayed ?? match.block;
      const blockScroller = findScrollContainer(window, block);
      const blockMetrics = measureReadingScroll(window, blockScroller);
      const targetRange = match.range;
      let scroller =
        targetRange || match.fraction !== undefined
          ? blockScroller
          : findScrollContainer(window, block.parentElement);
      let targetMetrics =
        scroller === blockScroller ? blockMetrics : measureReadingScroll(window, scroller);
      if (options?.skipIfShort) {
        while (scroller && targetMetrics.isShort) {
          scroller = findScrollContainer(window, scroller.parentElement);
          targetMetrics = measureReadingScroll(window, scroller);
        }
        if (targetMetrics.isShort) return { matched: 'none', scroller };
      }

      // 整块匹配时连同前面被跳过的短内容一起对齐；按字符定位时只对齐该字符。
      const alignTarget =
        displayed ?? targetRange ?? findLeadIn(window, block, scroller, adapter) ?? block;
      const targetRect = alignTarget.getBoundingClientRect();
      const targetTop = targetRect.top + (match.fraction ?? 0) * targetRect.height;
      if (scroller && !isRootElement(window, scroller)) {
        const scrollerTop = scroller.getBoundingClientRect().top;
        const nextScroll = Math.max(0, scroller.scrollTop + (targetTop - scrollerTop) - topOffset);
        scroller.scrollTo({ top: nextScroll, behavior: 'instant' });
        // 双层滚动（如长文或内层正文面板中的限高代码框）时，同步把该内层容器带入可滚动祖先视口。
        const outerScroller = findScrollContainer(window, scroller.parentElement);
        const outerMetrics = measureReadingScroll(window, outerScroller);
        if (outerMetrics.maxScroll > 0) {
          const outerTop =
            outerScroller && !isRootElement(window, outerScroller)
              ? outerScroller.getBoundingClientRect().top
              : 0;
          const boxTop = scroller.getBoundingClientRect().top - outerTop;
          if (boxTop < topOffset || boxTop > outerMetrics.viewportHeight * 0.6) {
            const nextOuter = Math.max(0, outerMetrics.scrollTop + boxTop - topOffset);
            if (outerScroller && !isRootElement(window, outerScroller)) {
              outerScroller.scrollTo({ top: nextOuter, behavior: 'instant' });
            } else {
              window.scrollTo({ top: nextOuter, behavior: 'instant' });
            }
          }
        }
      } else {
        const nextScroll = Math.max(0, targetMetrics.scrollTop + targetTop - topOffset);
        window.scrollTo({ top: nextScroll, behavior: 'instant' });
      }
      avoidOverlays(window, alignTarget, scroller, topOffset, match.fraction);
      return { matched: 'text', scroller };
    }
  }

  if (options?.allowRatioFallback && anchor.ratio > 0.02) {
    const candidate = options.fallbackScroller;
    const scroller =
      candidate?.isConnected &&
      candidate.ownerDocument === window.document &&
      !isRootElement(window, candidate)
        ? candidate
        : undefined;
    const metrics = scroller ? measureReadingScroll(window, scroller) : rootMetrics;
    if (metrics.maxScroll > 0 && (!options.skipIfShort || !metrics.isShort)) {
      const top = Math.round(metrics.maxScroll * Math.min(1, anchor.ratio));
      (scroller ?? window).scrollTo({ top, behavior: 'instant' });
      return scroller ? { matched: 'ratio', scroller } : { matched: 'ratio' };
    }
  }

  return { matched: 'none' };
}

function findBestMatchingBlock(
  window: Window,
  rootMetrics: ReadingScrollMetrics,
  query: string,
  anchor: ReadingAnchor,
  adapter?: ReadingPositionAdapter,
): BlockMatch | undefined {
  const blocks = collectVisibleBlocks(window.document, adapter);
  if (!blocks.length) return undefined;
  const normalizedTexts = blocks.map((block) => normalize(block.textContent));
  const beforeQuery = normalize(anchor.before).slice(-16);
  const afterQuery = normalize(anchor.after).slice(0, 16);
  const queries = query.length > 24 ? [query, query.slice(0, 24)] : [query];

  for (const candidateQuery of queries) {
    let best: (BlockMatch & { readonly score: number }) | undefined;
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index]!;
      const text = normalizedTexts[index]!;
      const matchIndex = text.indexOf(candidateQuery);
      if (matchIndex === -1) continue;
      let score = matchIndex === 0 ? 4 : 2;
      if (beforeQuery.length >= 4) {
        const beforeCandidate =
          matchIndex > 0
            ? text.slice(Math.max(0, matchIndex - 32), matchIndex)
            : (normalizedTexts[index - 1] ?? '');
        if (beforeCandidate.includes(beforeQuery)) score += 3;
      }
      if (afterQuery.length >= 4) {
        const afterStart = matchIndex + candidateQuery.length;
        const afterCandidate =
          afterStart < text.length
            ? text.slice(afterStart, afterStart + 32)
            : (normalizedTexts[index + 1] ?? '');
        if (afterCandidate.includes(afterQuery)) score += 3;
      }
      const displayed = adapter?.displayedOf(block);
      const layoutBlock = displayed ?? block;
      const candidateRatio = blockScrollRatio(window, layoutBlock, rootMetrics);
      score += 2 * (1 - Math.min(1, Math.abs(candidateRatio - anchor.ratio)));
      if (!best || score > best.score) {
        let snippet: SnippetPosition | undefined;
        if (
          text.length > LONG_BLOCK_LENGTH ||
          matchIndex > 0 ||
          layoutBlock.getBoundingClientRect().height > rootMetrics.viewportHeight / 2
        ) {
          const scroller = findScrollContainer(window, layoutBlock);
          snippet = findSnippetInBlock(
            window,
            block,
            candidateQuery,
            anchor,
            scroller,
            measureReadingScroll(window, scroller),
            displayed,
          );
          if (!snippet) continue;
        }
        best = { block, score, ...snippet };
      }
    }
    if (best) return best;
  }
  return undefined;
}

/** 两种排版可能在锚点中间拆段。完整句段唯一时，用首字符定位。 */
function findSplitText(
  document: Document,
  query: string,
  adapter?: ReadingPositionAdapter,
): BlockMatch | undefined {
  const needle = query.replace(/\s+/g, '');
  if (needle.length < 8) return undefined;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const pieces: string[] = [];
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (
      !element ||
      adapter?.sourceOf(element) ||
      element.closest('script, style, noscript, template') ||
      (!element.getClientRects().length &&
        !adapter?.displayedOf(readingBlock(element))?.getClientRects().length)
    )
      continue;
    const text = node.textContent?.replace(/\s+/g, '');
    if (!text) continue;
    pieces.push(text);
    nodes.push(node as Text);
  }
  const text = pieces.join('');
  let offset = text.indexOf(needle);
  if (offset < 0 || text.indexOf(needle, offset + 1) >= 0) return undefined;
  for (const [index, piece] of pieces.entries()) {
    if (offset >= piece.length) {
      offset -= piece.length;
      continue;
    }
    const node = nodes[index]!;
    for (let pos = 0; pos < node.length; pos++) {
      if (/\s/.test(node.data[pos]!)) continue;
      if (offset-- > 0) continue;
      const block = readingBlock(node.parentElement!);
      if (adapter?.displayedOf(block)) {
        return {
          block,
          fraction: normalizedOffset(block, node, pos) / normalize(block.textContent).length,
        };
      }
      const range = document.createRange();
      range.setStart(node, pos);
      range.setEnd(node, pos + 1);
      if (!range.getBoundingClientRect().height) return undefined;
      return { block, range };
    }
  }
  return undefined;
}

/** 计算候选块顶部对应的滚动比例（按候选块自身所在的滚动容器换算，与 anchor.ratio 同单位）。 */
function blockScrollRatio(
  window: Window,
  block: Element,
  rootMetrics: ReadingScrollMetrics,
): number {
  const scroller = findScrollContainer(window, block.parentElement);
  const metrics = scroller ? measureReadingScroll(window, scroller) : rootMetrics;
  if (metrics.maxScroll <= 0) return 0;
  const scrollerTop =
    scroller && !isRootElement(window, scroller) ? scroller.getBoundingClientRect().top : 0;
  const contentTop = block.getBoundingClientRect().top - scrollerTop + metrics.scrollTop;
  return Math.min(1, Math.max(0, (contentTop - TOP_OFFSET) / metrics.maxScroll));
}

/** 在超长块内找到目标文本对应的字符 Range（带上下文与块内换算比例消歧）。 */
function findSnippetInBlock(
  window: Window,
  block: Element,
  query: string,
  anchor: ReadingAnchor,
  scroller: Element | undefined,
  metrics: ReadingScrollMetrics,
  displayed?: Element,
): SnippetPosition | undefined {
  const compactQuery = query.replace(/\s+/g, '');
  if (compactQuery.length < 4) return undefined;

  const walker = window.document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let compact = '';
  const nodes: { node: Text; start: number; end: number }[] = [];
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    const textNode = current as Text;
    const value = (textNode.textContent ?? '').replace(/\s+/g, '');
    if (!value) continue;
    const start = compact.length;
    compact += value;
    nodes.push({ node: textNode, start, end: compact.length });
  }

  // 将整篇滚动比例换算到当前块内的相对位置（0..1），与字符偏移比例同单位比较。
  let expectedBlockRatio = anchor.ratio;
  const layoutBlock = displayed ?? block;
  if (scroller !== layoutBlock) {
    const scrollerTop =
      scroller && !isRootElement(window, scroller) ? scroller.getBoundingClientRect().top : 0;
    const blockRect = layoutBlock.getBoundingClientRect();
    const blockTop = blockRect.top - scrollerTop + metrics.scrollTop;
    const expectedY = anchor.ratio * metrics.maxScroll + TOP_OFFSET;
    expectedBlockRatio =
      blockRect.height > 0
        ? Math.min(1, Math.max(0, (expectedY - blockTop) / blockRect.height))
        : 0;
  }

  const needles =
    compactQuery.length > 24 ? [compactQuery, compactQuery.slice(0, 24)] : [compactQuery];
  const beforeCompact = normalize(anchor.before).replace(/\s+/g, '').slice(-16);
  const afterCompact = normalize(anchor.after).replace(/\s+/g, '').slice(0, 16);

  let bestIndex = -1;
  let bestScore = -Infinity;
  for (const needle of needles) {
    let from = 0;
    while (from <= compact.length - needle.length) {
      const idx = compact.indexOf(needle, from);
      if (idx === -1) break;
      let score = 0;
      if (beforeCompact.length >= 4) {
        const beforeSlice = compact.slice(Math.max(0, idx - beforeCompact.length), idx);
        if (beforeSlice.endsWith(beforeCompact)) score += 4;
      }
      if (afterCompact.length >= 4) {
        const afterStart = idx + needle.length;
        const afterSlice = compact.slice(afterStart, afterStart + afterCompact.length);
        if (afterSlice.startsWith(afterCompact)) score += 4;
      }
      const posRatio = compact.length > 0 ? idx / compact.length : 0;
      score += 2 * (1 - Math.abs(posRatio - expectedBlockRatio));
      if (score > bestScore) {
        bestScore = score;
        bestIndex = idx;
      }
      from = idx + 1;
    }
    if (bestIndex !== -1) break;
  }
  if (bestIndex === -1) return undefined;
  const entry = nodes.find((item) => bestIndex >= item.start && bestIndex < item.end);
  if (!entry) return undefined;

  const raw = entry.node.textContent ?? '';
  const targetNonSpace = bestIndex - entry.start;
  let nonSpace = 0;
  let offset = 0;
  for (let index = 0; index < raw.length; index += 1) {
    if (!/\s/.test(raw[index]!)) {
      if (nonSpace === targetNonSpace) {
        offset = index;
        break;
      }
      nonSpace += 1;
    }
  }
  if (displayed) {
    return {
      fraction: normalizedOffset(block, entry.node, offset) / normalize(block.textContent).length,
    };
  }
  const range = window.document.createRange();
  range.setStart(entry.node, offset);
  range.setEnd(entry.node, Math.min(raw.length, offset + 1));
  const rect = range.getBoundingClientRect();
  return rect.height > 0 || rect.width > 0 ? { range } : undefined;
}
