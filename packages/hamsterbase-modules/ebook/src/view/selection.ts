import type {
  BookSelection,
  Locator,
  LocatorRange,
  SourcePoint,
} from '../types.js';
import { offsetOf } from '../core/common.js';
import { generated, sourceText } from './chinese.js';
import type { IndexedShard } from '../core/adapter.js';
import { shardIndexById } from '../core/positions.js';
import { hostRect } from './frame.js';
export function elementOf(node: Node | null): Element | null {
  return node?.nodeType === 1 ? (node as Element) : node?.parentElement || null;
}

export function originalRangeText(range: Range) {
  return sourceText(range.commonAncestorContainer, range, true);
}

export function boundaryText(node: Node, offset: number, root: Element) {
  if (node === root && offset === 0) return 0;
  if (node.nodeType === 3 && node.parentNode === root && !node.previousSibling)
    return offset;
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return originalRangeText(range).length;
}
export function pointAt(
  node: Node,
  offset: number,
  shards: readonly IndexedShard[]
): Locator | undefined {
  const el = elementOf(node);
  const host = (el?.getRootNode() as ShadowRoot | undefined)?.host;
  const section = (host ?? el)?.closest<HTMLElement>('[data-shard]');
  const shardId = section?.dataset.shard;
  const idx = shardId ? shardIndexById(shards, shardId) : -1;
  const info = idx >= 0 ? shards[idx] : undefined;
  if (!info || !section || !el) return;
  const block =
    el.closest<HTMLElement>('[data-hb-o],[data-hb-char]') ||
    (host?.shadowRoot?.lastElementChild as HTMLElement | null) ||
    section;
  const translation = el.closest<HTMLElement>('[data-translation=translated]');
  if (translation && info.start.kind !== 'page') {
    const char = boundaryText(node, offset, translation);
    const length = sourceText(block).length;
    const source = {
      ...info.start,
      offset: Number(block.dataset.hbO ?? offsetOf(info.start)),
      char:
        Number(block.dataset.hbBase || 0) +
        (translation.dataset.mode === 'translated'
          ? Math.floor(
              (length * char) /
                Math.max(1, translation.textContent?.length || 0)
            )
          : length),
      translationChar: char + Number(translation.dataset.base || 0),
    };
    return { v: 1, source };
  }
  const char = boundaryText(node, offset, block),
    text = sourceText(block),
    quote = {
      text: text.slice(char, char + 24),
      before: text.slice(Math.max(0, char - 24), char),
      after: text.slice(char + 24, char + 48),
    };
  const source: SourcePoint =
    info.start.kind === 'page'
      ? { ...info.start, char: Number(block.dataset.hbChar || 0) + char }
      : {
          ...info.start,
          offset: Number(block.dataset.hbO ?? offsetOf(info.start)),
          char: char + Number(block.dataset.hbBase || 0),
        };
  return { v: 1, source, text: quote };
}
export function readSelection(
  doc: Document,
  shards: readonly IndexedShard[]
): { range: LocatorRange; text: string; displayText?: string } | undefined {
  const sel = doc.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  return readRange(sel.getRangeAt(0), shards);
}

export function readRange(range: Range, shards: readonly IndexedShard[]) {
  if (
    elementOf(range.startContainer)?.closest(generated) ||
    elementOf(range.endContainer)?.closest(generated)
  )
    return;
  const displayText = originalRangeText(range);
  if (!displayText.trim()) return;
  const start = pointAt(range.startContainer, range.startOffset, shards),
    end = pointAt(range.endContainer, range.endOffset, shards);
  if (!start || !end) return;
  const text = sourceText(range.commonAncestorContainer, range);
  return {
    range: { start, end },
    text,
    ...(displayText === text ? {} : { displayText }),
  };
}

export function watchSelection(
  frame: HTMLIFrameElement,
  nativeEvents: boolean,
  read: () => ReturnType<typeof readSelection>,
  emit: (value: BookSelection | undefined) => void,
  touch?: () => BookSelection | undefined
) {
  const doc = frame.contentDocument!;
  const win = frame.ownerDocument.defaultView!;
  let pending = 0;
  let previous: BookSelection | undefined;
  function current(): BookSelection | undefined {
    const custom = touch?.();
    if (custom) return custom;
    const selection = read();
    if (!selection) return;
    const bounds = doc.getSelection()!.getRangeAt(0).getBoundingClientRect();
    const left = Math.max(0, bounds.left);
    const top = Math.max(0, bounds.top);
    const right = Math.min(frame.clientWidth, bounds.right);
    const bottom = Math.min(frame.clientHeight, bounds.bottom);
    if (right <= left || bottom <= top) return;
    return {
      ...selection,
      rect: hostRect(frame, {
        left,
        top,
        width: right - left,
        height: bottom - top,
      }),
    };
  }
  function refresh() {
    if (pending) return;
    pending = win.requestAnimationFrame(() => {
      pending = 0;
      const next = current();
      if (JSON.stringify(previous) === JSON.stringify(next)) return;
      previous = next;
      emit(next);
    });
  }
  let timer: number | undefined;
  if (nativeEvents) {
    doc.addEventListener('selectionchange', refresh);
  } else {
    // Compare endpoints before doing any layout or copying long passages.
    let anchor: Node | null = null,
      focus: Node | null = null;
    let pressed = false;
    let start = 0,
      end = 0;
    timer = win.setInterval(() => {
      const sel = doc.getSelection();
      const active = frame.matches(':active');
      if (
        !sel ||
        (pressed === active &&
          anchor === sel.anchorNode &&
          focus === sel.focusNode &&
          start === sel.anchorOffset &&
          end === sel.focusOffset)
      )
        return;
      pressed = active;
      anchor = sel.anchorNode;
      focus = sel.focusNode;
      start = sel.anchorOffset;
      end = sel.focusOffset;
      refresh();
    }, 80);
  }
  win.addEventListener('scroll', refresh, true);
  win.addEventListener('resize', refresh);
  refresh();
  return {
    refresh,
    dispose() {
      doc.removeEventListener('selectionchange', refresh);
      win.removeEventListener('scroll', refresh, true);
      win.removeEventListener('resize', refresh);
      win.clearInterval(timer);
      win.cancelAnimationFrame(pending);
    },
  };
}
interface OffsetIndex {
  attr: string;
  version: string | undefined;
  offsets: number[];
  elements: Element[];
  monotonic: boolean;
}
const offsetIndexCache = new WeakMap<HTMLElement, OffsetIndex>();
function getOffsetIndex(section: HTMLElement, attr: string): OffsetIndex {
  const version = section.dataset.hbTrimVer;
  const cached = offsetIndexCache.get(section);
  if (cached && cached.attr === attr && cached.version === version)
    return cached;
  const list = section.querySelectorAll('[' + attr + ']');
  // oxlint-disable-next-line no-new-array
  const offsets = new Array<number>(list.length);
  // oxlint-disable-next-line no-new-array
  const elements = new Array<Element>(list.length);
  let monotonic = true;
  let prev = -Infinity;
  for (let i = 0; i < list.length; i++) {
    const node = list[i];
    const n = Number(node.getAttribute(attr));
    if (Number.isNaN(n) || n < prev) monotonic = false;
    prev = n;
    offsets[i] = n;
    elements[i] = node;
  }
  const entry: OffsetIndex = { attr, version, offsets, elements, monotonic };
  offsetIndexCache.set(section, entry);
  return entry;
}
export function domPoint(
  section: HTMLElement,
  loc: Locator
): { node: Node; index: number } | undefined {
  const p = loc.source,
    pdf = p.kind === 'page',
    attr = pdf ? 'data-hb-char' : 'data-hb-o',
    offset = pdf ? p.char || 0 : p.offset;
  let el: Element = section;
  let elOff = 0;
  const idx = getOffsetIndex(section, attr);
  const { offsets, elements, monotonic } = idx;
  if (offsets.length) {
    if (monotonic) {
      if (offsets[0] <= offset) {
        let lo = 0,
          hi = offsets.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (offsets[mid] <= offset) lo = mid + 1;
          else hi = mid;
        }
        if (lo > 0) {
          el = elements[lo - 1];
          elOff = offsets[lo - 1];
        }
      }
    } else {
      let best = -Infinity;
      for (let i = 0; i < offsets.length; i++) {
        const n = offsets[i];
        if (n > offset) continue;
        if (el === section || n >= best) {
          el = elements[i];
          best = n;
          elOff = n;
        }
      }
    }
  }
  let n = pdf
    ? offset - (el === section ? Number(el.getAttribute(attr) || 0) : elOff)
    : Math.max(
        0,
        (p.char || 0) - Number(el.getAttribute('data-hb-base') || 0)
      );
  const translation = el.querySelector<HTMLElement>(
    ':scope > [data-translation=translated]'
  );
  const translatedOffset = p.kind === 'page' ? undefined : p.translationChar;
  if (
    translation?.firstChild &&
    (translation.dataset.mode === 'translated' ||
      translatedOffset !== undefined)
  ) {
    const length = translation.textContent?.length || 0;
    const index =
      translatedOffset === undefined
        ? Math.floor((length * n) / Math.max(1, sourceText(el).length))
        : translatedOffset - Number(translation.dataset.base || 0);
    return {
      node: translation.firstChild,
      index: Math.max(0, Math.min(index, length)),
    };
  }
  const quote = loc.text;
  if (quote?.text) {
    const text = sourceText(el);
    if (text.slice(n, n + quote.text.length) !== quote.text) {
      const match = text.indexOf(quote.before + quote.text);
      if (match >= 0) n = match + quote.before.length;
      else {
        const i = text.indexOf(quote.text);
        if (i >= 0) n = i;
      }
    }
  }
  if (el.childNodes.length === 1 && el.firstChild!.nodeType === 3) {
    const t = el.firstChild as Text;
    return { node: t, index: n <= t.length ? Math.max(0, n) : t.length };
  }
  const walker = section.ownerDocument.createTreeWalker(el, 4);
  let node: Node | null, last: Node | undefined;
  while ((node = walker.nextNode())) {
    if (node.parentElement?.closest(generated)) continue;
    last = node;
    const len = (node as Text).length;
    if (n <= len) return { node, index: Math.max(0, n) };
    n -= len;
  }
  if (last) return { node: last, index: (last as Text).length };
  return { node: el, index: 0 };
}
