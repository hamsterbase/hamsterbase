import type { Book, MemoryBudgets, SourcePoint } from '../types.js';
import type { IndexedBook } from '../core/adapter.js';
import type { BookCache } from '../core/cache.js';
import { sourceOrder } from '../core/positions.js';
import { FlowPages, type WindowSettings } from './flow-pages.js';
import { applyFrameStyle, createReadingFrame, layoutVersion } from './frame.js';
import { loadSection, releaseSection, type Section } from './section.js';

// A long translation may fill several columns at one source position.
type PagePoint = SourcePoint & { translationChar?: number };
interface Pagination {
  starts: PagePoint[];
  windows: { first: number; trimmed: boolean }[];
}
function pageLookup({ starts, windows }: Pagination, index: IndexedBook) {
  const compare = sourceOrder(index);
  const lookup = (point: PagePoint) => {
    let lo = 0,
      hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const difference =
        compare(starts[mid], point) ||
        (starts[mid].translationChar ?? -1) - (point.translationChar ?? -1);
      if (difference <= 0) lo = mid + 1;
      else hi = mid;
    }
    return { current: Math.max(1, lo), total: starts.length };
  };
  // A storage shard can begin midway through a page. Restore the original
  // layout window so a jump and a sequential turn use the same line breaks.
  function windowAt(point: SourcePoint) {
    const page = lookup(point).current - 1;
    if (!starts[page] || compare(starts[page], point)) return;
    let lo = 0,
      hi = windows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (windows[mid].first <= page) lo = mid + 1;
      else hi = mid;
    }
    if (!lo) return;
    const { first, trimmed } = windows[lo - 1];
    return { origin: starts[first], trimmed, offset: page - first };
  }
  function measuredPage(point: SourcePoint) {
    const last = starts[starts.length - 1];
    if (last && compare(point, last) <= 0) return lookup(point).current;
  }
  return Object.assign(lookup, { starts, windowAt, measuredPage });
}

// A separate sandbox keeps selection, scroll and visible content untouched.
// Walk the same bounded window as nextPage(), yielding between layout batches.
export async function paginate(
  owner: Document,
  book: Book,
  settings: WindowSettings,
  budgets: Required<MemoryBudgets>,
  signal: AbortSignal,
  cache?: BookCache,
  translations?: import('./translations.js').Translations,
  onProgress?: (measuredPage: (point: SourcePoint) => number | undefined) => void
) {
  const index = book.index as IndexedBook;
  const { width, height, style, double } = settings;
  const { color: _color, background: _background, imageCss: _imageCss, ...geometry } = style;
  let key = '';
  if (cache?.enabled) {
    await owner.fonts.ready;
    const ctx = owner.createElement('canvas').getContext('2d');
    if (ctx)
      ctx.font =
        (style.fontSize || '16px') + ' ' + (style.fontFamily || 'serif');
    const metrics = ['中文排版', 'Hamburgefonts 012345'].map(
      (t) => ctx?.measureText(t).width
    );
    key =
      `pagination/v${layoutVersion}/` +
      JSON.stringify([width, height, double, geometry, metrics, budgets.viewMountedShards]);
    const saved = await cache.get<Pagination>(key);
    if (signal.aborted) return;
    if (
      Array.isArray(saved?.starts) &&
      saved.starts.length &&
      Array.isArray(saved.windows) &&
      saved.starts.every((s) => s && typeof s.kind === 'string')
    )
      return pageLookup(saved, index);
  }
  const { frame, surface, frameUrl, loaded } = createReadingFrame(
    owner.body,
    style.cssText || '',
    signal
  );
  surface.setAttribute('aria-hidden', 'true');
  surface.style.cssText = `position:fixed;inset:0 auto auto 0;visibility:hidden;pointer-events:none;width:${width}px;height:${height}px`;
  const mounted = new Map<string, Section>();
  function release() {
    signal.removeEventListener('abort', release);
    for (const section of mounted.values()) releaseSection(section);
    mounted.clear();
    surface.remove();
    URL.revokeObjectURL(frameUrl);
  }
  // Disposing a reader must also remove a frame waiting on fonts or images.
  signal.addEventListener('abort', release, { once: true });
  try {
    await loaded;
    if (signal.aborted) return;
    const doc = frame.contentDocument!;
    applyFrameStyle(doc, style);
    const port = doc.getElementById('port')!;
    const pages = doc.getElementById('pages')!;
    const flow = new FlowPages(pages, port, {
      index: () => index,
      signal,
      mounted,
      limit: Math.max(1, Math.min(5, budgets.viewMountedShards)),
      load: (info) =>
        loadSection(info, {
          book,
          translations,
          port,
          budgets,
          signal,
          width,
          height,
          style,
          doublePage: double,
          mode: 'paginated',
          zoom: 1,
          pdfLayout: {},
          mountedBytes: () =>
            Array.from(mounted.values()).reduce((n, s) => n + s.bytes, 0),
        }),
    });
    const starts: SourcePoint[] = [];
    const windows: Pagination['windows'] = [];
    const lookup = pageLookup({ starts, windows }, index);
    let lastSection: Element | null = null;
    let yielded = performance.now();
    // An EPUB can override the book layout for individual spine items.
    let next = 0;
    while (next < index.shards.length && !signal.aborted) {
      const shard = index.shards[next++];
      if (shard.kind !== 'flow') {
        starts.push(shard.start);
        continue;
      }
      while (index.shards[next]?.kind === 'flow') next++;
      await flow.open({ v: 1, source: shard.start }, settings);
      while (!signal.aborted) {
        if (lastSection !== pages.firstElementChild) {
          lastSection = pages.firstElementChild;
          windows.push({ first: starts.length, trimmed: flow.trimmed });
          await Promise.all(
            Array.from(doc.images, (img) =>
              img.src && !img.complete
                ? img.decode().catch(() => {})
                : undefined
            )
          );
          await doc.fonts.ready;
          if (signal.aborted) return;
        }
        starts.push(...flow.pageStarts(double));
        if (!flow.canStep(1)) break;
        if (performance.now() - yielded >= 8) {
          onProgress?.(lookup.measuredPage);
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          if (signal.aborted) return;
          yielded = performance.now();
        }
        if (await flow.step(1, settings)) break;
      }
    }
    if (!signal.aborted) {
      const data = { starts, windows };
      if (key) await cache?.set(key, data);
      return lookup;
    }
  } finally {
    if (!signal.aborted) release();
  }
}
