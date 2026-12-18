import type { LocatorRange, SourcePoint } from '../types.js';
import type { IndexedShard } from '../core/adapter.js';
import { locator } from '../core/adapter.js';
import { sectionBounds } from './paragraphs.js';

// PDF clips include cropping and zoom, but exclude the bilingual side panel.
export function visibleRect(el: Element, viewport: DOMRect) {
  const r = el.getBoundingClientRect();
  const left = Math.max(r.left, viewport.left);
  const top = Math.max(r.top, viewport.top);
  const right = Math.min(r.right, viewport.right);
  const bottom = Math.min(r.bottom, viewport.bottom);
  if (right > left && bottom > top)
    return new DOMRect(left, top, right - left, bottom - top);
}

export function placeLayer(layer: HTMLElement, rect: DOMRect) {
  Object.assign(layer.style, {
    left: rect.left + 'px',
    top: rect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
  });
}

export function visibleIn(viewport: DOMRect) {
  return (r: DOMRect) =>
    r.width > 0 &&
    r.height > 0 &&
    r.left < viewport.right &&
    r.right > viewport.left &&
    r.top < viewport.bottom &&
    r.bottom > viewport.top;
}

// Mounted neighbours may be off screen. In a column layout a paragraph can
// also span several columns, so check individual text fragments in DOM order.
export function visibleRange(
  port: HTMLElement,
  pages: HTMLElement,
  shards: readonly IndexedShard[]
): LocatorRange | undefined {
  const visible = visibleIn(port.getBoundingClientRect());
  const range = pages.ownerDocument.createRange();
  let first: SourcePoint | undefined, last: SourcePoint | undefined;
  for (const el of pages.querySelectorAll<HTMLElement>('article[data-shard]')) {
    if (!visible(sectionBounds(el))) continue;
    const source = shards.find((s) => s.id === el.dataset.shard)?.start;
    if (!source) continue;
    if (source.kind === 'page') {
      first ??= source;
      last = { ...source, char: Number.MAX_SAFE_INTEGER };
      continue;
    }
    const walker = pages.ownerDocument.createTreeWalker(el, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      if (!Array.from(range.getClientRects()).some(visible)) continue;
      const block = node.parentElement?.closest<HTMLElement>('[data-hb-o]');
      const point = {
        ...source,
        offset: Number(block?.dataset.hbO ?? source.offset),
      };
      first ??= point;
      // The range is consumed at paragraph granularity, including the last block.
      last = { ...point, char: 1 };
    }
  }
  if (first && last) return { start: locator(first), end: locator(last) };
}
