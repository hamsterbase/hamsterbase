import type {
  Book,
  BookView,
  BookSelection,
  BookImageSelection,
  Locator,
  Reader,
  ReaderOptions,
  ReaderSettings,
  ReaderTap,
  ReaderState,
  ReaderLocation,
  ReaderStyleOptions,
  SelectionEdge,
  TocItem,
  TocNode,
  ViewLocation,
} from './types.js';
import type { IndexedBook } from './core/adapter.js';
import { check, EbookError, requireData } from './core/common.js';
import { events } from './events.js';
import { session, infoOf } from './api.js';
import { orderedToc, sourceOrder } from './core/positions.js';
import { translationContent } from './translation.js';
import { Translations } from './view/translations.js';
import { bindReaderControls } from './view/interactions.js';
import { validatePdfLayout } from './view/pdf-layout.js';
import { imageStyle, pdfStyle } from './media-style.js';

function layout(s: ReaderSettings, book?: Book) {
  requireData(
    s.chineseScript === undefined ||
      ['original', 'simplified', 'traditional'].includes(s.chineseScript),
    '中文显示模式无效'
  );
  for (const ms of [s.pageTurnDelayMs, s.pageTurnIntervalMs]) {
    requireData(
      ms === undefined || (Number.isInteger(ms) && ms > 0 && ms <= 0x7fffffff),
      '长按翻页时间无效'
    );
  }
  const display = s.mode ?? 'scroll';
  const pdf = book?.format === 'pdf';
  // Keep display colors out of the page geometry and prerender cache.
  const { colorMode, contrast, ...pdfLayout } = s.pdf ?? {};
  const px = (n?: number) => (n === undefined ? undefined : n + 'px');
  const em = (n?: number) => (n === undefined ? undefined : n + 'em');
  const typography = {
    fontFamily: s.fontFamily,
    fontSize: px(s.fontSize),
    lineHeight: s.lineHeight,
    letterSpacing: px(s.letterSpacing),
    paragraphSpacing: em(s.paragraphSpacing),
    paragraphIndent:
      s.paragraphIndent === 'auto' ? 'auto' : em(s.paragraphIndent),
    padding: px(s.padding),
    color: s.color,
  };
  const style: ReaderStyleOptions = pdf
    ? { ...typography, ...pdfStyle(display, colorMode, s.background, contrast) }
    : {
        ...typography,
        chineseScript:
          book?.index.rendition.layout === 'fixed' ||
          s.chineseScript === 'original'
            ? undefined
            : s.chineseScript,
        background: s.background,
        imageCss: imageStyle(s.imageColorMode, s.imageContrast),
      };
  const zoom = s.zoom ?? 1;
  requireData(Number.isFinite(zoom) && zoom > 0, '缩放比例无效');
  return {
    style,
    zoom,
    pageTurnAnimation: s.pageTurnAnimation,
    pageTurnGesture: s.pageTurnGesture,
    touchSelection: s.touchSelection,
    pdfLayout: validatePdfLayout(pdfLayout),
    mode: display === 'scroll' ? ('scroll' as const) : ('paginated' as const),
    spread: display === 'double' ? ('double' as const) : ('single' as const),
  };
}

function defaultToc(book: Book): Pick<ReaderState, 'toc' | 'tocSource'> {
  const index = book.index as IndexedBook;
  // Unresolved fragments become available incrementally as the worker scans.
  function convert(nodes: readonly TocNode[]): TocItem[] {
    return nodes.map((n) => ({
      id: n.id,
      title: n.label,
      target: {
        v: 1,
        source:
          n.resolved ??
          (n.target.kind === 'entry' ? { ...n.target, offset: 0 } : n.target),
      },
      children: convert(n.children),
    }));
  }
  if (index.toc.length)
    return {
      toc: convert(index.toc),
      tocSource: book.format === 'txt' ? 'detected' : 'original',
    };
  const toc: TocItem[] = index.chapters.flatMap((c, i) =>
    c.resolved
      ? [
          {
            id: 'c' + i,
            title: c.title,
            target: { v: 1 as const, source: c.resolved },
          },
        ]
      : []
  );
  if (!toc.length && book.format === 'pdf') {
    for (const [i, shard] of index.shards.entries())
      toc.push({
        id: shard.id,
        title: '第 ' + (i + 1) + ' 页',
        target: { v: 1, source: shard.start },
      });
  }
  return { toc, tocSource: 'fallback' };
}

function tocLookup(items: readonly TocItem[], index: IndexedBook) {
  const compare = sourceOrder(index);
  const flat = orderedToc(items, compare);
  return (location: Locator) => {
    let lo = 0,
      hi = flat.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (compare(flat[mid].target.source, location.source) <= 0) lo = mid + 1;
      else hi = mid;
    }
    return flat[lo - 1]?.id;
  };
}

async function waitForIndex(indexed: Promise<void>, signal?: AbortSignal) {
  if (!signal) return indexed;
  check(signal);
  let abort: () => void;
  const cancelled = new Promise<void>((_, reject) => {
    abort = () => reject(new EbookError('aborted', '操作已取消'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    await Promise.race([indexed, cancelled]);
  } finally {
    signal.removeEventListener('abort', abort!);
  }
}

export function createReader(options: ReaderOptions): Reader {
  const { client, open } = session(options, true);
  const life = new AbortController(),
    signal = life.signal;
  const states = events<ReaderState>(),
    relocations = events<ReaderLocation>(),
    selections = events<BookSelection | undefined>(),
    edges = events<SelectionEdge | undefined>(),
    notes = events<string>(),
    links = events<string>(),
    taps = events<ReaderTap>(),
    images = events<BookImageSelection>();
  const translations = new Translations();
  let indexed: Promise<void> | undefined;
  let settings = options.settings ?? {},
    annotations = options.annotations ?? [],
    custom = options.customToc;
  let state: ReaderState = {
    status: 'loading',
    indexStatus: 'pending',
    toc: custom ?? [],
    tocSource: custom ? 'custom' : 'fallback',
  };
  let location: ReaderLocation | undefined,
    book: Book | undefined,
    view: BookView | undefined;
  let activeItem: (at: Locator) => string | undefined = () => undefined;
  const margin = options.renderPageMargin
    ? options.container.ownerDocument.createElement('div')
    : undefined;
  let closing: Promise<void> | undefined;
  function update(patch: Partial<ReaderState>) {
    if (signal.aborted) return;
    state = { ...state, ...patch };
    states.emit(state);
  }
  function relocate(raw: ViewLocation) {
    if (signal.aborted || !view || !book) return;
    const page = raw.pagination;
    location = {
      locator: raw.locator,
      reason: raw.reason,
      scroll: raw.scroll,
      currentTocId: activeItem(raw.locator),
      page:
        page === 'pending' || page === 'failed'
          ? {
              status:
                page === 'failed' || state.indexStatus === 'failed'
                  ? 'failed'
                  : 'calculating',
              current: raw.measuredPage,
            }
          : {
              status: 'ready',
              current: page?.current ?? view.pageNumber(raw.locator),
              total: page?.total ?? book.index.shards.length,
            },
    };
    if (margin) {
      margin.hidden = !!raw.scroll;
      if (!margin.hidden) options.renderPageMargin!(margin, location);
    }
    if (raw.reason === 'navigation') view.clearSelection();
    relocations.emit(location);
  }
  function refreshToc() {
    if (!book || signal.aborted) return;
    const next = custom
      ? { toc: custom, tocSource: 'custom' as const }
      : defaultToc(book);
    activeItem = tocLookup(next.toc, book.index as IndexedBook);
    update(next);
    if (view?.location) relocate({ ...view.location, reason: 'layout' });
  }
  async function start() {
    const b = await open(signal, options.position, false);
    check(signal);
    book = b;
    update({
      info: infoOf(b.index.metadata, b.format, b.index.rendition.layout),
    });
    refreshToc();
    check(signal);
    const v = client.createView({
      book: b,
      container: options.container,
      pageTurnArea: options.pageTurnArea,
      pageMargin: margin && {
        element: margin,
        preview(layer, locator, measuredPage) {
          if (!location) return;
          options.renderPageMargin!(layer, {
            locator,
            currentTocId: activeItem(locator),
            page: {
              ...location.page,
              current: view?.pageNumber(locator) ?? measuredPage,
            },
          });
        },
      },
      onReadingGesture: options.onReadingGesture,
      initialLocator: options.position,
      translations,
      onTurnError: options.pageTurnButtons?.onError,
      annotations,
      ...layout(settings, b),
      paginateBook: true,
      selectionEdgeDelayMs: 3000,
    });
    view = v;
    v.onDidRelocate(relocate);
    v.onDidTap(taps.emit);
    v.onDidChangeSelection(selections.emit);
    v.onDidChangeSelectionEdge(edges.emit);
    v.onDidSelectAnnotation(notes.emit);
    v.onDidSelectExternalLink(links.emit);
    v.onDidSelectImage(images.emit);
    await v.whenReady();
    check(signal);
    bindReaderControls(
      options,
      () => settings,
      turn,
      () => v.clearSelection(),
      signal
    );
    // PDF already has an exact page map and outline. Scanning every page here
    // would download a range-backed document just to display its first page.
    const complete = b.format === 'pdf' || b.index.completeness === 'complete';
    update({
      status: 'ready',
      indexStatus: complete ? 'complete' : 'building',
    });
    refreshToc();
    if (!complete && !signal.aborted) {
      indexed = b.buildIndex(signal).then(
        () => {
          update({ indexStatus: 'complete' });
          refreshToc();
        },
        () => {
          update({ indexStatus: 'failed' });
          refreshToc();
        }
      );
    }
  }
  // Publish the handle before calling host code, including synchronous cache adapters.
  const ready = Promise.resolve().then(start);
  void ready.catch((error) => {
    if (signal.aborted) return;
    update({
      status: 'error',
      error:
        error instanceof EbookError
          ? error
          : new EbookError('corrupted', String(error), error),
    });
    void client.dispose().catch(() => {});
  });
  async function current() {
    check(signal);
    await ready;
    check(signal);
    return view!;
  }
  async function turn(direction: number) {
    check(signal);
    const v = state.status === 'ready' && view ? view : await current();
    v.clearSelection();
    return direction < 0 ? v.prevPage() : v.nextPage();
  }
  function waitForPages() {
    if (location?.page.status !== 'calculating') return;
    return new Promise<void>((resolve, reject) => {
      const abort = () => {
        sub.dispose();
        reject(new EbookError('aborted', '阅读器已关闭'));
      };
      const sub = relocations.on((l) => {
        if (l.page.status === 'calculating') return;
        sub.dispose();
        signal.removeEventListener('abort', abort);
        resolve();
      });
      signal.addEventListener('abort', abort, { once: true });
    });
  }
  return {
    get state() {
      return state;
    },
    get location() {
      return location;
    },
    async whenReady() {
      const v = await current();
      await v.whenReady();
      check(signal);
    },
    onDidChangeState: states.on,
    onDidRelocate: relocations.on,
    onDidTap: taps.on,
    onDidChangeSelection: selections.on,
    onDidChangeSelectionEdge: edges.on,
    onDidSelectAnnotation: notes.on,
    onDidSelectExternalLink: links.on,
    onDidSelectImage: images.on,
    nextPage: () => turn(1),
    prevPage: () => turn(-1),
    async goTo(target) {
      const v = await current();
      if (typeof target !== 'number') return v.goTo(target);
      requireData(Number.isSafeInteger(target) && target >= 1, '页码无效');
      await v.whenReady();
      check(signal);
      await waitForPages();
      check(signal);
      const at = v.pageStart(target);
      requireData(at, '页码超出范围或分页不可用');
      return v.goTo(at);
    },
    async getTranslationContent(options) {
      const s = options.signal;
      check(s);
      const v = await current();
      check(s);
      const at = location!.locator;
      if (options.scope === 'visible') {
        const range = v.visibleRange();
        if (!range) return { blocks: [] };
        return translationContent(
          book!,
          state.toc,
          at,
          { scope: 'range', range },
          s
        );
      }
      if (options.scope !== 'page' && indexed && book?.format !== 'pdf') {
        await waitForIndex(indexed, s);
        check(signal);
        requireData(state.indexStatus === 'complete', '书籍索引不可用');
      }
      return translationContent(book!, state.toc, at, options, s);
    },
    onDidRequestTranslationRetry: translations.retry.on,
    setTranslationMode(mode) {
      if (signal.aborted || mode === translations.mode) return;
      translations.mode = mode;
      view?.refreshTranslations(true);
    },
    setTranslations(items) {
      if (signal.aborted) return;
      translations.states.clear();
      translations.update(items);
      if (translations.mode !== 'original')
        view?.refreshTranslations(book?.format !== 'pdf');
    },
    updateTranslations(items) {
      if (signal.aborted || !items.length) return;
      const geometry = translations.update(items);
      if (translations.mode !== 'original')
        view?.refreshTranslations(
          geometry && book?.format !== 'pdf',
          items.map((item) => item.id)
        );
    },
    clearTranslations(ids) {
      if (signal.aborted || !translations.states.size) return;
      let geometry = !ids;
      if (ids) {
        for (const id of ids) {
          geometry ||= translations.states.get(id)?.status === 'translated';
          translations.states.delete(id);
        }
      } else translations.states.clear();
      if (translations.mode !== 'original')
        view?.refreshTranslations(geometry && book?.format !== 'pdf', ids);
    },
    setSettings(value) {
      if (signal.aborted) return;
      const next = layout(value, book);
      settings = value;
      if (!view) return;
      view.setPageTurnAnimation(next.pageTurnAnimation);
      view.setTouchControls(!!next.pageTurnGesture, next.touchSelection);
      view.setMode(next.mode);
      view.setSpread(next.spread);
      view.setPdfLayout(next.pdfLayout);
      view.setZoom(next.zoom);
      view.updateStyle(next.style);
    },
    setAnnotations(value) {
      if (signal.aborted) return;
      annotations = value;
      view?.setAnnotations(value);
    },
    getAnnotationRect(id) {
      if (!signal.aborted) return view?.getAnnotationRect(id);
    },
    clearSelection() {
      if (!signal.aborted) view?.clearSelection();
    },
    setCustomToc(value) {
      if (signal.aborted) return;
      custom = value;
      if (book) refreshToc();
      else
        update({ toc: value ?? [], tocSource: value ? 'custom' : 'fallback' });
    },
    getPageNumber(at) {
      return view?.pageNumber(at);
    },
    async getPagePreview(
      page,
      { maxWidth = 600, maxHeight = 800, signal: s } = {}
    ) {
      check(s);
      await current();
      check(s);
      const b = book!;
      requireData(
        b.format === 'pdf' &&
          Number.isSafeInteger(page) &&
          page >= 1 &&
          page <= b.index.shards.length,
        '无效的 PDF 页码'
      );
      const { shardId, content } = await b.readShardAt(
        { v: 1, source: { kind: 'page', page } },
        s
      );
      requireData(content.kind === 'fixed-page', '页面没有预览');
      return b.renderPageBlob(
        shardId,
        {
          scale: Math.min(maxWidth / content.width, maxHeight / content.height),
        },
        s
      );
    },
    dispose() {
      if (closing) return closing;
      life.abort();
      translations.retry.clear();
      translations.states.clear();
      state = { ...state, status: 'disposed' };
      for (const event of [
        states,
        relocations,
        taps,
        selections,
        edges,
        notes,
        links,
        images,
      ])
        event.clear();
      view = undefined;
      book = undefined;
      closing = client.dispose();
      return closing;
    },
  };
}
