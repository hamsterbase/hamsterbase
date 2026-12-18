import type {
  BookImageSelection,
  BookSelection,
  SelectionEdge,
  BookView,
  CreateViewOptions,
  Locator,
  MemoryBudgets,
  ReaderTap,
  RelocateReason,
  ViewLocation,
} from '../types.js';
import { defaults, offsetOf, requireData } from '../core/common.js';
import type { IndexedBook, IndexedShard } from '../core/adapter.js';
import { shardIndex, shardIndexById } from '../core/positions.js';
import { BookCache } from '../core/cache.js';
import {
  applyReaderStyle,
  loadSection,
  releaseSection,
  type Section,
} from './section.js';
import { joinParagraphs, clearJoins, sectionBounds } from './paragraphs.js';
import { PdfPrerender } from './pdf-prerender.js';
import { canSlideColumns, PageTurn } from './page-turn.js';
import { dragPage } from './page-drag.js';
import { bindTouchControls, type TurnDrag } from './touch-controls.js';
import { touchSelection } from './touch-selection.js';
import { FlowPages } from './flow-pages.js';
import { paginate } from './pagination.js';
import { visibleRange } from './visible-range.js';
import { LayoutUpdates } from './layout-updates.js';
import { FlowPreview } from './flow-preview.js';
import { prepareChinese } from './chinese.js';
import { createScrollbars, listenForScroll } from './scroll-events.js';
import { listenForClicks } from './click-events.js';
import { anchorInset, reconcileWindow, windowRange } from './page-window.js';
import { validatePdfLayout, pdfGeometry, pdfLayoutKey } from './pdf-layout.js';
import { annotationAt, drawAnnotations } from './annotations.js';
import { listenForAnnotationClicks } from './annotation-clicks.js';
import {
  trackSelectionDrag,
  type SelectionNavigation,
} from './selection-drag.js';
import { readImage } from './image-selection.js';
import {
  applyFrameStyle,
  createReadingFrame,
  fitPageSurface,
  hostRect,
  layoutVersion,
  supportsFrameEvents,
} from './frame.js';
import {
  elementOf,
  pointAt,
  readSelection,
  watchSelection,
} from './selection.js';
import { events } from '../events.js';
export function mountBookView(
  o: CreateViewOptions,
  budgets: Required<MemoryBudgets> = defaults,
  cache?: BookCache,
  onDispose?: () => void
): BookView {
  const { book, container, selectionEdgeDelayMs = 5000 } = o,
    abort = new AbortController();
  requireData(
    Number.isInteger(selectionEdgeDelayMs) &&
      selectionEdgeDelayMs >= 0 &&
      selectionEdgeDelayMs <= 0x7fffffff,
    '选区边缘翻页等待时间无效'
  );
  requireData(
    o.zoom === undefined || (Number.isFinite(o.zoom) && o.zoom > 0),
    '缩放比例无效'
  );
  let mode = o.mode,
    zoom = o.zoom ?? 1,
    spread = o.spread || 'auto',
    pdfLayout = validatePdfLayout(o.pdfLayout || {}),
    style = { ...o.style },
    size = o.size,
    annotations = o.annotations || [],
    location: ViewLocation | undefined,
    disposed = false;
  let doc: Document,
    port: HTMLElement,
    pages: HTMLElement,
    overlay: HTMLElement,
    ready = false,
    moving = false;
  let center = 0,
    renderedMode = mode,
    flowPages: FlowPages | undefined,
    loadedIndex: IndexedBook,
    scrollFrame = 0,
    chain = Promise.resolve(),
    closing: Promise<void> | undefined,
    cacheTimer: ReturnType<typeof setTimeout> | undefined;
  const mounted = new Map<string, Section>(),
    heights = new Map<string, number>();
  const prerender =
    book.format === 'pdf'
      ? new PdfPrerender(mounted, load, budgets.viewDecodedImageBytes)
      : undefined;
  const relocated = events<ViewLocation>(),
    tapped = events<ReaderTap>(),
    selectionChanged = events<BookSelection | undefined>(),
    selectionEdge = events<SelectionEdge | undefined>(),
    external = events<string>(),
    selectedImage = events<BookImageSelection>(),
    annotationSelected = events<string>();
  const index = () => book.index as IndexedBook;
  const { surface, notes, frame, frameUrl, loaded } = createReadingFrame(
    container,
    style.cssText || '',
    abort.signal,
    true
  );
  const pageTurn = new PageTurn(notes, o.pageTurnAnimation);
  let scrollbars: ReturnType<typeof createScrollbars> | undefined;
  let gestureEnabled = !!o.pageTurnGesture,
    selectionOptions = o.touchSelection,
    touch: ReturnType<typeof touchSelection> | undefined,
    controls: ReturnType<typeof bindTouchControls> | undefined,
    swipe: TurnDrag | undefined;
  function cancelTurn() {
    controls?.cancel();
    swipe?.cancel();
    pageTurn.cancel();
  }
  function configureTouch() {
    controls?.configure(
      gestureEnabled &&
        mode === 'paginated' &&
        (index().rendition.layout !== 'fixed' || zoom <= 1),
      selectionOptions,
      pages.style.writingMode.startsWith('vertical'),
      index().rendition.pageProgression === 'rtl',
      pdfLayout.fit === 'width' || !!pairedPdf()
    );
  }
  let selectionWatcher: ReturnType<typeof watchSelection> | undefined;
  let nativeEvents = false;
  let drag: ReturnType<typeof trackSelectionDrag> | undefined;
  function selection() {
    if (!doc) return;
    return drag ? drag.read() : readSelection(doc, index().shards);
  }
  function canStep(direction: -1 | 1) {
    if (!ready || disposed || moving) return false;
    if (flowPages) return flowPages.canStep(direction);
    if (mode === 'scroll') {
      const css = doc.defaultView!.getComputedStyle(pages);
      return direction < 0
        ? port.scrollTop > parseFloat(css.paddingTop) + 1
        : port.scrollTop + port.clientHeight <
            port.scrollHeight - parseFloat(css.paddingBottom) - 1;
    }
    const stride = doublePage() ? 2 : 1;
    return !!index().shards[center - (center % stride) + direction * stride];
  }
  const selectionNavigation: SelectionNavigation = {
    delayMs: selectionEdgeDelayMs,
    mounted,
    shards: () => index().shards,
    canStep,
    async step(direction) {
      await step(direction, false);
      // Scrolling across a shard boundary can queue a window replacement.
      if (mode === 'scroll') await chain;
    },
    emit: selectionEdge.emit,
    refresh: () => selectionWatcher?.refresh(),
  };
  function observeSelection() {
    if (!pages || disposed) return;
    if (!selectionChanged.size && !selectionEdge.size) {
      drag?.dispose();
      selectionWatcher?.dispose();
      drag = selectionWatcher = undefined;
      return;
    }
    if (selectionWatcher) return;
    drag = trackSelectionDrag(frame, pages, {
      ...selectionNavigation,
      nativeEvents,
    });
    selectionWatcher = watchSelection(
      frame,
      nativeEvents,
      () => {
        drag?.update();
        return selection();
      },
      selectionChanged.emit,
      () => touch?.value
    );
  }
  function subscribeSelection(subscription: { dispose(): void }) {
    observeSelection();
    return {
      dispose() {
        subscription.dispose();
        observeSelection();
      },
    };
  }
  const extendPaper = o.pageTurnArea === 'container';
  const viewport = extendPaper ? surface : frame;
  const dimensions = () => ({
    w: Math.max(1, size?.width || viewport.clientWidth || container.clientWidth),
    h: Math.max(
      1,
      size?.height || viewport.clientHeight || container.clientHeight
    ),
  });
  const layout = new LayoutUpdates(previewLayout, finishLayout);
  function schedule(fn: () => Promise<void>, source?: 'swipe' | 'selection') {
    prerender?.pause();
    layout.hold();
    const result = chain
      .then(async () => {
        if (!disposed) {
          if (!source) cancelTurn();
          else if (source === 'selection') pageTurn.cancel();
          layout.flushPreview();
          await fn();
        }
      })
      .finally(() => layout.release());
    chain = result.catch(() => {});
    return result;
  }
  let observedWidth = 0,
    observedHeight = 0;
  function applyStyle() {
    applyFrameStyle(doc, style);
    if (extendPaper)
      port.style.setProperty(
        '--hb-turn-paper',
        style.turnBackground ?? style.background ?? ''
      );
    port.style.setProperty(
      '--hb-image-paper',
      book.format === 'pdf' || style.imageCss ? style.background ?? '' : ''
    );
  }
  function applyRoot() {
    surface.style.width = size ? size.width + 'px' : '100%';
    surface.style.height = size ? size.height + 'px' : '100%';
    if (extendPaper) fitPageSurface(container, frame, notes, port, mode === 'paginated');
    if (o.pageMargin) o.pageMargin.element.style.inset = port.style.inset || '0';
    applyStyle();
    const { w, h } = dimensions();
    observedWidth = w;
    observedHeight = h;
  }
  function sectionLayout() {
    const { w, h } = dimensions();
    return {
      mode,
      zoom,
      width: w,
      height: h,
      doublePage: doublePage(),
      pdfLayout,
      style,
    };
  }
  let prepareLinks: ReturnType<typeof listenForClicks>;
  async function load(
    info: IndexedShard,
    signal = abort.signal,
    stagedBytes = 0
  ) {
    const section = await loadSection(info, {
      translations: o.translations,
      book,
      port,
      budgets,
      signal,
      ...sectionLayout(),
      mountedBytes: () =>
        stagedBytes +
        Array.from(mounted.values()).reduce(
          (n, section) => n + section.bytes,
          0
        ),
    });
    prepareLinks?.(section.textRoot ?? section.el);
    return section;
  }
  const pairedPdf = () =>
    book.format === 'pdf' && o.translations?.mode === 'bilingual';
  const translated = () => o.translations && o.translations.mode !== 'original';
  const doublePage = () =>
    !pairedPdf() &&
    (mode === 'paginated' ||
      (spread === 'double' && book.index.rendition.layout === 'fixed')) &&
    (spread === 'double' ||
      (spread === 'auto' &&
        dimensions().w > 1.4 * dimensions().h &&
        dimensions().w >= 840)) &&
    (book.index.rendition.layout !== 'fixed' || budgets.viewMountedShards >= 2);
  const flowSettings = () => ({
    width: dimensions().w,
    height: dimensions().h,
    double: doublePage(),
    style,
    rendition: index().rendition,
  });
  let pagination: AbortController | undefined;
  let pageAt: Awaited<ReturnType<typeof paginate>> | 'failed';
  let measuredPage: ((at: Locator['source']) => number | undefined) | undefined;
  function resetPagination() {
    pagination?.abort();
    pagination = undefined;
    pageAt = undefined;
    measuredPage = undefined;
  }
  function startPagination() {
    if (
      !o.paginateBook ||
      !ready ||
      disposed ||
      pagination ||
      index().rendition.layout !== 'reflowable' ||
      index().completeness !== 'complete'
    )
      return;
    pagination = new AbortController();
    const { signal } = pagination;
    const timer = setTimeout(
      async () => {
        const lookup = await paginate(
          container.ownerDocument,
          book,
          flowSettings(),
          budgets,
          signal,
          translated() ? undefined : cache,
          o.translations,
          (measured) => {
            if (signal.aborted || !location) return;
            measuredPage = measured;
            if (location.measuredPage !== undefined) return;
            const current = measured(location.locator.source);
            if (!current) return;
            location = { ...location, reason: 'layout', measuredPage: current };
            relocated.emit(location);
          }
        ).catch(() => 'failed' as const);
        if (signal.aborted || !location) return;
        pageAt = lookup;
        if (typeof lookup === 'function') measuredPage = undefined;
        where('layout', location.locator);
      },
      translated() ? 600 : 100
    );
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }
  let heightPerCharacter = 0;
  // Unvisited PDF pages have no measured size yet. Use a stable estimate
  // from the initial page until each page's own dimensions become available.
  let pdfPageSize: IndexedShard['fixedSize'];
  function estimate(
    p: IndexedShard,
    geometry: ReturnType<typeof sectionLayout>
  ) {
    const size = p.fixedSize ?? pdfPageSize;
    return (
      heights.get(p.id) ||
      (size
        ? pdfGeometry(
            p.start.kind === 'page' ? p.start.page : 1,
            size,
            {
              width:
                geometry.width / (geometry.doublePage || pairedPdf() ? 2 : 1),
              height: geometry.height,
            },
            book.format === 'pdf' ? pdfLayout : {},
            geometry.mode,
            geometry.zoom
          ).clipHeight
        : Math.max(
            80,
            p.chars.value *
              (heightPerCharacter || 25 / Math.max(12, geometry.width / 12))
          ))
    );
  }
  function rowHeight(
    shards: readonly IndexedShard[],
    i: number,
    geometry: ReturnType<typeof sectionLayout>
  ) {
    const left = estimate(shards[i], geometry);
    return geometry.doublePage && shards[i + 1]
      ? Math.max(left, estimate(shards[i + 1], geometry))
      : left;
  }
  function where(reason: RelocateReason, preferred?: Locator) {
    if (disposed || !ready) return;
    if (reason !== 'layout' && !touch?.turning) touch?.clear();
    configureTouch();
    const ix = index(),
      { w, h } = dimensions(),
      rect = port.getBoundingClientRect();
    let loc = preferred || flowPages?.location;
    if (!loc) {
      const ordered = Array.from(
        pages.querySelectorAll<HTMLElement>('article[data-shard]'),
        (el) => mounted.get(el.dataset.shard!)!
      );
      const candidates = ordered.filter((s) => {
        const r = sectionBounds(s.el);
        return (
          r.bottom > rect.top &&
          r.top < rect.bottom &&
          r.right > rect.left &&
          r.left < rect.right
        );
      });
      // 短末页滚到底时，视口顶部仍可能是上一页的页尾。
      const last = candidates[candidates.length - 1];
      const atPdfEnd =
        book.format === 'pdf' &&
        mode === 'scroll' &&
        port.scrollTop > 0 &&
        port.scrollTop + port.clientHeight >= port.scrollHeight - 1 &&
        last?.el.dataset.shard === ix.shards[ix.shards.length - 1]?.id;
      const section = atPdfEnd ? last : candidates[0];
      if (!section) return;
      const infoIdx = shardIndexById(ix.shards, section.el.dataset.shard!);
      const info = infoIdx >= 0 ? ix.shards[infoIdx] : undefined;
      if (!info) return;
      if (info.start.kind === 'page') {
        const r = (section.pdfPage || section.el).getBoundingClientRect();
        const clip = section.el.getBoundingClientRect();
        loc = {
          v: 1,
          source: {
            ...info.start,
            x: Math.min(
              1,
              Math.max(0, (Math.max(rect.left, clip.left) - r.left) / r.width)
            ),
            y: Math.min(
              1,
              Math.max(0, (Math.max(rect.top, clip.top) - r.top) / r.height)
            ),
          },
        };
      } else {
        const visible = Array.from(
          section.el.querySelectorAll<HTMLElement>('[data-hb-o]')
        ).find((n) =>
          Array.from(n.getClientRects()).some(
            (r) =>
              r.bottom > rect.top + 1 &&
              r.top < rect.top + h &&
              r.right > rect.left + 1 &&
              r.left < rect.left + w
          )
        );
        const caret = (
          doc as Document & {
            caretRangeFromPoint?: (x: number, y: number) => Range | null;
          }
        ).caretRangeFromPoint;
        const r = visible?.getBoundingClientRect(),
          range =
            r &&
            caret?.call(
              doc,
              Math.max(2, Math.min(w - 2, r.left + 2)),
              Math.max(2, Math.min(h - 2, r.top + 4))
            );
        if (range && section.el.contains(range.startContainer))
          loc = pointAt(range.startContainer, range.startOffset, ix.shards);
        if (!loc)
          loc = {
            v: 1,
            source: {
              ...info.start,
              offset: Number(visible?.dataset.hbO ?? offsetOf(info.start)),
            },
          };
      }
    }
    startPagination();
    location = {
      locator: loc,
      reason,
      scroll:
        mode === 'scroll'
          ? { top: port.scrollTop, height: port.clientHeight }
          : undefined,
      ...(o.paginateBook && ix.rendition.layout === 'reflowable'
        ? {
            measuredPage:
              measuredPage?.(loc.source) ??
              (!doublePage() && mode === 'paginated'
                ? flowPages?.pageFromStart
                : mode === 'scroll' && port.scrollTop === 0
                ? 1
                : undefined),
            pagination:
              typeof pageAt === 'function'
                ? pageAt(loc.source)
                : pageAt ?? 'pending',
          }
        : {}),
      logicalPage: {
        current: book.locatorToPage(loc),
        total: ix.pages.total,
        exact: ix.pages.exact,
      },
      ...(mode === 'paginated'
        ? {
            screenPage:
              ix.rendition.layout === 'fixed'
                ? {
                    current: Math.floor(center / (doublePage() ? 2 : 1)) + 1,
                    total: Math.ceil(ix.shards.length / (doublePage() ? 2 : 1)),
                  }
                : flowPages?.screen,
          }
        : {}),
    };
    relocated.emit(location);
    selectionWatcher?.refresh();
  }
  let marks: ReturnType<typeof drawAnnotations> = [];
  let preparedTargets: WeakSet<Section> | undefined;
  function mark(offset?: number) {
    scrollbars?.(style.color);
    o.translations?.updateProgress(port);
    if (
      !overlay ||
      (!annotations.length && !overlay.firstChild && !preparedTargets)
    )
      return;
    if (!nativeEvents) preparedTargets ??= new WeakSet();
    const bounds = port.getBoundingClientRect();
    if (offset) {
      // The live text and its annotations move together during a slide.
      if (pages.style.writingMode.startsWith('vertical')) {
        bounds.y -= Math.max(0, offset);
        bounds.height += Math.abs(offset);
      } else {
        bounds.x -= Math.max(0, offset);
        bounds.width += Math.abs(offset);
      }
    }
    overlay.style.overflow = offset ? 'visible' : '';
    marks = drawAnnotations(
      overlay,
      notes,
      port,
      index().shards,
      annotations,
      mounted,
      preparedTargets,
      bounds
    );
    if (!annotations.length) preparedTargets = undefined;
  }
  function layoutKey() {
    const { imageCss: _imageCss, ...layoutStyle } = style;
    const pdf = book.format === 'pdf';
    return JSON.stringify([
      dimensions(),
      mode,
      pdf ? undefined : [layoutVersion, layoutStyle],
      zoom,
      spread,
      pdf ? pdfLayoutKey(pdfLayout, mode) : undefined,
    ]);
  }
  function remember() {
    if (!cache?.enabled || translated()) return;
    clearTimeout(cacheTimer);
    cacheTimer = setTimeout(async () => {
      const key = layoutKey(),
        measured = Array.from(heights);
      const saved =
        (await cache.get<{ key: string; heights: [string, number][] }[]>(
          'layouts'
        )) || [];
      await cache.set(
        'layouts',
        [
          { key, heights: measured },
          ...saved.filter((g) => g.key !== key),
        ].slice(0, 3)
      );
    }, 250);
  }
  const topSpacer = container.ownerDocument.createElement('div'),
    bottomSpacer = container.ownerDocument.createElement('div');
  topSpacer.dataset.spacer = bottomSpacer.dataset.spacer = '';
  function configureWindow() {
    const pair = doublePage(),
      ix = index();
    port.style.padding = '';
    port.style.overflow =
      mode === 'paginated' && zoom <= 1 && pdfLayout.fit !== 'width'
        ? 'hidden'
        : 'auto';
    const scrollFlow = mode === 'scroll' && ix.rendition.layout !== 'fixed';
    const scrollPadding = scrollFlow && style.padding ? style.padding : '';
    const hasScrollPadding =
      !!scrollPadding && (parseFloat(scrollPadding) !== 0 || /[^0-9.px\s]/i.test(scrollPadding));
    // Auto margins center the actual spread, but collapse when zooming past
    // the viewport so the top and left edges remain reachable.
    const centerPages =
      mode === 'paginated' &&
      book.format === 'pdf' &&
      pdfLayout.fit !== 'width';
    port.style.display = centerPages ? 'grid' : '';
    pages.className = scrollFlow ? 'scroll-flow' : '';
    Object.assign(pages.style, {
      padding: scrollPadding,
      paddingBlockStart: hasScrollPadding
        ? `max(48px, ${scrollPadding})`
        : '',
      paddingBlockEnd: hasScrollPadding
        ? `max(35vh, ${scrollPadding})`
        : '',
      display: pair ? 'grid' : 'block',
      margin: centerPages ? 'auto' : '',
      width: centerPages ? 'max-content' : '',
      gridTemplateColumns: pair
        ? centerPages
          ? 'repeat(2,max-content)'
          : 'repeat(2,minmax(50%,max-content))'
        : '',
      alignItems: pair ? (centerPages ? 'center' : 'start') : '',
      direction: pair ? ix.rendition.pageProgression : '',
    });
  }
  function compensate(
    info: IndexedShard,
    loc: Locator,
    inset = { x: 0, y: 0 }
  ) {
    const section = mounted.get(info.id);
    if (!section) return;
    const point = anchorInset(port, section, info, loc);
    port.scrollTop += point.y - inset.y;
    if (section.el.className === 'fixed' && (zoom > 1 || !doublePage()))
      port.scrollLeft += point.x - inset.x;
    rememberProgrammaticScroll();
  }
  function visibleInset(info: IndexedShard, loc: Locator) {
    const section = mounted.get(info.id);
    if (!section?.el.isConnected) return;
    const inset = anchorInset(port, section, info, loc);
    // 长段落的起点可能远在屏幕上方。滚动后的后台排版必须保留这个负偏移。
    const scrolledText =
      mode === 'scroll' &&
      location?.scroll &&
      loc.source.kind !== 'page' &&
      sectionBounds(section.el).bottom > port.getBoundingClientRect().top;
    if ((!scrolledText && inset.y < -32) || inset.y >= port.clientHeight)
      inset.y = 0;
    if (inset.x < -32 || inset.x >= port.clientWidth) inset.x = 0;
    return inset;
  }
  function measureWindow(needed: readonly IndexedShard[], pair: boolean) {
    const boxes = needed.map((p) => sectionBounds(mounted.get(p.id)!.el));
    let measured = 0,
      chars = 0;
    needed.forEach((p, i) => {
      const height = Math.max(
        1,
        !pair && boxes[i + 1]
          ? boxes[i + 1].top - boxes[i].top
          : boxes[i].height
      );
      heights.set(p.id, height);
      if (p.kind === 'flow' && p.chars.value >= 160) {
        measured += height;
        chars += p.chars.value;
      }
    });
    if (chars) heightPerCharacter = measured / chars;
  }
  async function updateSpacers(
    shards: readonly IndexedShard[],
    start: number,
    end: number,
    signal: AbortSignal
  ) {
    const geometry = sectionLayout(),
      stride = geometry.doublePage ? 2 : 1;
    let top = 0,
      bottom = 0,
      slice = performance.now();
    for (let i = 0; i < shards.length; i += stride) {
      if (i < start) top += rowHeight(shards, i, geometry);
      else if (i >= end) bottom += rowHeight(shards, i, geometry);
      if (i % 256 === 0 && performance.now() - slice > 5) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        slice = performance.now();
      }
    }
    for (const [el, height] of [
      [topSpacer, top],
      [bottomSpacer, bottom],
    ] as const) {
      el.style.gridColumn = geometry.doublePage ? '1 / -1' : '';
      el.style.height = height + 'px';
    }
  }
  async function render(
    target: Locator,
    reason: RelocateReason,
    lastColumn = false,
    signal = abort.signal,
    prepared?: Map<string, Section>
  ) {
    if (disposed || signal.aborted) return;
    const foreground = signal === abort.signal;
    prerender?.pause();
    if (foreground) moving = true;
    try {
      const resolved = await book.resolve(target, signal);
      if (!foreground && !signal.aborted) readScroll();
      if (signal.aborted) return;
      loadedIndex = index();
      const ix = loadedIndex,
        loc = resolved.locator;
      const targetIndex = Math.max(0, shardIndexById(ix.shards, resolved.shardId));
      renderedMode = mode;
      if (mode === 'paginated' && ix.shards[targetIndex].kind === 'flow') {
        center = targetIndex;
        if (!flowPages) {
          pages.style.cssText = '';
          flowPages = new FlowPages(pages, port, {
            index,
            load,
            mounted,
            signal: abort.signal,
            limit: Math.max(1, Math.min(5, budgets.viewMountedShards)),
          });
        }
        await flowPages.open(
          loc,
          flowSettings(),
          typeof pageAt === 'function' ? pageAt.windowAt(loc.source) : undefined
        );
        if (signal.aborted) return;
        loadedIndex = index();
        ready = true;
        where(reason, loc);
        mark();
        return;
      }
      if (flowPages) {
        for (const section of mounted.values()) releaseSection(section);
        mounted.clear();
        flowPages = undefined;
        pages.style.cssText = '';
      }
      const info = ix.shards[targetIndex],
        inset = reason === 'layout' ? visibleInset(info, loc) : undefined,
        pair = doublePage(),
        stride = pair ? 2 : 1;
      const jumped =
        reason === 'navigation' &&
        Math.abs(Math.floor(targetIndex / stride) - Math.floor(center / stride)) > 1;
      if (book.format === 'pdf') pdfPageSize ??= info.fixedSize;
      const { start, end } = windowRange(
        ix.shards.length,
        targetIndex,
        Math.max(1, Math.min(5, budgets.viewMountedShards)),
        mode,
        pair
      );
      const needed = ix.shards.slice(start, end),
        ids = new Set(needed.map((p) => p.id));
      const oldOrder = pages.querySelectorAll<HTMLElement>(
        'article[data-shard]'
      );
      const changed =
        oldOrder.length !== needed.length ||
        needed.some((p, i) => oldOrder[i].dataset.shard !== p.id);
      function evict() {
        for (const [id, section] of mounted) {
          if (ids.has(id)) continue;
          mounted.delete(id);
          if (prerender) prerender.retain(id, section);
          else releaseSection(section);
        }
      }
      if (!prerender) evict();
      const staged = new Map<string, Section>();
      try {
        let bytes = 0;
        for (const p of needed) {
          if (!mounted.has(p.id)) {
            const s =
              prepared?.get(p.id) ??
              prerender?.take(p.id) ??
              (await load(p, signal, bytes));
            prepared?.delete(p.id);
            staged.set(p.id, s);
            if (!foreground && !signal.aborted) readScroll();
            if (signal.aborted) return;
            bytes += s.bytes;
          }
        }
        if (prerender) {
          // Keep the old page visible until the entire destination spread
          // has decoded, even on a cache miss or with prefetch disabled.
          if (ready && reason !== 'layout' && targetIndex !== center) {
            const first = pair ? targetIndex - (targetIndex % 2) : targetIndex;
            for (const p of ix.shards.slice(first, first + (pair ? 2 : 1))) {
              const section = staged.get(p.id) ?? mounted.get(p.id);
              await section?.tiles?.refresh(signal, 'prepare');
              if (signal.aborted) return;
            }
          }
          prerender.plan(
            ix.shards,
            targetIndex,
            pair,
            pdfLayout.prerenderPages ?? 2
          );
          evict();
        }
        center = targetIndex;
        // A translation may have finished while the PDF page was detached.
        if (prerender && translated()) {
          const geometry = sectionLayout();
          for (const section of staged.values()) section.fit?.(geometry);
        }
        // Rejoin boundary paragraphs only when their neighbours actually change.
        for (const [id, s] of staged) mounted.set(id, s);
        staged.clear();
        configureWindow();
        let previous: HTMLElement | undefined;
        const children = needed.map((p) => {
          const el = mounted.get(p.id)!.el;
          if (changed && el.className === 'flow') {
            clearJoins(el);
            if (previous) joinParagraphs(previous, el);
            previous = el;
          } else previous = undefined;
          return el;
        });
        if (mode === 'scroll') {
          children.unshift(topSpacer);
          children.push(bottomSpacer);
        }
        reconcileWindow(pages, children);
      } finally {
        for (const section of staged.values()) releaseSection(section);
      }
      if (mode === 'scroll') {
        measureWindow(needed, pair);
        await updateSpacers(ix.shards, start, end, signal);
        if (signal.aborted) return;
      }
      let targetInset = inset;
      if (!targetInset && mode === 'scroll') {
        const paddingTop =
          parseFloat(doc.defaultView!.getComputedStyle(pages).paddingTop) || 0;
        const source = loc.source;
        const atBookStart =
          targetIndex === 0 &&
          (source.kind === 'page'
            ? !source.y && source.char === undefined
            : offsetOf(source) === offsetOf(info.start) &&
              !source.char &&
              !loc.text);
        if (atBookStart && paddingTop > 0) {
          targetInset = { x: 0, y: paddingTop };
        } else if (
          book.format === 'pdf' &&
          source.kind === 'page' &&
          !source.y &&
          source.char === undefined &&
          paddingTop > 2
        ) {
          // Leave a clean desk strip above the navigated PDF page without pulling the previous page into view.
          targetInset = { x: 0, y: Math.min(10, paddingTop - 2) };
        }
      }
      compensate(info, loc, targetInset);
      for (const [id, section] of mounted) {
        await section.tiles?.refresh(
          signal,
          prerender?.has(id) ? 'retain' : 'visible'
        );
        if (!foreground && !signal.aborted) readScroll();
        if (signal.aborted) return;
      }
      ready = true;
      where(reason, lastColumn ? undefined : loc);
      mark();
      remember();
      prerender?.queue(jumped);
    } finally {
      if (foreground) moving = false;
    }
  }
  let scrollTop = -1,
    scrollLeft = -1;
  let programmaticScroll: { top: number; left: number } | undefined;
  function rememberProgrammaticScroll() {
    programmaticScroll = { top: port.scrollTop, left: port.scrollLeft };
  }
  const canScroll = () =>
    mode === 'scroll' || book.index.rendition.layout === 'fixed';
  let stopScroll: (() => void) | undefined;
  function readScroll() {
    if (
      moving ||
      disposed ||
      !ready ||
      !canScroll() ||
      (port.scrollTop === scrollTop && port.scrollLeft === scrollLeft)
    )
      return;
    const current = port.scrollTop;
    scrollTop = current;
    scrollLeft = port.scrollLeft;
    // 只忽略程序定位后的首次滚动，用户随后滚回相同位置仍需更新阅读进度。
    const expected = programmaticScroll;
    programmaticScroll = undefined;
    if (
      location &&
      expected &&
      Math.abs(current - expected.top) < 2 &&
      Math.abs(scrollLeft - expected.left) < 2
    ) {
      mark();
      return;
    }
    prerender?.pause();
    if (layout.isPending) layout.restart();
    else if (Array.from(mounted.values()).some((s) => s.tiles))
      layout.request(false, 0);
    o.onReadingGesture?.();
    where('user');
    mark();
    if (!location || mode !== 'scroll') return;
    const loc = location.locator,
      at = shardIndex(index().shards, loc.source);
    const stride = doublePage() ? 2 : 1;
    const visible = () =>
      Array.from(mounted.values()).some((s) => {
        const r = sectionBounds(s.el);
        return r.bottom > 0 && r.top < dimensions().h;
      });
    const previousTop = location.scroll?.top;
    function loadScrolledPage(target: Locator) {
      void schedule(
        () => draw(target, 'user'),
        touch?.turning ? 'selection' : undefined
      ).catch((error) => {
        if (disposed || mode !== 'scroll') return;
        if (port.scrollTop !== current) {
          scrolled();
          return;
        }
        // 拖到虚拟占位区时没有新的有效定位。仍看得到正文就不打断滚动。
        if (book.format === 'pdf' && previousTop !== undefined && !visible()) {
          port.scrollTop = previousTop;
          rememberProgrammaticScroll();
        }
        if (o.onTurnError) o.onTurnError(error);
        else console.error(error);
      });
    }
    if (at >= 0 && Math.floor(at / stride) !== Math.floor(center / stride))
      loadScrolledPage(loc);
    else if (!visible()) {
      let sum = 0;
      const shards = index().shards,
        geometry = sectionLayout();
      for (let i = 0; i < shards.length; i += stride) {
        sum += rowHeight(shards, i, geometry);
        if (sum > current) {
          loadScrolledPage({ v: 1, source: shards[i].start });
          break;
        }
      }
    }
  }
  function scrolled() {
    if (scrollFrame || moving || disposed || !ready || !canScroll()) return;
    if (container.ownerDocument.hidden) readScroll();
    else
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        readScroll();
      });
  }
  async function draw(
    l: Locator,
    r: RelocateReason,
    last = false,
    prepared?: Map<string, Section>
  ) {
    preview?.clear();
    await render(l, r, last, abort.signal, prepared);
    if (port) rememberProgrammaticScroll();
  }
  let preview: FlowPreview | undefined,
    scriptRevision = 0,
    scriptUpdate: Promise<void> | undefined,
    paintChinese: (() => void) | undefined,
    previewGeometry = false,
    measureGeometry = false,
    styleChanged = false;
  function previewLayout() {
    if (!port || disposed) return;
    const loc = location?.locator,
      shards = index().shards,
      info = loc && shards[shardIndex(shards, loc.source)];
    const section = info && mounted.get(info.id);
    const inset =
      previewGeometry && !flowPages && info && loc
        ? visibleInset(info, loc)
        : undefined;
    if (
      previewGeometry &&
      section?.el.className === 'flow' &&
      loc &&
      renderedMode === mode
    ) {
      const { w, h } = dimensions();
      (preview ??= new FlowPreview(pages)).focus(
        section.el,
        loc,
        w,
        h,
        style,
        mode === 'scroll'
      );
    }
    // Measure the old inset before changing glyphs, then align using the
    // same source anchor as for font and size changes.
    paintChinese?.();
    paintChinese = undefined;
    applyRoot();
    const geometry = sectionLayout();
    for (const section of mounted.values()) section.fit?.(geometry);
    if (!previewGeometry) return o.translations?.updateProgress(port);
    prerender?.clear();
    previewGeometry = false;
    heights.clear();
    heightPerCharacter = 0;
    if (!loc || renderedMode !== mode) return;
    if (flowPages) flowPages.reflow(loc, flowSettings());
    else {
      configureWindow();
      if (info) compensate(info, loc, inset);
    }
    mark();
  }
  async function finishLayout(signal: AbortSignal) {
    readScroll();
    const loc = location?.locator;
    if (!ready || !loc || disposed || signal.aborted) return;
    if (!measureGeometry) {
      for (const [id, section] of mounted) {
        await section.tiles?.refresh(
          signal,
          prerender?.has(id) ? 'retain' : 'visible'
        );
        if (signal.aborted) return;
      }
      if (styleChanged) where('layout', loc);
      prerender?.queue();
    } else if (flowPages && renderedMode === mode) {
      const current = flowPages;
      await preview?.restorePages(signal, () => {
        current.align(loc);
        mark();
      });
      if (signal.aborted) return;
      await flowPages.fill(loc, flowSettings(), signal);
      if (signal.aborted) return;
      loadedIndex = index();
      where('layout', loc);
      mark();
    } else {
      const shards = index().shards,
        info = shards[shardIndex(shards, loc.source)];
      const inset = info && visibleInset(info, loc);
      preview?.clear();
      if (info) compensate(info, loc, inset);
      await render(loc, 'layout', false, signal);
    }
    if (!signal.aborted) measureGeometry = styleChanged = false;
  }
  function reflow(geometry = true) {
    cancelTurn();
    if (geometry) touch?.clear();
    if (geometry) {
      prerender?.pause();
      resetPagination();
    }
    clearTimeout(cacheTimer);
    previewGeometry ||= geometry;
    measureGeometry ||= geometry;
    styleChanged = true;
    layout.request();
  }
  function reportTap(target: Element, x: number, y: number) {
    const host = (target.getRootNode() as ShadowRoot).host ?? target;
    if (
      swipe ||
      !port.contains(host) ||
      target.closest(
        'a,[data-hb-ext],[data-hb-href],img,image,svg,button,input,select,textarea,[data-retry],[data-selection-handle]'
      ) ||
      annotationAt(marks, x, y) !== undefined
    )
      return;
    tapped.emit({ x: x / frame.clientWidth, y: y / frame.clientHeight });
  }
  const init = schedule(async () => {
    await loaded;
    if (disposed) return;
    doc = frame.contentDocument!;
    port = doc.getElementById('port')!;
    requireData(port, '阅读器沙箱无法访问');
    pages = doc.getElementById('pages')!;
    nativeEvents = supportsFrameEvents(doc);
    scrollbars = createScrollbars(surface, port, abort.signal);
    if (nativeEvents) {
      touch = touchSelection(frame, pages, selectionNavigation, o.onTurnError);
      controls = bindTouchControls(port, {
        signal: abort.signal,
        selection: touch,
        begin: beginSwipe,
        interrupt() {
          swipe?.interrupt();
          pageTurn.interrupt();
        },
        retap(x, y) {
          // Never activate a link or annotation behind a moving surface.
          const el = doc.elementFromPoint(x, y);
          if (el) reportTap(el.shadowRoot?.elementFromPoint(x, y) ?? el, x, y);
        },
      });
    }
    observeSelection();
    if (o.translations && !nativeEvents)
      o.translations.watchRetries(doc, abort.signal);
    overlay = doc.getElementById('overlay')!;
    if (o.pageMargin) {
      const { element } = o.pageMargin;
      element.id = 'page-margin';
      element.style.cssText =
        'position:absolute;pointer-events:none;user-select:none;-webkit-user-select:none';
      doc.body.append(element);
    }
    applyRoot();
    const saved = await cache?.get<
      { key: string; heights: [string, number][] }[]
    >('layouts');
    for (const [id, n] of saved?.find((g) => g.key === layoutKey())?.heights ||
      [])
      heights.set(id, n);
    stopScroll = listenForScroll(
      port,
      container.ownerDocument,
      canScroll,
      scrolled
    );
    notes.addEventListener('click', (e) => {
      const note = elementOf(e.target as Node)?.closest<HTMLElement>(
        '[data-note]'
      )?.dataset.note;
      if (note !== undefined) annotationSelected.emit(note);
    });
    prepareLinks = listenForClicks(
      frame,
      port,
      abort.signal,
      (target, event) => {
        const retry = target.closest<HTMLElement>('[data-retry]')?.dataset.retry;
        if (retry) {
          // Script-disabled frames use the checkbox watcher instead.
          if (event) {
            event.preventDefault();
            o.translations?.retry.emit(retry);
          }
          return;
        }
        const a = target.closest<HTMLElement>(
          '[data-hb-ext],[data-hb-href],a[data-link]'
        );
        if (!a) {
          if (doc.getSelection()?.isCollapsed === false || touch?.active)
            return;
          if (!target.closest('img,image,svg')) {
            if (event) reportTap(target, event.clientX, event.clientY);
            return;
          }
          if (!selectedImage.size) return;
          const host = (target.getRootNode() as ShadowRoot).host ?? target;
          const article = host.closest<HTMLElement>('article[data-shard]');
          const section = article && mounted.get(article.dataset.shard!);
          const image = section && readImage(frame, target, section, budgets);
          if (image) selectedImage.emit(image);
          return;
        }
        event?.preventDefault();
        const d = a.dataset;
        if (d.hbExt) external.emit(d.hbExt);
        else if (d.link) {
          const link = JSON.parse(d.link);
          if (link.kind === 'external') external.emit(link.url);
          else void view.goTo(link);
        } else if (d.hbHref) {
          const [href, ...fragment] = d.hbHref.split('#');
          void view.goTo({ kind: 'entry', href, fragment: fragment.join('#') });
        }
      }
    );
    listenForAnnotationClicks(frame, {
      nativeEvents,
      signal: abort.signal,
      select: annotationSelected.emit,
      hitTest: (x, y) => annotationAt(marks, x, y),
    });
    await draw(
      o.initialLocator || { v: 1, source: index().shards[0].start },
      'initial'
    );
  });
  function checkDimensions() {
    if (!ready || size || disposed) return;
    const { w, h } = dimensions();
    if (w !== observedWidth || h !== observedHeight) reflow();
  }
  const observer = new ResizeObserver(checkDimensions);
  observer.observe(viewport);
  function beginSwipe(direction: -1 | 1) {
    if (
      swipe ||
      !canStep(direction) ||
      mode !== 'paginated' ||
      preview?.active ||
      layout.isPending
    )
      return;
    const spread = doublePage();
    const stride = spread ? 2 : 1;
    const offset = flowPages?.previewOffset(direction, spread);
    const next = center - (center % stride) + direction * stride;
    const staged = new Map<string, Section>();
    let nextFlow: FlowPages | undefined;
    function previewMargin(layer: HTMLElement) {
      const flow = nextFlow ?? flowPages;
      const delta = nextFlow ? 0 : direction;
      const at = flow
        ? flow.locationAt(delta)
        : { v: 1 as const, source: index().shards[next].start };
      const fromStart = spread ? undefined : flow?.pageFromStart;
      o.pageMargin?.preview(
        layer,
        at,
        measuredPage?.(at.source) ?? (fromStart ? fromStart + delta : undefined)
      );
    }
    let complete = false;
    o.onReadingGesture?.();
    pageTurn.cancel();
    layout.hold();
    prerender?.pause();
    notes.hidden = true;
    if (offset && annotations.length && pageTurn.effect === 'slide' && canSlideColumns(pages))
      mark(offset);
    swipe = dragPage(pages, {
      effect: pageTurn.effect,
      sign:
        index().rendition.pageProgression === 'rtl' ? -direction : direction,
      offset,
      spread,
      previewMargin,
      async prepare(face, signal) {
        const shards = index().shards;
        if (offset === undefined && flowPages) {
          const current = flowPages;
          nextFlow = new FlowPages(face.pages, face.port, {
            index,
            signal,
            mounted: staged,
            load: (info) =>
              load(
                info,
                signal,
                Array.from(staged.values()).reduce(
                  (sum, section) => sum + section.bytes,
                  0
                )
              ),
            limit: Math.max(1, Math.min(5, budgets.viewMountedShards)),
          });
          const previous =
            direction < 0 &&
            !spread &&
            current.needsPreviousWindow &&
            typeof pageAt === 'function' &&
            location
              ? pageAt.starts[pageAt(location.locator.source).current - 2]
              : undefined;
          if (previous && typeof pageAt === 'function')
            await nextFlow.open(
              { v: 1, source: previous },
              flowSettings(),
              pageAt.windowAt(previous)
            );
          else if (await current.step(direction, flowSettings(), nextFlow))
            return false;
        } else if (!flowPages) {
          let bytes = 0;
          for (const p of shards.slice(next, next + stride)) {
            if (p.kind === 'flow') return false;
            const section =
              prerender?.take(p.id) ?? (await load(p, signal, bytes));
            if (signal.aborted) {
              releaseSection(section);
              return false;
            }
            staged.set(p.id, section);
            await section.tiles?.refresh(signal, 'prepare');
            if (signal.aborted) return false;
            bytes += section.bytes;
            face.pages.append(section.el);
          }
        }
        if (signal.aborted || (offset === undefined && !staged.size))
          return false;
        if (annotations.length) {
          const visible = staged.size
            ? staged
            : new Map(
                Array.from(mounted, ([id, s]) => {
                  const el = face.pages.querySelector<HTMLElement>(
                    'article[data-shard="' + CSS.escape(id) + '"]'
                  )!;
                  return [id, { ...s, el }];
                })
              );
          drawAnnotations(
            face.overlay,
            doc.createElement('div'),
            face.port,
            shards,
            annotations,
            visible
          );
        }
        complete = true;
        return true;
      },
      commit: (settled, signal) =>
        schedule(async () => {
          await settled;
          if (signal.aborted || disposed) return;
          if (complete && nextFlow && flowPages) {
            nextFlow.adopt(flowPages);
            flowPages = nextFlow;
            loadedIndex = index();
            where('user');
            mark();
          } else
            await advance(direction, stride, complete ? staged : undefined);
        }, 'swipe'),
      release() {
        for (const [id, s] of staged) {
          if (prerender && !disposed && complete) prerender.retain(id, s);
          else releaseSection(s);
        }
        staged.clear();
        if (!disposed) prerender?.queue();
        swipe = undefined;
        notes.hidden = false;
        if (!disposed && overlay.style.overflow) mark();
        layout.release();
      },
      failure: o.onTurnError ?? ((error) => console.error(error)),
    });
    return swipe;
  }
  async function step(direction: -1 | 1, animate = true) {
    // A layout change can arrive while this turn is still queued.
    const stride = doublePage() ? 2 : 1;
    await schedule(
      async () => {
        if (!ready) return;
        if (preview?.active && location) {
          const loc = location.locator,
            shards = index().shards,
            info = shards[shardIndex(shards, loc.source)];
          const inset =
            !flowPages && info ? visibleInset(info, loc) : undefined;
          preview.clear();
          if (flowPages) flowPages.align(loc);
          else if (info) compensate(info, loc, inset);
        }
        const turning =
          animate &&
          mode === 'paginated' &&
          doublePage() === (stride === 2) &&
          canStep(direction);
        if (turning) o.onReadingGesture?.();
        if (turning && pageTurn.enabled) {
          const sign =
            index().rendition.pageProgression === 'rtl'
              ? -direction
              : direction;
          const offset =
            gestureEnabled &&
            pageTurn.effect === 'slide' &&
            canSlideColumns(pages) &&
            !(extendPaper && annotations.length)
              ? flowPages?.previewOffset(direction, stride === 2)
              : undefined;
          return pageTurn.play(
            pages,
            sign,
            stride === 2,
            async () => {
              if (!disposed) await advance(direction, stride);
            },
            offset === undefined ? undefined : { offset, mark }
          );
        }
        await advance(direction, stride);
      },
      animate ? undefined : 'selection'
    );
  }
  async function advance(
    direction: -1 | 1,
    stride: number,
    prepared?: Map<string, Section>
  ) {
    if (flowPages) {
      // A restored position can start midway through the last page before
      // pagination finishes. Reuse the measured previous page when there
      // is no earlier column or navigation history in the current window.
      if (
        direction < 0 &&
        flowPages.needsPreviousWindow &&
        typeof pageAt === 'function' &&
        location &&
        !doublePage()
      ) {
        const { current } = pageAt(location.locator.source);
        const previous = pageAt.starts[current - 2];
        if (previous) return draw({ v: 1, source: previous }, 'user');
      }
      const outside = await flowPages.step(direction, flowSettings());
      if (disposed) return;
      if (outside) {
        await draw(outside, 'user');
        return;
      }
      loadedIndex = index();
      where('user');
      mark();
      return;
    }
    if (mode === 'scroll' && location?.locator.source.kind === 'page') {
      const target =
        index().shards[location.locator.source.page - 1 + direction];
      if (target) await draw({ v: 1, source: target.start }, 'user');
      return;
    }
    if (mode === 'scroll') {
      const old = port.scrollTop;
      port.scrollTop += direction * dimensions().h * 0.9;
      if (old !== port.scrollTop) {
        programmaticScroll = undefined;
        if (touch?.turning) readScroll();
        else {
          where('user');
          scrolled();
        }
        return;
      }
    }
    const next = center - (center % stride) + direction * stride,
      target = index().shards[next];
    if (target)
      await draw(
        { v: 1, source: target.start },
        'user',
        direction < 0,
        prepared
      );
  }
  const indexSub = book.onDidChangeIndex(() => {
    startPagination();
    if (
      !ready ||
      moving ||
      mode !== 'scroll' ||
      loadedIndex.shards.length === index().shards.length
    )
      return;
    // The worker can discover many shards while a reader drags a slider.
    // Fold the spacer update into the same cancellable background pass.
    measureGeometry = true;
    layout.request(false);
  });
  const view: BookView = {
    visibleRange() {
      if (ready && !disposed) return visibleRange(port, pages, index().shards);
    },
    refreshTranslations(geometry, ids) {
      if (
        ids &&
        !moving &&
        ready &&
        book.format !== 'pdf' &&
        mounted.size &&
        Array.from(mounted.values()).every(
          ({ translationIds }) =>
            translationIds && !ids.some((id) => translationIds.has(id))
        )
      ) {
        // Offscreen translations affect page numbers but need no DOM work
        // or scroll compensation in the mounted window.
        if (geometry) {
          for (const id of heights.keys())
            if (!mounted.has(id)) heights.delete(id);
          resetPagination();
          startPagination();
        }
        return;
      }
      reflow(geometry);
    },
    pageNumber(at) {
      if (index().rendition.layout === 'fixed') {
        const i = shardIndex(index().shards, at.source);
        return i < 0 ? undefined : i + 1;
      }
      return typeof pageAt === 'function'
        ? pageAt(at.source).current
        : undefined;
    },
    pageStart(page) {
      const point =
        index().rendition.layout === 'fixed'
          ? index().shards[page - 1]?.start
          : typeof pageAt === 'function'
          ? pageAt.starts[page - 1]
          : undefined;
      return point ? { v: 1, source: point } : undefined;
    },
    get location() {
      return location;
    },
    async whenReady() {
      await init;
      checkDimensions();
      while (!disposed) {
        const operations = chain;
        await operations;
        // The queue recovers after a failed operation, but callers still
        // need to observe errors from the current fire-and-forget setter.
        if (scriptUpdate) await scriptUpdate;
        const settled = layout.whenSettled();
        await settled;
        if (operations === chain && settled === layout.whenSettled()) return;
      }
    },
    onDidRelocate: relocated.on,
    onDidTap: tapped.on,
    onDidSelectExternalLink: external.on,
    onDidSelectImage: selectedImage.on,
    onDidSelectAnnotation: annotationSelected.on,
    goTo: (target) =>
      schedule(async () => {
        const l = await book.resolve(target, abort.signal);
        await draw(l.locator, 'navigation');
      }),
    nextPage: () => step(1),
    prevPage: () => step(-1),
    setTouchControls(gesture, options) {
      if (
        gesture === gestureEnabled &&
        options?.color === selectionOptions?.color &&
        options?.includeMouse === selectionOptions?.includeMouse
      )
        return;
      if (gesture !== gestureEnabled) cancelTurn();
      if (
        !!options !== !!selectionOptions ||
        options?.includeMouse !== selectionOptions?.includeMouse
      )
        view.clearSelection();
      gestureEnabled = gesture;
      selectionOptions = options;
      if (ready) configureTouch();
    },
    setPageTurnAnimation(value) {
      if (pageTurn.effect === value) return;
      cancelTurn();
      pageTurn.effect = value;
    },
    setMode(value) {
      if (mode === value) return;
      mode = value;
      reflow();
      void schedule(async () => {
        if (location && renderedMode !== mode)
          await draw(location.locator, 'layout');
      });
    },
    setSpread(value) {
      if (spread === value) return;
      spread = value;
      reflow();
    },
    setPdfLayout(value) {
      const next = validatePdfLayout(value);
      const changed =
        pdfLayoutKey(next, mode) !== pdfLayoutKey(pdfLayout, mode);
      pdfLayout = next;
      if (changed) reflow();
    },
    setZoom(value) {
      requireData(Number.isFinite(value) && value > 0, '缩放比例无效');
      if (value === zoom) return;
      zoom = value;
      reflow();
    },
    updateStyle(value) {
      const changes = (Object.keys(value) as (keyof typeof style)[]).filter(
        (key) => value[key] !== style[key]
      );
      if (!changes.length) return;
      style = { ...style, ...value };
      // Painting tiles and illustrations does not require layout or decoding.
      if (book.format === 'pdf' || changes.every((key) => key === 'imageCss')) {
        // Animated leaves have a frozen copy of the previous theme.
        cancelTurn();
        if (doc) {
          applyStyle();
          if (book.format === 'pdf' && translated())
            for (const panel of pages.querySelectorAll<HTMLElement>(
              '[data-pdf-translation]'
            ))
              applyReaderStyle(panel, style, book.index.rendition);
        }
        return;
      }
      if (changes.includes('chineseScript')) {
        const script = style.chineseScript;
        const revision = ++scriptRevision;
        clearTimeout(cacheTimer);
        resetPagination();
        scriptUpdate = schedule(async () => {
          if (revision !== scriptRevision) return;
          const paint = await prepareChinese(
            Array.from(mounted.values(), (s) => s.el),
            book,
            script,
            abort.signal
          );
          if (disposed || revision !== scriptRevision) return;
          paintChinese = paint;
          reflow();
        });
        return;
      }
      reflow(
        changes.some(
          (key) => key !== 'color' && key !== 'background' && key !== 'imageCss'
        )
      );
    },
    resize(value) {
      if (size?.width === value?.width && size?.height === value?.height)
        return;
      size = value;
      reflow();
    },
    getMetrics() {
      const sections = [...mounted.values(), ...(prerender?.detached ?? [])];
      return {
        mountedShards: mounted.size,
        decodedImageBytes: sections.reduce((n, s) => n + s.bytes, 0),
        resourceUrls: sections.reduce(
          (n, s) => n + s.resources.size + (s.tiles?.count || 0),
          0
        ),
      };
    },
    onDidChangeSelection: (listener) =>
      subscribeSelection(selectionChanged.on(listener)),
    onDidChangeSelectionEdge: (listener) =>
      subscribeSelection(selectionEdge.on(listener)),
    clearSelection() {
      touch?.clear();
      drag?.reset();
      doc?.getSelection()?.removeAllRanges();
      selectionWatcher?.refresh();
    },
    getAnnotationRect(id) {
      let left = Infinity,
        top = Infinity,
        right = 0,
        bottom = 0;
      for (const m of marks) {
        if (m.annotation.id !== id) continue;
        left = Math.min(left, m.left);
        top = Math.min(top, m.top);
        right = Math.max(right, m.right);
        bottom = Math.max(bottom, m.bottom);
      }
      if (right > left && bottom > top)
        return hostRect(frame, {
          left,
          top,
          width: right - left,
          height: bottom - top,
        });
    },
    setAnnotations(list) {
      annotations = list;
      if (preparedTargets) preparedTargets = new WeakSet();
      if (ready) mark();
    },
    dispose() {
      if (closing) return closing;
      disposed = true;
      cancelTurn();
      resetPagination();
      const prefetch = prerender?.dispose();
      abort.abort();
      const background = layout.dispose();
      observer.disconnect();
      stopScroll?.();
      selectionWatcher?.dispose();
      drag?.dispose();
      selectionEdge.clear();
      selectionChanged.clear();
      indexSub.dispose();
      cancelAnimationFrame(scrollFrame);
      clearTimeout(cacheTimer);
      closing = Promise.all([chain, background, prefetch]).then(() => {
        preview?.clear();
        preview = undefined;
        flowPages = undefined;
        for (const s of mounted.values()) releaseSection(s);
        mounted.clear();
        surface.remove();
        URL.revokeObjectURL(frameUrl);
        relocated.clear();
        tapped.clear();
        external.clear();
        selectedImage.clear();
        annotationSelected.clear();
        onDispose?.();
      });
      return closing;
    },
  };
  return view;
}
