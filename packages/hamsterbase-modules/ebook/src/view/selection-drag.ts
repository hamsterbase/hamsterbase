import type { Locator, SelectionEdge } from '../types.js';
import type { IndexedShard } from '../core/adapter.js';
import type { Section } from './section.js';
import { generated, sourceText } from './chinese.js';
import {
  boundaryText,
  domPoint,
  elementOf,
  pointAt,
  readSelection,
} from './selection.js';

type Point = { node: Node; index: number };
export type Direction = -1 | 1;
type Run = { base: number; text: string; display: string };
const edgeHeight = 36;

export interface SelectionNavigation {
  delayMs: number;
  mounted: ReadonlyMap<string, Section>;
  shards: () => readonly IndexedShard[];
  canStep: (direction: Direction) => boolean;
  step: (direction: Direction) => Promise<void>;
  emit: (edge: SelectionEdge | undefined) => void;
  refresh: () => void;
}

export function edgeAt(
  y: number,
  height: number,
  pressY?: number
): Direction | undefined {
  // A horizontal drag along the first or last line is ordinary selection.
  if (pressY !== undefined && Math.abs(y - pressY) < 8) return;
  return y <= edgeHeight ? -1 : y >= height - edgeHeight ? 1 : undefined;
}

// Find the first/last glyph in reading order, including the second column of
// a spread. A paragraph (and even one text node) can span several screens.
export function visibleEnd(
  pages: HTMLElement,
  direction: Direction
): Point | undefined {
  const doc = pages.ownerDocument,
    range = doc.createRange();
  const view = pages.parentElement!.getBoundingClientRect();
  const visible = (r: DOMRect) =>
    r.width > 0 &&
    r.height > 0 &&
    r.right > view.left &&
    r.left < view.right &&
    r.bottom > view.top &&
    r.top < view.bottom;
  const fixed = pages.querySelectorAll('[data-fixed-html]');
  const root =
    fixed[direction < 0 ? 0 : fixed.length - 1]?.shadowRoot?.lastElementChild;
  const walker = doc.createTreeWalker(root ?? pages, 4);
  let found: Text | undefined;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim() || n.parentElement?.closest(generated)) continue;
    range.selectNodeContents(n);
    if (Array.from(range.getClientRects()).some(visible)) {
      found = n as Text;
      if (direction < 0) break;
    }
  }
  if (!found) return;
  let lo = 0,
    hi = found.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    range.setStart(found, direction > 0 ? mid : lo);
    range.setEnd(found, direction > 0 ? hi : mid);
    const hit = Array.from(range.getClientRects()).some(visible);
    if (direction > 0 ? hit : !hit) lo = mid;
    else hi = mid;
  }
  return { node: found, index: direction > 0 ? hi : lo };
}

// Keep only strings and source positions across window eviction. Detached
// articles can own large PDF canvases, so never retain them as drag anchors.
export class SelectionOrigin {
  private runs = new Map<string, Run>();
  private outside = '';
  private outsideDisplay = '';
  private before = false;
  private constructor(
    private id: string,
    private offset: number,
    private at: Locator
  ) {}

  static capture(node: Node, index: number, options: SelectionNavigation) {
    const el = elementOf(node);
    const host = (node.getRootNode() as ShadowRoot).host ?? el;
    const id = host?.closest<HTMLElement>('[data-shard]')?.dataset.shard;
    const section = id && options.mounted.get(id);
    const at = pointAt(node, index, options.shards());
    if (!id || !section || !at) return;
    return new SelectionOrigin(
      id,
      (section.textStart || 0) +
        boundaryText(node, index, section.textRoot ?? section.el),
      at
    );
  }

  finish() {
    this.runs.clear();
  }

  remember(mounted: ReadonlyMap<string, Section>) {
    for (const [id, section] of mounted) {
      const base = section.textStart || 0;
      const root = section.textRoot ?? section.el;
      const text = sourceText(root);
      const display = sourceText(root, undefined, true);
      const prior = this.runs.get(id);
      if (!prior) this.runs.set(id, { base, text, display });
      else {
        const start = Math.min(base, prior.base);
        const merge = (old: string, value: string) =>
          old.slice(0, base - start) +
          value +
          old.slice(Math.max(0, base + value.length - prior.base));
        this.runs.set(id, {
          base: start,
          text: merge(prior.text, text),
          display: merge(prior.display, display),
        });
      }
    }
  }

  restore(
    pages: HTMLElement,
    mounted: ReadonlyMap<string, Section>,
    shards: readonly IndexedShard[],
    root: Node = pages
  ): Point | undefined {
    const home = mounted.get(this.id);
    const base = home?.textStart || 0;
    if (
      home &&
      this.offset >= base &&
      this.offset <= base + sourceText(home.textRoot ?? home.el).length
    ) {
      this.outside = this.outsideDisplay = '';
      return domPoint(home.textRoot ?? home.el, this.at);
    }
    const origin = shards.findIndex((s) => s.id === this.id);
    const first = shards.findIndex((s) => mounted.has(s.id));
    this.before = origin < first || (origin === first && this.offset < base);
    const step = this.before ? 1 : -1;
    const parts: string[] = [];
    const visible: string[] = [];
    for (let i = origin; shards[i]; i += step) {
      const id = shards[i].id,
        run = this.runs.get(id);
      const section = mounted.get(id);
      if (run) {
        // Include only the interval between the original press and the
        // new window. Both boundaries may fall inside the same shard.
        let from = run.base,
          to = run.base + run.text.length;
        if (i === origin) {
          if (this.before) from = this.offset;
          else to = this.offset;
        }
        if (section) {
          const start = section.textStart || 0;
          if (this.before) to = start;
          else from = start + sourceText(section.textRoot ?? section.el).length;
        }
        const start = Math.max(0, from - run.base);
        const end = Math.max(0, to - run.base);
        parts.push(run.text.slice(start, end));
        visible.push(run.display.slice(start, end));
      }
      if (section) break;
    }
    this.outside = (this.before ? parts : parts.reverse()).join('');
    this.outsideDisplay = (this.before ? visible : visible.reverse()).join('');
    const walker = pages.ownerDocument.createTreeWalker(root, 4);
    // Browsers may move an endpoint on trailing whitespace outside the
    // article when the next pointer event extends the native selection.
    let boundary: Node | undefined;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || node.parentElement?.closest(generated))
        continue;
      boundary = node;
      if (this.before) break;
    }
    if (boundary)
      return {
        node: boundary,
        index: this.before ? 0 : boundary.textContent!.length,
      };
  }

  extend(local: NonNullable<ReturnType<typeof readSelection>>) {
    if (!this.outside) return local;
    const join = (outside: string, inside: string) =>
      this.before ? outside + inside : inside + outside;
    const text = join(this.outside, local.text);
    const displayText = join(
      this.outsideDisplay,
      local.displayText ?? local.text
    );
    return {
      range: this.before
        ? { start: this.at, end: local.range.end }
        : { start: local.range.start, end: this.at },
      text,
      ...(text === displayText ? {} : { displayText }),
    };
  }
}

export function trackSelectionDrag(
  frame: HTMLIFrameElement,
  pages: HTMLElement,
  options: SelectionNavigation & { nativeEvents: boolean }
) {
  const {
    delayMs,
    mounted,
    shards,
    nativeEvents,
    canStep,
    step,
    emit,
    refresh,
  } = options;
  const doc = pages.ownerDocument,
    win = frame.ownerDocument.defaultView!;
  const port = pages.parentElement!;
  const sel = doc.getSelection()!;
  let origin: SelectionOrigin | undefined;
  let edge: Direction | undefined, timer: number | undefined;
  let dragging = false,
    turning = false;
  let end: Point | undefined;
  let pressY: number | undefined, pointerY: number | undefined;
  let initial: Point | undefined;
  const abort = new AbortController();
  const { signal } = abort;
  // Disable browser drag autoscroll while holding the button. WebKit's
  // script-disabled iframe only exposes the native focus node, so two empty
  // hit areas identify the edge without inserting characters into the book.
  // Keep them transparent to presses that start on a link or illustration.
  const css = doc.createElement('style');
  css.textContent =
    '#port:not([data-touch-selection]):has(#pages:active){overflow:hidden!important}' +
    // Only the host of a fixed EPUB shadow tree matches :active here.
    'body:active:not(:has(img:active,svg:active,a:active,[data-fixed-html]:active))' +
    ' > [data-selection-edge]{pointer-events:auto!important}';
  doc.head.append(css);
  function target(side: string) {
    const el = doc.createElement('div');
    el.dataset.selectionEdge = side;
    el.style.cssText =
      'pointer-events:none;position:fixed;z-index:1;left:0;right:0;height:' +
      edgeHeight +
      'px;' +
      side +
      ':0';
    if (side === 'top') doc.body.prepend(el);
    else doc.body.append(el);
    return el;
  }
  const top = nativeEvents ? undefined : target('top');
  const bottom = nativeEvents ? undefined : target('bottom');
  function hitArea() {
    if (sel.focusNode === top) return -1;
    if (sel.focusNode === bottom) return 1;
  }

  function cancel() {
    if (timer !== undefined) {
      win.clearTimeout(timer);
      timer = undefined;
      emit(undefined);
    }
    end = edge = undefined;
  }
  function stop() {
    cancel();
    dragging = false;
    pressY = pointerY = initial = undefined;
  }
  function reset() {
    stop();
    origin = undefined;
  }
  function setEnd(anchor: Point, focus: Point) {
    end = focus;
    sel.setBaseAndExtent(anchor.node, anchor.index, focus.node, focus.index);
  }
  async function turn(direction: Direction) {
    // Recheck the pointer at the deadline, including any move not yet
    // delivered by the next animation frame.
    update();
    if (edge !== direction || timer === undefined) return;
    if (!sel.anchorNode || !canStep(direction)) return cancel();
    origin ??= SelectionOrigin.capture(
      sel.anchorNode,
      sel.anchorOffset,
      options
    );
    if (!origin) return cancel();
    initial = undefined;
    const saved = origin;
    saved.remember(mounted);
    turning = true;
    timer = undefined;
    emit(undefined);
    try {
      await step(direction);
      if (signal.aborted || saved !== origin) return;
      const anchor = saved.restore(pages, mounted, shards());
      const focus = visibleEnd(pages, direction);
      if (anchor && focus) setEnd(anchor, focus);
    } finally {
      turning = false;
      refresh();
    }
  }

  function update() {
    if (turning) return;
    const active = frame.matches(':active');
    if (!active) {
      // A quick release can land on the WebKit hit area between polls.
      const side = hitArea();
      if (side && sel.anchorNode && pages.contains(sel.anchorNode)) {
        const focus = side === edge && end ? end : visibleEnd(pages, side);
        if (focus)
          setEnd({ node: sel.anchorNode, index: sel.anchorOffset }, focus);
      }
      origin?.finish();
      stop();
      if (sel.isCollapsed) origin = undefined;
      return;
    }
    if (!dragging) {
      origin = undefined;
      dragging = true;
    }
    // Chromium can move a collapsed caret instead of extending it when
    // dragging over a link or a paragraph boundary. Keep the press point.
    if (
      sel.isCollapsed &&
      initial &&
      !origin &&
      sel.focusNode &&
      pages.contains(initial.node) &&
      pages.contains(sel.focusNode) &&
      (initial.node !== sel.focusNode || initial.index !== sel.focusOffset)
    )
      sel.setBaseAndExtent(
        initial.node,
        initial.index,
        sel.focusNode,
        sel.focusOffset
      );
    if (sel.isCollapsed || !sel.anchorNode || !pages.contains(sel.anchorNode))
      return cancel();
    let direction: Direction | undefined;
    if (nativeEvents) {
      if (pointerY !== undefined)
        direction = edgeAt(pointerY, port.clientHeight, pressY);
    } else {
      if (sel.focusNode === end?.node && sel.focusOffset === end.index) return;
      direction = hitArea();
    }
    if (direction !== edge) {
      cancel();
      if (!direction || !canStep(direction)) return;
      edge = direction;
      const focus = visibleEnd(pages, direction);
      if (!focus) return;
      setEnd({ node: sel.anchorNode, index: sel.anchorOffset }, focus);
      if (sel.isCollapsed) return;
      const pending = direction;
      timer = win.setTimeout(
        () => void turn(pending).catch(() => reset()),
        delayMs
      );
      emit({ direction: direction > 0 ? 'next' : 'previous', delayMs });
    } else if (
      end &&
      (sel.focusNode !== end.node || sel.focusOffset !== end.index)
    ) {
      setEnd({ node: sel.anchorNode, index: sel.anchorOffset }, end);
    }
  }
  if (nativeEvents) {
    doc.addEventListener(
      'pointerdown',
      (e) => {
        reset();
        pressY = e.clientY;
      },
      { signal }
    );
    doc.addEventListener(
      'pointermove',
      (e) => {
        if (!(e.buttons & 1)) return;
        if (
          pointerY === undefined &&
          sel.anchorNode &&
          pages.contains(sel.anchorNode)
        )
          initial = { node: sel.anchorNode, index: sel.anchorOffset };
        pointerY = e.clientY;
        refresh();
      },
      { signal }
    );
    doc.addEventListener(
      'pointerup',
      () => {
        stop();
        refresh();
      },
      { signal }
    );
    doc.addEventListener('pointercancel', reset, { signal });
  }
  frame.ownerDocument.addEventListener('visibilitychange', stop, { signal });
  return {
    update,
    reset,
    read() {
      const local = readSelection(doc, shards());
      return local && origin ? origin.extend(local) : local;
    },
    dispose() {
      abort.abort();
      win.clearTimeout(timer);
      css.remove();
      top?.remove();
      bottom?.remove();
    },
  };
}
