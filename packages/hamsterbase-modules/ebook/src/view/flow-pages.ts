import type { Locator, ReaderStyleOptions, Rendition, SourcePoint } from '../types.js';
import type { IndexedBook, IndexedShard } from '../core/adapter.js';
import { shardIndex, shardIndexById } from '../core/positions.js';
import {
  domPoint,
  elementOf,
  pointAt,
  originalRangeText,
} from './selection.js';
import { joinParagraphs } from './paragraphs.js';
import { trimSource } from './chinese.js';
import { releaseSection, type Section } from './section.js';

// Each EPUB spine item is a separate publication document. Its storage shards
// flow continuously; the next document starts in a new reading column.
function newDocument(a?: IndexedShard, b?: IndexedShard) {
  return (
    a?.start.kind === 'entry' &&
    b?.start.kind === 'entry' &&
    a.start.href !== b.start.href
  );
}
interface WindowStart {
  at: Locator;
  trim?: 'before' | 'after';
  base: number;
}
export interface WindowSettings {
  width: number;
  height: number;
  double: boolean;
  style: ReaderStyleOptions;
  rendition: Rendition;
}
interface Sources {
  index(): IndexedBook;
  load(info: IndexedShard, signal?: AbortSignal): Promise<Section>;
  mounted: Map<string, Section>;
  limit: number;
  signal: AbortSignal;
}

/** Lay consecutive storage shards into one bounded CSS column flow. Anchors keep
 * the unfinished last column continuous when the mounted window advances. */
export class FlowPages {
  private start!: WindowStart;
  private history: { start: WindowStart; column: number }[] = [];
  private column = 0;
  private firstId = '';
  private firstPage!: Locator;
  private lastId = '';
  private stride = 1;
  private span = 1;
  private gap = 0;
  private vertical = false;
  private reverse = false;
  private pagesCount = 1;
  private anchor?: { at: Locator; range: Range };
  constructor(
    private pages: HTMLElement,
    private port: HTMLElement,
    private source: Sources
  ) {}

  private configure(settings: WindowSettings) {
    const { width, height, style, rendition } = settings;
    const writing =
      style.writingMode && style.writingMode !== 'auto'
        ? style.writingMode
        : rendition.writingMode;
    this.vertical = writing.startsWith('vertical');
    this.reverse = rendition.pageProgression === 'rtl';
    Object.assign(this.port.style, {
      padding: style.padding || '0',
      overflow: 'hidden',
    });
    const p = this.port.ownerDocument.defaultView!.getComputedStyle(this.port);
    const horizontal = parseFloat(p.paddingLeft) + parseFloat(p.paddingRight);
    const vertical = parseFloat(p.paddingTop) + parseFloat(p.paddingBottom);
    const innerW = Math.max(1, width - horizontal),
      innerH = Math.max(1, height - vertical);
    this.span = this.vertical ? innerH : innerW;
    this.gap = settings.double
      ? Math.max(20, this.vertical ? vertical : horizontal)
      : this.vertical
      ? vertical
      : horizontal;
    this.stride = this.span + this.gap;
    this.pages.className = 'flow-pages';
    Object.assign(this.pages.style, {
      width: innerW + 'px',
      height: innerH + 'px',
      columnCount: settings.double ? '2' : '1',
      // Mobile WebKit can treat count:1 with an automatic width as a single
      // unfragmented block. Give it an explicit inline extent in this mode.
      columnWidth: settings.double ? 'auto' : this.span + 'px',
      columnGap: this.gap + 'px',
      writingMode: writing,
      direction: rendition.pageProgression,
      transform: '',
    });
    this.pages.style.setProperty('--page-content-height', innerH + 'px');
  }
  private measure() {
    const extent = this.vertical
      ? this.pages.scrollHeight
      : this.pages.scrollWidth;
    this.pagesCount = Math.max(
      1,
      Math.ceil((extent + this.gap - 1) / this.stride)
    );
  }
  private place(n: number) {
    this.column = Math.max(0, Math.min(this.pagesCount - 1, n));
    const delta = this.stride * this.column * (this.reverse ? 1 : -1);
    this.pages.style.transform =
      (this.vertical ? 'translateY(' : 'translateX(') + delta + 'px)';
  }
  // A partially filled last screen can change when its following shard is
  // joined. Only preview a translation if step() will keep this exact window.
  previewOffset(direction: number, double: boolean) {
    const next = this.column + direction;
    if (next < 0 || next >= this.pagesCount) return;
    if (direction > 0 && next === this.pagesCount - 1) {
      const shards = this.source.index().shards;
      const last = shardIndexById(shards, this.lastId);
      const following = shards[last + 1];
      if (
        following?.kind === 'flow' &&
        (double || !newDocument(shards[last], following))
      )
        return;
    }
    return direction * this.stride * (this.reverse ? 1 : -1);
  }
  private group(r: DOMRect, root: DOMRect, columns = 1) {
    const distance = this.vertical
      ? this.reverse
        ? root.bottom - (r.top + r.bottom) / 2
        : (r.top + r.bottom) / 2 - root.top
      : this.reverse
      ? root.right - (r.left + r.right) / 2
      : (r.left + r.right) / 2 - root.left;
    return Math.max(0, Math.floor(((distance + 0.1) * columns) / this.stride));
  }
  private groupRange(r: DOMRect, root: DOMRect, columns = 1): [number, number] {
    let dMin: number, dMax: number;
    if (this.vertical) {
      if (this.reverse) {
        dMin = root.bottom - r.bottom;
        dMax = root.bottom - r.top;
      } else {
        dMin = r.top - root.top;
        dMax = r.bottom - root.top;
      }
    } else if (this.reverse) {
      dMin = root.right - r.right;
      dMax = root.right - r.left;
    } else {
      dMin = r.left - root.left;
      dMax = r.right - root.left;
    }
    const factor = columns / this.stride;
    const min = Math.max(0, Math.floor((dMin - 1 + 0.1) * factor));
    const max = Math.max(0, Math.floor((dMax + 1 + 0.1) * factor));
    return [min, max];
  }
  private groupAt(at: Locator, section: Section) {
    if (
      this.anchor?.at !== at ||
      !section.el.contains(this.anchor.range.startContainer)
    ) {
      const point = domPoint(section.el, at);
      if (!point) return this.column;
      const range = this.pages.ownerDocument.createRange();
      range.setStart(point.node, point.index);
      // At a column break a collapsed caret can have boxes on both pages.
      // Measure the saved character so reopening lands on its own page.
      if (
        point.node.nodeType === 3 &&
        point.index < (point.node as Text).length
      )
        range.setEnd(point.node, point.index + 1);
      else range.collapse(true);
      this.anchor = { at, range };
    }
    const { range } = this.anchor;
    // A collapsed caret has no box in an image-only paragraph. Measure
    // the same visible element that firstIn used to record the page start.
    const node = range.startContainer;
    const element = node.nodeType === 1 ? (node as Element) : undefined;
    const rect = element
      ? (element.querySelector('img, svg, hr') || element).getBoundingClientRect()
      : range.getBoundingClientRect();
    return rect.width || rect.height
      ? this.group(rect, this.pages.getBoundingClientRect())
      : 0;
  }
  private append(
    shard: IndexedShard,
    section: Section,
    previous?: Section,
    separate = false
  ) {
    if (separate) section.el.style.breakBefore = 'column';
    this.source.mounted.set(shard.id, section);
    this.pages.append(section.el);
    if (previous && !separate) joinParagraphs(previous.el, section.el);
    this.lastId = shard.id;
    this.measure();
  }

  /** Reuse the live text nodes so native selection, images and the reading
   * anchor survive a resize. Column numbers from the old geometry are invalid. */
  reflow(at: Locator, settings: WindowSettings) {
    // Changing displayed text may have reset the cached DOM Range.
    this.anchor = undefined;
    this.configure(settings);
    this.align(at);
    this.history = [];
    this.start.base = 0;
  }
  align(at: Locator) {
    this.measure();
    const shards = this.source.index().shards;
    const id = shards[shardIndex(shards, at.source)]?.id;
    const section = this.source.mounted.get(id);
    this.place(section ? this.groupAt(at, section) : this.column);
  }

  /** Extend only an underfilled viewport and its next screen. The displayed
   * window remains usable while the worker fetches a neighbouring shard. */
  async fill(at: Locator, settings: WindowSettings, signal: AbortSignal) {
    this.align(at);
    if (this.start.trim === 'after') return;
    while (
      !signal.aborted &&
      this.pagesCount <= this.column + 2 &&
      this.source.mounted.size < this.source.limit
    ) {
      const shards = this.source.index().shards;
      const last = shardIndexById(shards, this.lastId);
      const next = shards[last + 1],
        previous = this.source.mounted.get(this.lastId);
      if (!previous || !next || next.kind !== 'flow') return;
      const capacity = settings.double ? 2 : 1;
      const separate = newDocument(shards[last], next);
      const first = shardIndexById(shards, this.firstId);
      if (
        (previous.mediaPage && this.source.mounted.size >= capacity) ||
        (separate &&
          (capacity === 1 || newDocument(shards[first], shards[last])))
      )
        return;
      const section = await this.source.load(next, signal);
      if (signal.aborted) {
        releaseSection(section);
        return;
      }
      this.append(next, section, previous, separate);
      this.align(at);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  private firstIn(group: number, columns = 1): Locator | undefined {
    const doc = this.pages.ownerDocument,
      root = this.pages.getBoundingClientRect();
    const walker = doc.createTreeWalker(this.pages, 5); // Elements and text, in reading order.
    const range = doc.createRange(),
      shards = this.source.index().shards;
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (node.nodeType === 1) {
        const el = node as HTMLElement;
        const tag = el.tagName;
        if (
          tag === 'IMG' ||
          tag === 'SVG' ||
          tag === 'HR' ||
          /^(IMG|SVG|HR)$/i.test(tag)
        ) {
          const rect = el.getBoundingClientRect();
          if (
            rect.width &&
            rect.height &&
            this.group(rect, root, columns) === group
          )
            return pointAt(el, 0, shards);
        }
        continue;
      }
      const value = node.textContent || '';
      if (!value.trim()) continue;
      range.selectNodeContents(node);
      const bounds = range.getBoundingClientRect();
      if (!bounds.width || !bounds.height) continue;
      const [minG, maxG] = this.groupRange(bounds, root, columns);
      if (maxG < group || minG > group) continue;
      const rects = range.getClientRects();
      let hit = false;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (r.width && r.height && this.group(r, root, columns) === group) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
      let lo = 0,
        hi = value.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        range.setStart(node, mid);
        range.setEnd(node, mid + 1);
        if (this.group(range.getBoundingClientRect(), root, columns) < group)
          lo = mid + 1;
        else hi = mid;
      }
      return pointAt(node, lo, shards);
    }
  }
  private trim(section: HTMLElement, loc: Locator, side: 'before' | 'after') {
    const p = domPoint(section, loc);
    if (!p) return;
    const doc = section.ownerDocument,
      range = doc.createRange();
    range.selectNodeContents(section);
    const block = elementOf(p.node)?.closest<HTMLElement>('[data-hb-o]');
    if (side === 'before') {
      if (block && p.node.nodeType === 3) {
        const prefix = doc.createRange();
        prefix.selectNodeContents(block);
        prefix.setEnd(p.node, p.index);
        const skip = originalRangeText(prefix).length;
        const translated = elementOf(p.node)?.closest<HTMLElement>(
          '[data-translation]'
        );
        if (translated) translated.dataset.base = String(p.index);
        if (skip) {
          block.dataset.hbBase = String(skip);
          block.dataset.continued = '';
        }
        if (block.localName === 'span')
          block.closest('p')?.setAttribute('data-continued', '');
      }
      if (p.node.nodeType === 1) range.setEndBefore(p.node);
      else range.setEnd(p.node, p.index);
    } else {
      if (p.node.nodeType === 1) range.setStartBefore(p.node);
      else range.setStart(p.node, p.index);
    }
    if (!section.contains(range.commonAncestorContainer)) return;
    const skipped = side === 'before' ? originalRangeText(range).length : 0;
    trimSource(p.node, p.index, side, this.source.index().metadata.language);
    range.deleteContents();
    section.dataset.hbTrimVer = String(
      (Number(section.dataset.hbTrimVer) || 0) + 1
    );
    return skipped;
  }
  private async display(
    start: WindowStart,
    settings: WindowSettings,
    forceColumn?: number,
    mediaBack = false
  ) {
    this.start = start;
    this.anchor = undefined;
    for (const section of this.source.mounted.values()) releaseSection(section);
    this.source.mounted.clear();
    this.pages.replaceChildren();
    this.configure(settings);
    const { at, trim } = start;
    const info = () => this.source.index().shards;
    const focus = Math.max(0, shardIndex(info(), at.source));
    const focusInfo = info()[focus];
    const stopAtShardStart =
      trim === 'after' &&
      !at.source.char &&
      at.source.kind !== 'page' &&
      focusInfo.start.kind !== 'page' &&
      at.source.offset <= focusInfo.start.offset;
    let i = stopAtShardStart ? Math.max(0, focus - 1) : focus;
    const backLimit = mediaBack ? (settings.double ? 2 : 1) : this.source.limit;
    if (trim === 'after') {
      let documents = 1;
      while (
        i > 0 &&
        focus - i + (stopAtShardStart ? 0 : 1) < backLimit &&
        info()[i - 1].kind === 'flow'
      ) {
        if (
          newDocument(info()[i - 1], info()[i]) &&
          ++documents > (settings.double ? 2 : 1)
        )
          break;
        i--;
      }
    }
    const first = info()[i];
    this.firstId = first.id;
    // The navigation target may be inside the window, or just past its end
    // when paging backwards. Only a trimmed prefix changes the first page.
    this.firstPage = trim === 'before' ? at : { v: 1, source: first.start };
    let selected = 0;
    let previous: Section | undefined;
    let previousShard: IndexedShard | undefined,
      documents = 1;
    while (this.source.mounted.size < this.source.limit) {
      const shard = info()[i];
      if (!shard || shard.kind !== 'flow') break;
      const nextDocument = newDocument(previousShard, shard);
      if (nextDocument && ++documents > (settings.double ? 2 : 1)) break;
      const section = await this.source.load(shard);
      if (this.source.signal.aborted) {
        releaseSection(section);
        return;
      }
      const isFocus = shard.id === info()[shardIndex(info(), at.source)]?.id;
      if (isFocus && trim) {
        section.textStart = this.trim(section.el, at, trim);
        if (trim === 'before') section.visibleFrom = at;
        else section.visibleUntil = at;
      }
      this.append(shard, section, previous, nextDocument);
      previous = section;
      previousShard = shard;
      if (isFocus && !trim && forceColumn === undefined)
        selected = this.groupAt(at, section);
      if (
        trim !== 'after' &&
        section.mediaPage &&
        this.source.mounted.size >= (settings.double ? 2 : 1)
      )
        break;
      if (
        trim === 'after'
          ? isFocus || (stopAtShardStart && info()[i + 1]?.id === focusInfo.id)
          : this.pagesCount > (forceColumn ?? selected) + 1
      )
        break;
      const nextIdx = shardIndexById(info(), shard.id) + 1;
      if (nextIdx <= i) break;
      i = nextIdx;
    }
    this.place(
      forceColumn ?? (trim === 'after' ? this.pagesCount - 1 : selected)
    );
  }
  get trimmed() {
    return this.start.trim === 'before';
  }
  get needsPreviousWindow() {
    return this.column === 0 && this.history.length === 0;
  }
  async open(
    at: Locator,
    settings: WindowSettings,
    window?: { origin: SourcePoint; trimmed: boolean; offset: number }
  ) {
    this.history = [];
    if (!window) return this.display({ at, base: 0 }, settings);
    await this.display(
      {
        at: { v: 1, source: window.origin },
        trim: window.trimmed ? 'before' : undefined,
        base: 0,
      },
      settings,
      Math.floor(window.offset / (settings.double ? 2 : 1))
    );
  }
  locationAt(offset: number) {
    const column = this.column + offset;
    if (column === 0) return this.firstPage;
    return this.firstIn(column) || this.start.at;
  }
  get location() {
    return this.locationAt(0);
  }
  /** Record individual leaves, excluding an empty second column in a spread. */
  pageStarts(double: boolean) {
    this.measure();
    const first = this.location;
    const second = double && this.firstIn(this.column * 2 + 1, 2);
    return second ? [first.source, second.source] : [first.source];
  }
  get screen() {
    return {
      current: this.start.base + this.column + 1,
      total: this.start.base + this.pagesCount,
    };
  }
  get pageFromStart() {
    // 跳章后本地列号从零重新计算，只有从书首排起的窗口可直接当作全书页码。
    if (!this.start.trim && this.firstId === this.source.index().shards[0]?.id)
      return this.column + 1;
  }
  canStep(direction: number) {
    if (direction < 0)
      return (
        this.column > 0 ||
        this.history.length > 0 ||
        this.start.trim === 'before' ||
        this.source.index().shards[0]?.id !== this.firstId
      );
    const shards = this.source.index().shards;
    return (
      this.column + 1 < this.pagesCount ||
      this.start.trim === 'after' ||
      shards[shards.length - 1]?.id !== this.lastId
    );
  }
  /** Install a prepared window without loading or measuring its contents again. */
  adopt(previous: FlowPages) {
    for (const section of previous.source.mounted.values())
      releaseSection(section);
    previous.source.mounted.clear();
    for (const [id, section] of this.source.mounted)
      previous.source.mounted.set(id, section);
    this.source.mounted.clear();
    previous.pages.style.cssText = this.pages.style.cssText;
    previous.pages.replaceChildren(...this.pages.children);
    this.source = previous.source;
    this.pages = previous.pages;
    this.port = previous.port;
  }

  async step(
    direction: number,
    settings: WindowSettings,
    target: FlowPages = this
  ): Promise<Locator | undefined> {
    const shards = this.source.index().shards;
    if (this.previewOffset(direction, settings.double) !== undefined) {
      this.place(this.column + direction);
      return;
    }
    if (target !== this) target.history = this.history.slice();
    if (direction < 0 && target.history.length) {
      const back = target.history.pop()!;
      await target.display(back.start, settings, back.column);
      return;
    }
    const first = shardIndexById(shards, this.firstId),
      last = shardIndexById(shards, this.lastId);
    const following = shards[last + 1];
    if (direction > 0) {
      const next = this.column + 1;
      if (this.start.trim === 'after' && next >= this.pagesCount) {
        target.history.push({ start: this.start, column: this.column });
        await target.display(
          { at: this.start.at, trim: 'before', base: this.screen.current },
          settings
        );
        return;
      }
      if (!following) return;
      if (following.kind !== 'flow') return { v: 1, source: following.start };
      const at = next < this.pagesCount ? this.firstIn(next) : undefined;
      target.history.push({ start: this.start, column: this.column });
      if (target.history.length > 64) target.history.shift();
      await target.display(
        {
          at: at || { v: 1, source: following.start },
          trim: at ? 'before' : undefined,
          base: this.screen.current,
        },
        settings
      );
    } else {
      const previous = shards[first - 1];
      if (!previous && this.start.trim !== 'before') return;
      if (previous && previous.kind !== 'flow')
        return { v: 1, source: previous.start };
      const before =
        this.start.trim === 'before'
          ? this.start.at
          : { v: 1 as const, source: shards[first].start };
      await target.display(
        { at: before, trim: 'after', base: 0 },
        settings,
        undefined,
        this.source.mounted.get(this.firstId)?.mediaPage
      );
    }
  }
}
