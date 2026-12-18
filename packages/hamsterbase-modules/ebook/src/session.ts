import type {
  BookAnnotation,
  EbookProgress,
  EbookReader,
  Locator,
  ReaderLocation,
  ReaderOptions,
  SearchHit,
  TocItem,
} from './interface.js';
import { searchBook } from './api.js';
import { events } from './events.js';
import { createReader } from './reader.js';
import { offsetOf } from './core/common.js';
import { sameSpace } from './core/positions.js';
import { markTheme, searchMark } from './view/session-marks.js';

function readingRatio({ locator, page }: ReaderLocation, double: boolean) {
  if (page.status !== 'ready' || !page.current || !page.total) return locator.progression;
  const last = double ? page.current + (page.current % 2) : page.current;
  return last >= page.total ? 1 : (page.current - 1) / (page.total - 1);
}

export function openEbookReader(options: ReaderOptions): EbookReader {
  const reader = createReader(options);
  const life = new AbortController();
  const progress = events<EbookProgress>();
  const selected = events<string>();
  let double = options.settings?.mode === 'double';
  let waitingForPages = false;
  let restores = 0;
  let annotations = options.annotations ?? [];
  let hit: SearchHit | undefined;
  let hitId = 'search-hit';

  reader.onDidRelocate((location) => {
    const moved =
      location.reason === 'user' || (location.reason === 'navigation' && !restores);
    const shouldSave = moved || (waitingForPages && location.page.status === 'ready');
    if (shouldSave) waitingForPages = location.page.status === 'calculating';
    progress.emit({ location, ratio: readingRatio(location, double), moved, shouldSave });
  });
  reader.onDidSelectAnnotation((id) => {
    if (!hit || id !== hitId) selected.emit(id);
  });
  reader.onDidChangeSelection((selection) => {
    if (selection && hit) {
      hit = undefined;
      paint();
    }
  });

  function paint() {
    if (!hit) return reader.setAnnotations(annotations);
    hitId = 'search-hit';
    const ids = new Set(annotations.map((item) => item.id));
    while (ids.has(hitId)) hitId += '-';
    reader.setAnnotations([searchMark(hit, hitId), ...annotations]);
  }

  function compareLocations(a: Locator, b: Locator) {
    if (sameSpace(a.source, b.source)) {
      return (
        offsetOf(a.source) - offsetOf(b.source) ||
        (a.source.char ?? 0) - (b.source.char ?? 0)
      );
    }
    if (
      a.progression !== undefined &&
      b.progression !== undefined &&
      a.progression !== b.progression
    )
      return a.progression - b.progression;
    const pa = reader.getPageNumber(a);
    const pb = reader.getPageNumber(b);
    if (pa !== undefined && pb !== undefined && pa !== pb) return pa - pb;
  }

  function chapterOf(
    at: Locator,
    items: readonly TocItem[] = reader.state.toc
  ): TocItem | undefined {
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]!;
      const child = item.children && chapterOf(at, item.children);
      if (child) return child;
      const order = compareLocations(item.target, at);
      if (order !== undefined && order <= 0) return item;
    }
  }

  function documentOf() {
    if (!life.signal.aborted)
      return options.container.querySelector('iframe')?.contentDocument ?? undefined;
  }

  return {
    ...reader,
    get state() {
      return reader.state;
    },
    get location() {
      return reader.location;
    },
    get readingDocument() {
      return documentOf();
    },
    get searchHitRect() {
      return hit && reader.getAnnotationRect(hitId);
    },
    onDidChangeProgress: progress.on,
    onDidSelectAnnotation: selected.on,
    compareLocations,
    chapterOf,
    compareToReadingPosition(at) {
      const here = reader.location;
      if (!here) return;
      if (here.scroll && at.source.kind !== 'page')
        return compareLocations(at, here.locator);
      const page = reader.getPageNumber(at);
      if (page && here.page.current) return page - here.page.current;
    },
    async restorePosition(at) {
      waitingForPages = false;
      restores++;
      try {
        await reader.goTo(at);
      } finally {
        restores--;
      }
    },
    setSettings(settings) {
      const previous = double;
      double = settings.mode === 'double';
      try {
        reader.setSettings(settings);
      } catch (error) {
        double = previous;
        throw error;
      }
    },
    setAnnotations(value: readonly BookAnnotation[]) {
      annotations = value;
      paint();
    },
    async *search(query, searchOptions = {}) {
      if (!query.trim() || life.signal.aborted || searchOptions.signal?.aborted) return;
      const task = new AbortController();
      const abort = () => task.abort();
      life.signal.addEventListener('abort', abort);
      searchOptions.signal?.addEventListener('abort', abort);
      try {
        yield* searchBook(options, query, { ...searchOptions, signal: task.signal });
      } finally {
        life.signal.removeEventListener('abort', abort);
        searchOptions.signal?.removeEventListener('abort', abort);
      }
    },
    async showSearchHit(value) {
      if (hit !== value) {
        hit = value;
        paint();
      }
      if (value) await reader.goTo(value.location);
    },
    setMarkTheme(theme) {
      const doc = documentOf();
      if (doc) markTheme(doc, theme);
    },
    flashAnnotation(id) {
      const doc = documentOf();
      if (!doc || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      for (const mark of doc.querySelectorAll<HTMLElement>(
        '#overlay [data-annotation]'
      )) {
        if (mark.dataset.annotation === id)
          mark.animate(
            [{ outline: '2px solid currentColor' }, { outline: '2px solid transparent' }],
            { duration: 900, easing: 'ease-out' }
          );
      }
    },
    dispose() {
      life.abort();
      progress.clear();
      selected.clear();
      return reader.dispose();
    },
  };
}
