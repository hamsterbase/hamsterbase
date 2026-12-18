import type { Locator, ReadingMode } from '../types.js';
import type { IndexedShard } from '../core/adapter.js';
import { offsetOf } from '../core/common.js';
import { sectionBounds } from './paragraphs.js';
import { domPoint } from './selection.js';
import type { Section } from './section.js';

export function windowRange(
  length: number,
  center: number,
  limit: number,
  mode: ReadingMode,
  pair: boolean
) {
  const radius = Math.floor((limit - 1) / 2);
  const start = pair
    ? center - (center % 2)
    : mode === 'scroll'
    ? Math.max(0, center - radius)
    : center;
  const end =
    mode === 'paginated'
      ? start + (pair ? 2 : 1)
      : pair
      ? start + 2 * Math.floor(limit / 2)
      : center + radius + 1;
  return { start, end: Math.min(length, end) };
}

/** Leave surviving articles attached, including native selections and loaded images. */
export function reconcileWindow(pages: HTMLElement, children: HTMLElement[]) {
  let next = pages.firstElementChild;
  for (const child of children) {
    if (next === child) next = child.nextElementSibling;
    else pages.insertBefore(child, next);
  }
  while (next) {
    const old = next;
    next = next.nextElementSibling;
    old.remove();
  }
}

/** Coordinates relative to the reading viewport, in the current layout. */
export function anchorInset(
  port: HTMLElement,
  section: Section,
  info: IndexedShard,
  loc: Locator
) {
  const source = loc.source,
    el = section.el;
  const view = port.getBoundingClientRect(),
    rect = sectionBounds(el);
  let x = rect.left,
    y = rect.top;
  if (source.kind === 'page') {
    const full = section.pdfPage?.getBoundingClientRect() || rect;
    if (source.x !== undefined)
      x = Math.max(
        rect.left,
        Math.min(rect.right, full.left + source.x * full.width)
      );
    if (source.y !== undefined)
      y = Math.max(
        rect.top,
        Math.min(rect.bottom, full.top + source.y * full.height)
      );
  }
  if (
    source.kind === 'page'
      ? source.char !== undefined
      : source.offset !== offsetOf(info.start) || source.char || loc.text
  ) {
    const point = domPoint(el, loc);
    if (point) {
      const range = el.ownerDocument.createRange();
      range.setStart(point.node, point.index);
      range.collapse(true);
      const glyph = range.getBoundingClientRect();
      if (glyph.height) {
        x = glyph.left;
        y = glyph.top;
      }
    }
  }
  return { x: x - view.left, y: y - view.top };
}
