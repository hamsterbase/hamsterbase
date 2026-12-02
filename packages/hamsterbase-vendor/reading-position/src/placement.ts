import { BLOCKS, fixedOrStickyAncestor, hasEnoughLetters, isRootElement, normalize } from './dom';
import type { ReadingPositionAdapter } from './types';

/** 前导短内容最多占可见区的比例，避免把锚点推得太靠下。 */
const LEAD_IN_RATIO = 0.25;
/** 只避让页头式的固定/吸顶条，过高的（如全屏遮罩）不处理。 */
const OVERLAY_MAX_RATIO = 0.4;
const MAX_LEAD_IN_NODES = 40;
const MAX_OVERLAY_PASSES = 3;

type Target = Element | Range;

/**
 * 锚点块前紧挨着的短内容（小标题、短回复、作者行）在采集时会被跳过、改取下方的正文，
 * 恢复时把它们一并显示在锚点上方。遇到第一个足够长的正文块或超出可见区的 1/4 时停止。
 */
export function findLeadIn(
  window: Window,
  block: Element,
  scroller: Element | undefined,
  adapter?: ReadingPositionAdapter,
): Element | undefined {
  const doc = window.document;
  const inner = scroller && !isRootElement(window, scroller) ? scroller : undefined;
  const limit = (inner ? inner.clientHeight : window.innerHeight) * LEAD_IN_RATIO;
  const blockTop = block.getBoundingClientRect().top;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  walker.currentNode = block;
  let lead: Element | undefined;
  for (let index = 0; index < MAX_LEAD_IN_NODES; index += 1) {
    const node = walker.previousNode();
    if (!node) break;
    const element = node.parentElement;
    if (!element || !normalize(node.textContent)) continue;
    if (element.closest('script, style, noscript, template')) continue;
    if (inner && !inner.contains(element)) break;
    const container = element.closest(BLOCKS);
    const unit = container && !container.contains(block) ? container : element;
    const displayed = adapter?.displayedOf(unit);
    const visible = displayed ?? element;
    if (!visible.getClientRects().length || fixedOrStickyAncestor(window, visible)) continue;
    const distance = blockTop - visible.getBoundingClientRect().top;
    if (distance < 0) continue;
    if (distance > limit) break;
    if (hasEnoughLetters(normalize(unit.textContent))) break;
    const visibleUnit = displayed ?? unit;
    const unitDistance = blockTop - visibleUnit.getBoundingClientRect().top;
    if (unitDistance >= 0 && unitDistance <= limit) lead = visibleUnit;
  }
  return lead;
}

/** 恢复后目标若被固定/吸顶的页头盖住，把它挪到最下方那条页头之下，并保留同样的顶部留白。 */
export function avoidOverlays(
  window: Window,
  target: Target,
  scroller: Element | undefined,
  topOffset: number,
  fraction = 0,
): void {
  const inner = scroller && !isRootElement(window, scroller) ? scroller : undefined;
  for (let pass = 0; pass < MAX_OVERLAY_PASSES; pass += 1) {
    const rect = target.getBoundingClientRect();
    const top = rect.top + rect.height * fraction;
    const overlay = coveringOverlay(window, target, rect, top);
    if (!overlay) return;
    const shift = overlay.getBoundingClientRect().bottom + topOffset - top;
    if (shift <= 0) return;
    if (inner) inner.scrollBy({ top: -shift, behavior: 'instant' });
    else window.scrollBy({ top: -shift, behavior: 'instant' });
  }
}

function coveringOverlay(
  window: Window,
  target: Target,
  rect: DOMRect,
  top: number,
): Element | undefined {
  const y = top + Math.min(4, rect.height / 2);
  if (y < 0 || y >= window.innerHeight) return undefined;
  const node = 'startContainer' in target ? target.startContainer : target;
  for (const x of [rect.left + Math.min(8, rect.width / 2), rect.left + rect.width / 2]) {
    if (x < 0 || x >= window.innerWidth) continue;
    const hit = window.document.elementFromPoint(x, y);
    if (!hit || hit.contains(node) || node.contains(hit)) continue;
    const overlay = fixedOrStickyAncestor(window, hit);
    if (!overlay || overlay.contains(node)) continue;
    const box = overlay.getBoundingClientRect();
    if (box.top <= y && box.height < window.innerHeight * OVERLAY_MAX_RATIO) return overlay;
  }
  return undefined;
}
