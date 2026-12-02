import {
  BOOKMARK_TEXT_LENGTH,
  CONTEXT_LENGTH,
  LONG_BLOCK_LENGTH,
  TOP_OFFSET,
  collectVisibleBlocks,
  isRootElement,
  findScrollContainer,
  normalize,
  normalizedOffset,
  scrolledAncestor,
} from './dom';
import { measureReadingScroll } from './measure';
import { characterRange, findReadingAnchorSample, findTextPosition } from './sampling';
import type { CapturedReadingLocation, ReadingPositionAdapter } from './types';

/**
 * 同一文档重排前记录视口顶部附近的字符，返回重排后把该字符滚回原位的函数。
 * 长段落内调整字号时，按段落上边缘校正会跳回段首，因此优先按字符定位，取不到时退回段落。
 */
export function captureReadingPosition(
  window: Window,
  adapter?: ReadingPositionAdapter,
): (() => void) | undefined {
  const sample =
    findTextPosition(window, adapter) ??
    findReadingAnchorSample(window, TOP_OFFSET, true, undefined, adapter);
  if (!sample) return undefined;
  const { block, caret, presentation } = sample;
  const displayed = presentation?.element ?? block;
  const range = caret ? characterRange(window.document, caret) : undefined;
  const rect = displayed.getBoundingClientRect();
  const top = range?.getBoundingClientRect().top ?? presentation?.y ?? rect.top;
  const fraction = fractionInBlock(rect, top);
  const scroller =
    findScrollContainer(window, presentation?.element ?? caret?.node.parentElement ?? block) ??
    window;
  return () => {
    if (!block.isConnected) return;
    const visible =
      presentation && displayed.getClientRects().length
        ? displayed
        : (adapter?.displayedOf(block) ?? block);
    // 原字符随排版移动时精确对齐。模式切换或异步译文替换了字符时，沿用段内相对位置。
    const charRect =
      range && !range.collapsed && visible === displayed
        ? range.getBoundingClientRect()
        : undefined;
    const visibleRect = visible.getBoundingClientRect();
    const nextTop = charRect?.height
      ? charRect.top
      : visibleRect.top + fraction * visibleRect.height;
    scroller.scrollBy({ top: nextTop - top, behavior: 'instant' });
  };
}

function fractionInBlock(rect: DOMRect, y: number): number {
  return rect.height ? Math.min(1, Math.max(0, (y - rect.top) / rect.height)) : 0;
}

function estimateSourceOffset(window: Window, element: Element, y: number, length: number): number {
  const rect = element.getBoundingClientRect();
  // 命中译文首行时沿用原文段首，一行短译文也能对应到完整长段落的开头。
  if (y - rect.top < Number.parseFloat(window.getComputedStyle(element).lineHeight)) return 0;
  return Math.floor(fractionInBlock(rect, y) * length);
}

/**
 * 采集当前视口顶部附近的正文锚点（跳过固定/吸顶页头）；
 * `preferredScroller` 为内层容器时在其可见区采样，为 `null` 时显式按根文档采样（不被短内层框劫持）。
 */
export function captureReadingLocation(
  window: Window,
  topInset = TOP_OFFSET,
  preferredScroller?: Element | null,
  adapter?: ReadingPositionAdapter,
): CapturedReadingLocation | undefined {
  const scroller =
    preferredScroller && preferredScroller.isConnected && !isRootElement(window, preferredScroller)
      ? preferredScroller
      : undefined;
  const sample = findReadingAnchorSample(
    window,
    Math.max(TOP_OFFSET, topInset),
    false,
    scroller,
    adapter,
  );
  const activeScroller =
    preferredScroller === null
      ? undefined
      : (scroller ??
        (sample ? scrolledAncestor(sample.presentation?.element ?? sample.block) : undefined));
  const metrics = measureReadingScroll(window, activeScroller);

  let text = '';
  let before = '';
  let after = '';

  if (sample) {
    const { block, caret, presentation } = sample;
    const blockText = normalize(block.textContent);
    // 评论单元格常把作者、时间和正文放在一起。优先保留命中文字节点内的片段。
    const lineText =
      caret?.node.nodeType === Node.TEXT_NODE
        ? normalize(caret.node.textContent?.slice(caret.offset))
        : '';
    if (
      caret &&
      !block.matches('p, li, pre') &&
      block.childElementCount &&
      lineText.length >= 12 &&
      !blockText.startsWith(lineText)
    ) {
      const offset = normalizedOffset(block, caret.node, caret.offset);
      text = lineText.slice(0, BOOKMARK_TEXT_LENGTH).trim();
      before = blockText.slice(Math.max(0, offset - CONTEXT_LENGTH), offset).trim();
      after = blockText.slice(offset + text.length, offset + text.length + CONTEXT_LENGTH).trim();
    } else if (
      (blockText.length > LONG_BLOCK_LENGTH ||
        (presentation?.element ?? block).getBoundingClientRect().height >
          metrics.viewportHeight / 2) &&
      (presentation || (caret && block.contains(caret.node)))
    ) {
      const offset = presentation
        ? estimateSourceOffset(window, presentation.element, presentation.y, blockText.length)
        : normalizedOffset(block, caret!.node, caret!.offset);
      const start = adjustSnippetStart(blockText, offset);
      text = blockText.slice(start, start + BOOKMARK_TEXT_LENGTH).trim();
      before = blockText.slice(Math.max(0, start - CONTEXT_LENGTH), start).trim();
      after = blockText.slice(start + text.length, start + text.length + CONTEXT_LENGTH).trim();
    } else {
      const blocks = collectVisibleBlocks(window.document, adapter);
      const blockIndex = blocks.indexOf(block);
      text = blockText.slice(0, BOOKMARK_TEXT_LENGTH).trim();
      if (blockIndex > 0) {
        before = normalize(blocks[blockIndex - 1]?.textContent)
          .slice(-CONTEXT_LENGTH)
          .trim();
      }
      if (blockIndex >= 0 && blockIndex + 1 < blocks.length) {
        after = normalize(blocks[blockIndex + 1]?.textContent)
          .slice(0, CONTEXT_LENGTH)
          .trim();
      }
    }
  }

  return {
    anchor: { text, before, after, ratio: metrics.ratio },
    isShort: metrics.isShort,
    scrollTop: metrics.scrollTop,
  };
}

function adjustSnippetStart(text: string, offset: number): number {
  // 段尾只保留匹配所需的最少字符，避免为了凑满 64 字退回到图片上方。
  const lastStart = Math.max(0, text.length - 4);
  const clamped = Math.min(Math.max(0, offset), lastStart);
  if (clamped === 0) return 0;
  const prevSpace = text.lastIndexOf(' ', clamped);
  if (prevSpace > clamped - 12 && prevSpace >= 0 && prevSpace < lastStart) return prevSpace + 1;
  return clamped;
}
