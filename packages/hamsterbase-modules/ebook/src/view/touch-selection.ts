/// <reference lib="es2022.intl" />
import type { BookSelection } from '../types.js';
import { generated } from './chinese.js';
import { hostRect } from './frame.js';
import { copyLeaf } from './page-turn.js';
import { readRange } from './selection.js';
import {
  edgeAt,
  SelectionOrigin,
  visibleEnd,
  type Direction,
  type SelectionNavigation,
} from './selection-drag.js';

type Point = { node: Text; offset: number };
type Edge = 'start' | 'end';
const gripRadius = 9;
const magnification = 1.35;

// Older mobile browsers return the shadow host for a fixed EPUB. Restrict
// the fallback search to the element under the finger, even on a large page.
function fixedCaret(
  shadow: ShadowRoot,
  x: number,
  y: number
): Point | undefined {
  const target = shadow.elementFromPoint(x, y);
  if (!target || target.getRootNode() !== shadow) return;
  const doc = shadow.ownerDocument;
  const walker = doc.createTreeWalker(target, 4);
  const range = doc.createRange();
  const hit = (r: DOMRect) =>
    r.width &&
    r.height &&
    r.left <= x &&
    x <= r.right &&
    r.top - 4 <= y &&
    y <= r.bottom + 4;
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    if (!node.length) continue;
    range.selectNodeContents(node);
    if (!Array.from(range.getClientRects()).some(hit)) continue;
    let lo = 0,
      hi = node.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      range.setEnd(node, mid + 1);
      if (Array.from(range.getClientRects()).some(hit)) hi = mid;
      else lo = mid + 1;
    }
    const end = Math.min(
      node.length,
      lo + (node.data.codePointAt(lo)! > 0xffff ? 2 : 1)
    );
    range.setStart(node, lo);
    range.setEnd(node, end);
    const r = range.getBoundingClientRect();
    const style = doc.defaultView!.getComputedStyle(node.parentElement!);
    const after = style.writingMode.startsWith('vertical')
      ? y > r.top + r.height / 2
      : x > r.left + r.width / 2;
    return { node, offset: after !== (style.direction === 'rtl') ? end : lo };
  }
}

function caret(doc: Document, x: number, y: number): Point | undefined {
  const shadow = doc.elementFromPoint(x, y)?.shadowRoot;
  const at = doc.caretPositionFromPoint?.(
    x,
    y,
    shadow ? { shadowRoots: [shadow] } : undefined
  );
  const range = !at && doc.caretRangeFromPoint?.(x, y);
  const node = at?.offsetNode ?? (range && range.startContainer);
  if (shadow && (!node || node.nodeType !== 3 || node.getRootNode() !== shadow))
    return fixedCaret(shadow, x, y);
  if (!node || node.nodeType !== 3 || !node.textContent?.length) return;
  const el = node.parentElement;
  if (
    !el ||
    el.closest(generated) ||
    !(
      el.closest('article[data-shard]') ||
      (shadow && node.getRootNode() === shadow)
    )
  )
    return;
  return {
    node: node as Text,
    offset: at?.offset ?? (range ? range.startOffset : 0),
  };
}

// Choose the glyph on the touched side of the caret, including the last
// character of a line. A caret in empty padding must not start a selection.
function wordAt(doc: Document, x: number, y: number) {
  const point = caret(doc, x, y);
  if (!point) return;
  const { node, offset } = point;
  const range = doc.createRange();
  for (const index of [offset, offset - 1]) {
    if (index < 0 || index >= node.length) continue;
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const box = range.getBoundingClientRect();
    if (
      x < box.left - 1 ||
      x > box.right + 1 ||
      y < box.top - 5 ||
      y > box.bottom + 5
    )
      continue;
    const segment = words?.segment(node.data).containing(index);
    if (segment) {
      range.setStart(node, segment.index);
      range.setEnd(node, segment.index + segment.segment.length);
    } else {
      const start = /[\uDC00-\uDFFF]/.test(node.data[index])
        ? index - 1
        : index;
      range.setStart(node, Math.max(0, start));
      range.setEnd(
        node,
        Math.min(
          node.length,
          start + (node.data.codePointAt(start)! > 0xffff ? 2 : 1)
        )
      );
    }
    if (range.toString().trim()) return range;
  }
}

const words =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : undefined;

// Range.getClientRects() also includes entire block boxes for paragraphs
// between the endpoints. Measure only the selected text runs on each line.
function lineRects(range: Range) {
  if (range.startContainer === range.endContainer)
    return Array.from(range.getClientRects());
  const doc = range.startContainer.ownerDocument!;
  const walker = doc.createTreeWalker(range.commonAncestorContainer, 4);
  walker.currentNode = range.startContainer;
  const part = doc.createRange();
  const rects: DOMRect[] = [];
  do {
    const node = walker.currentNode;
    if (!node.parentElement?.closest(generated)) {
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      if (!part.collapsed) rects.push(...part.getClientRects());
    }
    if (node === range.endContainer) break;
  } while (walker.nextNode());
  return rects;
}

// Keep the range out of window.getSelection(). Mobile browsers can present
// native selection menus even for programmatic selections.
export function touchSelection(
  frame: HTMLIFrameElement,
  pages: HTMLElement,
  navigation: SelectionNavigation,
  onError?: (error: unknown) => void
) {
  const { shards, mounted, refresh, emit, canStep, delayMs } = navigation;
  const win = frame.ownerDocument.defaultView!;
  const doc = pages.ownerDocument;
  const root = doc.createElement('div');
  root.dataset.customSelection = '';
  root.style.cssText =
    'position:fixed;inset:0;z-index:2;pointer-events:none;overflow:hidden;user-select:none';
  root.style.setProperty('--grip-size', 2 * gripRadius + 'px');
  root.setAttribute('aria-hidden', 'true');
  const marks = doc.createElement('div');
  marks.style.cssText = 'position:absolute;inset:0;opacity:.28';
  function handle(edge: Edge) {
    const el = doc.createElement('div');
    el.dataset.selectionHandle = edge;
    return el;
  }
  const start = handle('start'),
    end = handle('end');
  const centers = {
    start: { x: 0, y: 0, height: 0 },
    end: { x: 0, y: 0, height: 0 },
  };
  root.append(marks);
  let mouse = false;
  let selected: Range | undefined, origin: Range | undefined;
  let edge: Edge | undefined;
  let value: BookSelection | undefined;
  let lens: { glass: HTMLElement; contents: HTMLElement } | undefined;
  let dx = 0,
    dy = 0;
  let carried: SelectionOrigin | undefined;
  let pageDelta = 0;
  let pressY = 0;
  let boundary: Direction | undefined;
  let timer: number | undefined;
  let turning = false,
    released = false;
  let lastX = 0,
    lastY = 0;
  let visible: BookSelection['rect'];

  function draw() {
    const width = frame.clientWidth,
      height = frame.clientHeight;
    const rects = lineRects(selected!).filter(
      (r) =>
        r.width > 0 &&
        r.height > 0 &&
        r.bottom > 0 &&
        r.right > 0 &&
        r.left < width &&
        r.top < height
    );
    if (!rects.length) return false;
    const left = Math.max(0, Math.min(...rects.map((r) => r.left)));
    const top = Math.max(0, Math.min(...rects.map((r) => r.top)));
    visible = {
      left,
      top,
      width: Math.min(width, Math.max(...rects.map((r) => r.right))) - left,
      height: Math.min(height, Math.max(...rects.map((r) => r.bottom))) - top,
    };
    marks.replaceChildren(
      ...rects.map((r) => {
        const el = doc.createElement('i');
        el.style.cssText =
          'position:absolute;background:currentColor;left:' +
          r.left +
          'px;top:' +
          r.top +
          'px;width:' +
          r.width +
          'px;height:' +
          r.height +
          'px';
        return el;
      })
    );
    if (lens)
      lens.contents.lastElementChild!.replaceWith(marks.cloneNode(true));
    const first = rects[0],
      last = rects[rects.length - 1];
    const rtl = pages.style.direction === 'rtl';
    for (const [el, center, r, left] of [
      [start, centers.start, first, !rtl],
      [end, centers.end, last, rtl],
    ] as const) {
      // Do not offer a handle for the original endpoint on another page.
      el.style.display =
        carried && el.dataset.selectionHandle !== edge ? 'none' : '';
      center.x = left ? r.left : r.right;
      center.y = r.top + r.height / 2;
      center.height = r.height;
      // The pointed corner touches the text boundary. Keep the larger hit
      // area centered on the visible grip, including at the page edges.
      const x = center.x + (left ? -gripRadius : gripRadius);
      const above = r.bottom + 2 * gripRadius - 2 > height;
      const y = above ? r.top - gripRadius + 2 : r.bottom + gripRadius - 2;
      el.toggleAttribute('data-left', left);
      el.toggleAttribute('data-above', above);
      el.style.left =
        Math.max(gripRadius, Math.min(width - gripRadius, x)) + 'px';
      el.style.top =
        Math.max(gripRadius, Math.min(height - gripRadius, y)) + 'px';
    }
    if (!root.isConnected) doc.body.append(root);
    return true;
  }

  function magnify(x: number, y: number, moving?: Edge) {
    if (mouse) return;
    const width = frame.clientWidth,
      height = frame.clientHeight;
    const size = Math.min(112, width, height);
    if (!lens) {
      const glass = doc.createElement('div');
      glass.inert = true;
      glass.dataset.selectionLens = '';
      glass.style.width = glass.style.height = size + 'px';
      const contents = doc.createElement('div');
      contents.style.cssText =
        'position:absolute;transform-origin:0 0;width:' +
        width +
        'px;height:' +
        height +
        'px';
      const paper = doc.createElement('div');
      paper.style.cssText = 'position:absolute;inset:0';
      // The magnified text inherits the book's ink, independently of the grips.
      paper.style.color = doc.defaultView!.getComputedStyle(pages).color;
      paper.style.background =
        pages.querySelector('article')?.style.background ||
        pages.parentElement!.style.background;
      glass.style.background = paper.style.background || 'Canvas';
      contents.append(paper, marks.cloneNode(true));
      glass.append(contents);
      root.append(glass);
      copyLeaf(pages, paper);
      lens = { glass, contents };
    }
    const { glass, contents } = lens;
    const left = Math.max(0, Math.min(x - size / 2, width - size));
    const top = y > size + 38 ? y - size - 34 : Math.min(height - size, y + 40);
    glass.style.transform = 'translate(' + left + 'px,' + top + 'px)';
    // Follow the finger, but always show the text at the moving boundary,
    // even when the finger is in a line gap or past a short line.
    const focus = moving ? centers[moving] : { x, y, height: 0 };
    glass.style.setProperty(
      '--caret-height',
      focus.height * magnification + 'px'
    );
    contents.style.transform =
      'translate(' +
      (size / 2 - focus.x * magnification) +
      'px,' +
      (size / 2 - focus.y * magnification) +
      'px) scale(' +
      magnification +
      ')';
  }

  function stopCountdown() {
    if (timer !== undefined) {
      win.clearTimeout(timer);
      timer = undefined;
      emit(undefined);
    }
    boundary = undefined;
  }

  function release() {
    stopCountdown();
    origin = undefined;
    root.removeAttribute('data-adjusting');
    lens?.glass.remove();
    lens = undefined;
  }

  function clear() {
    if (!selected && !value && !origin && !root.isConnected) return;
    release();
    selected = value = undefined;
    carried = undefined;
    pageDelta = 0;
    turning = released = false;
    root.remove();
    marks.replaceChildren();
    refresh();
  }

  function finish() {
    if (turning) {
      released = true;
      return;
    }
    release();
    const data = selected && readRange(selected, shards());
    if (!data) return clear();
    value = {
      ...(carried ? carried.extend(data) : data),
      rect: hostRect(frame, visible),
    };
    refresh();
  }

  async function turn(direction: Direction) {
    if (!origin || boundary !== direction || timer === undefined) return;
    timer = undefined;
    emit(undefined);
    if (!canStep(direction)) return;
    edge ??= direction > 0 ? 'end' : 'start';
    const forward = edge === 'end';
    carried ??= SelectionOrigin.capture(
      forward ? origin.startContainer : origin.endContainer,
      forward ? origin.startOffset : origin.endOffset,
      navigation
    );
    if (!carried) return;
    const saved = carried;
    saved.remember(mounted);
    turning = true;
    lens?.glass.remove();
    lens = undefined;
    root.style.visibility = 'hidden';
    try {
      await navigation.step(direction);
      if (carried !== saved) return;
      // When dragging back towards the anchor, keep the same endpoint
      // active. Using the opposite end here can collapse the whole range.
      const focus = visibleEnd(pages, forward ? 1 : -1);
      const tree = focus?.node.getRootNode();
      const anchor = saved.restore(
        pages,
        mounted,
        shards(),
        tree === doc
          ? pages
          : (tree as ShadowRoot | undefined)?.lastElementChild ?? pages
      );
      if (!anchor || !focus || anchor.node.getRootNode() !== tree)
        return clear();
      const range = doc.createRange();
      const from = forward ? anchor : focus,
        to = forward ? focus : anchor;
      range.setStart(from.node, from.index);
      range.setEnd(to.node, to.index);
      pageDelta += direction;
      if (!pageDelta) carried = undefined;
      selected = range;
      origin = range.cloneRange();
      if (range.collapsed || !draw()) return clear();
      root.style.visibility = '';
      turning = false;
      if (released) finish();
      else magnify(lastX, lastY, edge);
    } catch (error) {
      if (carried !== saved) return;
      clear();
      onError?.(error);
    }
  }

  function atEdge(direction: Direction | undefined) {
    if (boundary === direction) return;
    stopCountdown();
    if (!direction || !origin || !canStep(direction)) return;
    if (edge && !carried && (edge === 'end') !== direction > 0) return;
    const focus = visibleEnd(pages, direction);
    if (
      !focus ||
      focus.node.getRootNode() !== origin.startContainer.getRootNode()
    )
      return;
    const next = origin.cloneRange();
    if (edge ? edge === 'end' : direction > 0)
      next.setEnd(focus.node, focus.index);
    else next.setStart(focus.node, focus.index);
    if (!next.collapsed) {
      selected = next;
      draw();
    } else if (!carried) return;
    boundary = direction;
    timer = win.setTimeout(() => void turn(direction), delayMs);
    emit({ direction: direction > 0 ? 'next' : 'previous', delayMs });
  }

  return {
    get turning() {
      return turning;
    },
    get active() {
      return !!selected;
    },
    get value() {
      return value;
    },
    setColor(color: string) {
      root.style.color = color;
    },
    beginMouse(x: number, y: number, mode: 'drag' | 'extend' | 'word') {
      const point = caret(doc, x, y);
      if (!point || turning) return false;
      mouse = true;
      pressY = y;
      start.remove();
      end.remove();
      edge = undefined;
      released = false;
      root.style.visibility = '';
      if (
        mode === 'extend' &&
        selected &&
        !carried &&
        point.node.getRootNode() === selected.startContainer.getRootNode()
      ) {
        edge =
          selected.comparePoint(point.node, point.offset) < 0 ? 'start' : 'end';
        origin = selected.cloneRange();
      } else {
        clear();
        if (mode === 'word') {
          selected = wordAt(doc, x, y);
          if (!selected || !draw()) return false;
          finish();
          return true;
        }
        origin = doc.createRange();
        origin.setStart(point.node, point.offset);
        origin.collapse(true);
      }
      dx = dy = 0;
      value = undefined;
      refresh();
      return true;
    },
    begin(x: number, y: number, target?: string) {
      if (turning) return false;
      mouse = false;
      pressY = y;
      if (!start.parentNode) root.append(start, end);
      released = false;
      root.style.visibility = '';
      dx = dy = 0;
      if (selected && (target === 'start' || target === 'end')) {
        // The touch targets overlap when just one character is selected.
        const a = start.getBoundingClientRect(),
          b = end.getBoundingClientRect();
        const distance = (r: DOMRect) =>
          Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y);
        edge = carried
          ? (target as Edge)
          : distance(a) <= distance(b)
          ? 'start'
          : 'end';
        dx = centers[edge].x - x;
        dy = centers[edge].y - y;
      } else {
        edge = undefined;
        selected = wordAt(doc, x, y);
        if (!selected || !draw()) {
          clear();
          return false;
        }
      }
      origin = selected.cloneRange();
      value = undefined;
      // Let caret hit testing reach the underlying glyph even for a one-
      // character adjustment that stays within the handle's touch target.
      root.setAttribute('data-adjusting', '');
      magnify(x, y, edge);
      refresh();
      return true;
    },
    move(clientX: number, clientY: number) {
      if (!origin) return;
      lastX = clientX;
      lastY = clientY;
      if (turning) return;
      atEdge(edgeAt(clientY, frame.clientHeight, pressY));
      if (boundary) {
        magnify(clientX, clientY, edge ?? (boundary > 0 ? 'end' : 'start'));
        return;
      }
      const x = clientX + dx,
        y = clientY + dy;
      const point = caret(doc, x, y);
      let moving = edge;
      if (
        point &&
        point.node.getRootNode() === origin.startContainer.getRootNode()
      ) {
        const { node, offset } = point;
        const next = origin.cloneRange();
        const side = next.comparePoint(node, offset);
        if (edge === 'start' || (!edge && side < 0)) {
          moving = 'start';
          next.setStart(node, offset);
        } else if (edge === 'end' || side > 0) {
          moving = 'end';
          next.setEnd(node, offset);
        }
        // Moving within the same character only changes the lens position.
        if (mouse && next.collapsed) {
          selected = undefined;
          marks.replaceChildren();
        } else if (
          !next.collapsed &&
          (!selected ||
            next.compareBoundaryPoints(Range.START_TO_START, selected) ||
            next.compareBoundaryPoints(Range.END_TO_END, selected))
        ) {
          selected = next;
          draw();
        }
      }
      magnify(clientX, clientY, moving);
    },
    finish,
    clear,
  };
}
