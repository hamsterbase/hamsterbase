import type { Locator, ReaderStyleOptions } from '../types.js';
import { domPoint, elementOf } from './selection.js';

/** Very long text nodes otherwise force a whole chapter through the line breaker
 * on every slider input. Inline pieces keep the original text and UTF-16 offsets. */
export function prepareLongText(article: HTMLElement) {
  const doc = article.ownerDocument,
    walker = doc.createTreeWalker(article, 4);
  const long: Text[] = [];
  let node;
  while ((node = walker.nextNode() as Text | null))
    if (node.length > 4096 && !node.parentElement?.closest('svg,pre,code'))
      long.push(node);
  for (const text of long) {
    const fragment = doc.createDocumentFragment();
    for (let from = 0; from < text.length; ) {
      let end = Math.min(from + 1024, text.length);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text.data[end - 1]))
        end--;
      const span = doc.createElement('span');
      span.dataset.textPiece = '';
      span.textContent = text.data.slice(from, end);
      fragment.append(span);
      from = end;
    }
    text.replaceWith(fragment);
  }
}

function boundary(
  root: HTMLElement,
  caret: Node,
  count: number,
  forward: boolean
) {
  const walker = root.ownerDocument.createTreeWalker(root, 5);
  walker.currentNode = caret;
  let node: Node | null = caret,
    edge = caret;
  while (node && count > 0) {
    if (node.nodeType === 3) {
      count -= (node as Text).length;
      edge = node;
    } else if (/^(IMG|SVG|HR)$/i.test(node.nodeName)) {
      count -= 512;
      edge = node;
    }
    node = forward ? walker.nextNode() : walker.previousNode();
  }
  return edge;
}
function outside(
  root: HTMLElement,
  edge: Node,
  forward: boolean,
  result: Set<HTMLElement>
) {
  let el = elementOf(edge)?.closest<HTMLElement>(
    '[data-text-piece],[data-hb-o],article'
  );
  while (el && el !== root && root.contains(el)) {
    let sibling = forward ? el.nextElementSibling : el.previousElementSibling;
    while (sibling) {
      if (!sibling.hasAttribute('data-spacer'))
        result.add(sibling as HTMLElement);
      sibling = forward
        ? sibling.nextElementSibling
        : sibling.previousElementSibling;
    }
    el = el.parentElement;
  }
}

/** Keep a few screens around the source anchor in live layout during a drag.
 * For scrolling, intrinsic heights preserve the scroll track and the browser
 * can reveal a skipped block immediately when it enters the viewport. */
export class FlowPreview {
  private hidden = new Set<HTMLElement>();
  private caret?: Node;
  private at?: Locator;
  private capacity = 0;
  constructor(private pages: HTMLElement) {}
  get active() {
    return !!this.caret;
  }

  focus(
    section: HTMLElement,
    at: Locator,
    width: number,
    height: number,
    style: ReaderStyleOptions,
    scroll: boolean
  ) {
    const caret =
      this.at === at && this.caret && section.contains(this.caret)
        ? this.caret
        : domPoint(section, at)?.node;
    if (!caret) return;
    const font = style.fontSize?.endsWith('px')
      ? parseFloat(style.fontSize)
      : 16;
    const capacity = Math.max(
      512,
      Math.ceil((width * height) / (Math.max(1, font) ** 2 * 0.6))
    );
    if (
      this.caret === caret &&
      this.capacity >= capacity &&
      this.capacity <= capacity * 3
    )
      return;
    this.clear();
    this.pages.dataset.reflowPreview = '';
    this.at = at;
    this.caret = caret;
    this.capacity = Math.ceil(capacity * 1.3);
    let first = boundary(this.pages, caret, this.capacity, false);
    let last = boundary(this.pages, caret, this.capacity * 2, true);
    const selection = this.pages.ownerDocument.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed) {
      const r = selection.getRangeAt(0);
      if (this.pages.contains(r.commonAncestorContainer)) {
        if (
          first.compareDocumentPosition(r.startContainer) &
          Node.DOCUMENT_POSITION_PRECEDING
        )
          first = r.startContainer;
        if (
          last.compareDocumentPosition(r.endContainer) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
          last = r.endContainer;
      }
    }
    outside(this.pages, first, false, this.hidden);
    outside(this.pages, last, true, this.hidden);
    if (scroll) {
      // Batch reads before writes so measuring a run of siblings costs one layout.
      const heights = Array.from(
        this.hidden,
        (el) => el.getBoundingClientRect().height
      );
      let i = 0;
      for (const el of this.hidden) {
        const h = heights[i++];
        if (h > 0) el.style.setProperty('--reflow-estimate', h + 'px');
      }
    }
    for (const el of this.hidden) el.dataset.reflowSkip = '';
  }

  clear() {
    delete this.pages.dataset.reflowPreview;
    for (const el of this.hidden) {
      delete el.dataset.reflowSkip;
      el.style.removeProperty('--reflow-estimate');
    }
    this.hidden.clear();
    this.caret = undefined;
    this.at = undefined;
  }

  /** Restore distant paragraphs in document order. In a long CSS column flow,
   * revealing the entire prefix in one layout can stall the next input event. */
  async restorePages(signal: AbortSignal, align: () => void) {
    const pending = Array.from(this.hidden).sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1
    );
    this.capacity = 0;
    const sliceChars = 6000;
    let chars = 0,
      started = performance.now();
    while (pending.length && !signal.aborted) {
      const el = pending.pop()!;
      const length = el.textContent?.length || 0;
      // An entire offscreen article may have been skipped as one element.
      if (length > sliceChars && el.childElementCount) {
        for (let i = el.children.length - 1; i >= 0; i--) {
          const child = el.children[i] as HTMLElement;
          child.dataset.reflowSkip = '';
          this.hidden.add(child);
          pending.push(child);
        }
      } else chars += length + 32;
      delete el.dataset.reflowSkip;
      this.hidden.delete(el);
      if (
        pending.length &&
        (chars >= sliceChars || performance.now() - started >= 6)
      ) {
        align();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        chars = 0;
        started = performance.now();
      }
    }
    if (!signal.aborted) this.clear();
  }
}
