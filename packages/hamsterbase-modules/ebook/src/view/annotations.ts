import { isSearchMark } from './session-marks.js';
import type { BookAnnotation, Locator } from '../types.js';
import type { IndexedShard } from '../core/adapter.js';
import { offsetOf } from '../core/common.js';
import { shardIndex, shardIndexById } from '../core/positions.js';
import { domPoint } from './selection.js';
import { cover } from './pdf-text.js';
import { preferred, prepareTargets } from './annotation-targets.js';
import type { Section } from './section.js';

function compare(a: Locator, b: Locator) {
  return (
    offsetOf(a.source) - offsetOf(b.source) ||
    (a.source.char || 0) - (b.source.char || 0)
  );
}
type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
type Mark = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'> & {
  annotation: BookAnnotation;
};

// Only the clipped, visible text boxes are needed. Underlines use the full
// glyph height, and hit testing never has to measure the DOM again.
export function annotationAt(marks: readonly Mark[], x: number, y: number) {
  let hit: BookAnnotation | undefined;
  for (const { left, top, right, bottom, annotation } of marks) {
    if (x < left || y < top || x >= right || y >= bottom) continue;
    hit = preferred(hit, annotation);
  }
  return hit?.id;
}

function glyphRects(
  section: Section,
  annotation: BookAnnotation,
  first: boolean,
  last: boolean,
  pageRect?: DOMRect,
  targets?: ReturnType<typeof prepareTargets>
): Box[] {
  const boxes: Box[] = [];
  if (section.textLayer && section.pdfPage) {
    if (section.pdfPage.style.visibility === 'hidden') return [];
    const page = pageRect ?? section.pdfPage.getBoundingClientRect();
    const start = first ? annotation.range.start.source.char ?? 0 : 0;
    const end = last ? annotation.range.end.source.char ?? Infinity : Infinity;
    let offset = 0;
    for (const run of section.textLayer.runs) {
      const from = Math.max(0, start - offset),
        to = Math.min(run.text.length, end - offset);
      if (from < to) {
        const b =
          run.charBoxes?.length === run.text.length
            ? cover(run.charBoxes, from, to)
            : run;
        boxes.push({
          left: page.left + b.x * page.width,
          top: page.top + b.y * page.height,
          width: b.width * page.width,
          height: b.height * page.height,
        });
      }
      offset += run.text.length + 1;
      if (offset >= end) break;
    }
    if (!targets || !boxes.length) return boxes;
  }
  const el = section.textRoot ?? section.el,
    doc = el.ownerDocument;
  const range = doc.createRange();
  range.selectNodeContents(el);
  if (first) {
    const p = domPoint(el, annotation.range.start);
    if (p) range.setStart(p.node, p.index);
  }
  // A PDF endpoint without a character offset includes the entire page.
  if (last && (!section.pdfPage || annotation.range.end.source.char != null)) {
    const p = domPoint(el, annotation.range.end);
    if (p) range.setEnd(p.node, p.index);
  }
  if (range.collapsed) return boxes;
  // Fast path: single text node annotation avoids walking the section DOM.
  if (
    range.startContainer === range.endContainer &&
    range.startContainer.nodeType === 3
  ) {
    if (!range.startContainer.parentElement?.closest('[data-translation]')) {
      targets?.add(range, annotation);
      if (!section.pdfPage) {
        const rects = range.getClientRects();
        for (let i = 0; i < rects.length; i++) boxes.push(rects[i]);
      }
    }
    return boxes;
  }
  const root = range.commonAncestorContainer;
  const walker = doc.createTreeWalker(root.nodeType === 3 ? el : root, 4);
  const part = doc.createRange();
  if (range.startContainer.nodeType === 3) {
    walker.currentNode = range.startContainer;
    const firstNode = range.startContainer;
    if (!firstNode.parentElement?.closest('[data-translation]')) {
      part.selectNodeContents(firstNode);
      part.setStart(firstNode, range.startOffset);
      if (firstNode === range.endContainer) part.setEnd(firstNode, range.endOffset);
      if (!part.collapsed) {
        targets?.add(part, annotation);
        if (!section.pdfPage) {
          const rects = part.getClientRects();
          for (let i = 0; i < rects.length; i++) boxes.push(rects[i]);
        }
      }
    }
    if (firstNode === range.endContainer) return boxes;
  } else if (root.nodeType !== 3 && root !== range.startContainer) {
    walker.currentNode = range.startContainer;
  }
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!range.intersectsNode(node)) {
      if (range.comparePoint(node, 0) > 0) break;
      continue;
    }
    if (node.parentElement?.closest('[data-translation]')) continue;
    part.selectNodeContents(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    if (!part.collapsed) {
      targets?.add(part, annotation);
      if (!section.pdfPage) {
        const rects = part.getClientRects();
        for (let i = 0; i < rects.length; i++) boxes.push(rects[i]);
      }
    }
    if (node === range.endContainer) break;
  }
  return boxes;
}
export function drawAnnotations(
  overlay: HTMLElement,
  notes: HTMLElement,
  port: HTMLElement,
  shards: readonly IndexedShard[],
  annotations: readonly BookAnnotation[],
  mounted: ReadonlyMap<string, Section>,
  prepared?: WeakSet<Section>,
  view = port.getBoundingClientRect()
) {
  const doc = overlay.ownerDocument,
    fragment = doc.createDocumentFragment();
  const buttons = notes.ownerDocument.createDocumentFragment();
  const marks: Mark[] = [];
  const targets = prepared && prepareTargets(prepared, mounted, shards, doc);
  if (!annotations.length || !mounted.size) {
    overlay.replaceChildren(fragment);
    notes.replaceChildren(buttons);
    targets?.apply();
    return marks;
  }
  const active: {
    index: number;
    section: Section;
    clip: DOMRect;
    pdfPageRect?: DOMRect;
  }[] = [];
  let minIdx = Infinity,
    maxIdx = -1;
  for (const [id, section] of mounted) {
    const i = shardIndexById(shards, id);
    if (i < 0) continue;
    if (i < minIdx) minIdx = i;
    if (i > maxIdx) maxIdx = i;
    active.push({
      index: i,
      section,
      clip: section.pdfPage
        ? section.pdfPage.parentElement!.getBoundingClientRect()
        : view,
      pdfPageRect: section.pdfPage
        ? section.pdfPage.getBoundingClientRect()
        : undefined,
    });
  }
  for (let k = 0; k < annotations.length; k++) {
    const a = annotations[k];
    const first = shardIndex(shards, a.range.start.source),
      last = shardIndex(shards, a.range.end.source);
    if (last < minIdx || first > maxIdx) continue;
    for (let m = 0; m < active.length; m++) {
      const { index: i, section, clip, pdfPageRect } = active[m];
      if (i < first || i > last) continue;
      const from = section.visibleFrom,
        until = section.visibleUntil;
      if (
        (from && i === last && compare(a.range.end, from) <= 0) ||
        (until && i === first && compare(a.range.start, until) >= 0)
      )
        continue;
      const startsHere =
        i === first && (!from || compare(a.range.start, from) >= 0);
      const endsHere =
        i === last && (!until || compare(a.range.end, until) <= 0);
      const boxes = glyphRects(
        section,
        a,
        startsHere,
        endsHere,
        pdfPageRect,
        targets?.fresh.has(section) ? targets : undefined
      );
      const vLeft = Math.max(clip.left, view.left),
        vTop = Math.max(clip.top, view.top),
        vRight = Math.min(clip.right, view.right),
        vBottom = Math.min(clip.bottom, view.bottom);
      const styleName = a.style || 'underline';
      const hasNote = !!a.note?.trim() && endsHere;
      for (let index = 0; index < boxes.length; index++) {
        const box = boxes[index];
        const left = box.left > vLeft ? box.left : vLeft,
          top = box.top > vTop ? box.top : vTop;
        const right =
            box.left + box.width < vRight ? box.left + box.width : vRight,
          bottom =
            box.top + box.height < vBottom ? box.top + box.height : vBottom;
        if (right - left < 0.5 || bottom - top < 0.5) continue;
        if (!prepared) marks.push({ left, top, right, bottom, annotation: a });
        const mark = doc.createElement('i');
        mark.dataset.annotation = a.id;
        if (isSearchMark(a)) mark.dataset.searchHit = '';
        mark.dataset.style = styleName;
        mark.style.cssText =
          'left:' +
          left +
          'px;top:' +
          top +
          'px;width:' +
          (right - left) +
          'px;height:' +
          (bottom - top) +
          'px';
        if (a.color) mark.style.setProperty('--mark-color', a.color);
        fragment.append(mark);
        if (
          hasNote &&
          index === boxes.length - 1 &&
          box.left + box.width <= right + 1
        ) {
          const icon = notes.ownerDocument.createElement('button');
          icon.style.cssText =
            'position:absolute;pointer-events:auto;padding:0;line-height:1;border:0;background:transparent;cursor:pointer;left:' +
            Math.max(view.left, Math.min(right + 1, view.right - 15)) +
            'px;top:' +
            Math.max(view.top, top - 3) +
            'px';
          icon.type = 'button';
          icon.dataset.note = a.id;
          icon.setAttribute('aria-label', '查看笔记');
          icon.title = a.note!;
          icon.innerHTML =
            '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path fill="#fff1ab" stroke="#81621c" stroke-linejoin="round" d="M2 2h12v9H7l-4 3v-3H2z"/><path stroke="#81621c" d="M5 5h6M5 8h4"/></svg>';
          buttons.append(icon);
        }
      }
    }
  }
  overlay.replaceChildren(fragment);
  notes.replaceChildren(buttons);
  targets?.apply();
  return marks;
}
