import type { Locator, SourcePoint, TocItem } from '../types.js';
import type { IndexedBook, IndexedShard } from './adapter.js';
import { locator } from './adapter.js';
import { offsetOf } from './common.js';
export function sameSpace(a: SourcePoint, b: SourcePoint) {
  return (
    a.kind === b.kind &&
    (a.kind !== 'entry' || (b.kind === 'entry' && a.href === b.href))
  );
}
interface ShardBucket {
  indices: number[];
  offsets: number[];
  monotonic: boolean;
}
interface ShardLookup {
  length: number;
  byId: Map<string, number>;
  allPageLinear: boolean;
  pages?: ShardBucket;
  texts?: ShardBucket;
  entries?: Map<string, ShardBucket>;
}
const lookupCache = new WeakMap<readonly IndexedShard[], ShardLookup>();
const seenOnce = new WeakSet<readonly IndexedShard[]>();
function pushBucket(bucket: ShardBucket, idx: number, off: number) {
  if (
    Number.isNaN(off) ||
    (bucket.offsets.length && off < bucket.offsets[bucket.offsets.length - 1])
  )
    bucket.monotonic = false;
  bucket.indices.push(idx);
  bucket.offsets.push(off);
}
function buildLookup(shards: readonly IndexedShard[]): ShardLookup {
  const byId = new Map<string, number>();
  let allPageLinear = true;
  let pages: ShardBucket | undefined;
  let texts: ShardBucket | undefined;
  let entries: Map<string, ShardBucket> | undefined;
  for (let i = 0; i < shards.length; i++) {
    const sh = shards[i];
    if (!byId.has(sh.id)) byId.set(sh.id, i);
    const s = sh.start;
    if (s.kind === 'page') {
      if (s.page !== i + 1) allPageLinear = false;
      if (!pages) pages = { indices: [], offsets: [], monotonic: true };
      pushBucket(pages, i, s.page);
    } else if (s.kind === 'text') {
      allPageLinear = false;
      if (!texts) texts = { indices: [], offsets: [], monotonic: true };
      pushBucket(texts, i, s.offset);
    } else {
      allPageLinear = false;
      if (!entries) entries = new Map();
      let b = entries.get(s.href);
      if (!b) {
        b = { indices: [], offsets: [], monotonic: true };
        entries.set(s.href, b);
      }
      pushBucket(b, i, s.offset);
    }
  }
  const table: ShardLookup = {
    length: shards.length,
    byId,
    allPageLinear,
    pages,
    texts,
    entries,
  };
  lookupCache.set(shards, table);
  return table;
}
function getLookup(shards: readonly IndexedShard[]): ShardLookup | undefined {
  const cached = lookupCache.get(shards);
  if (cached && cached.length === shards.length) return cached;
  if (!seenOnce.has(shards)) {
    seenOnce.add(shards);
    return undefined;
  }
  return buildLookup(shards);
}
function scanShardIndex(shards: readonly IndexedShard[], p: SourcePoint) {
  let found = -1;
  const off = offsetOf(p);
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i].start;
    if (sameSpace(s, p) && offsetOf(s) <= off) found = i;
  }
  return found;
}
function searchBucket(bucket: ShardBucket | undefined, off: number): number {
  if (!bucket) return -1;
  const { indices, offsets, monotonic } = bucket;
  const len = offsets.length;
  if (!len) return -1;
  if (!monotonic || len <= 8) {
    let found = -1;
    for (let i = 0; i < len; i++) {
      if (offsets[i] <= off) found = indices[i];
      else if (monotonic) break;
    }
    return found;
  }
  if (!(off >= offsets[0])) return -1;
  let lo = 0,
    hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid] <= off) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 ? indices[lo - 1] : -1;
}
export function shardIndexById(
  shards: readonly IndexedShard[],
  id: string
): number {
  const table = getLookup(shards);
  if (table) return table.byId.get(id) ?? -1;
  for (let i = 0; i < shards.length; i++) if (shards[i].id === id) return i;
  return -1;
}
export function shardIndex(shards: readonly IndexedShard[], p: SourcePoint) {
  if (!shards.length) return -1;
  const table = getLookup(shards);
  if (!table) return scanShardIndex(shards, p);
  if (p.kind === 'page') {
    if (table.allPageLinear) {
      if (!(p.page >= 1)) return -1;
      const idx = Math.floor(p.page) - 1;
      return idx < shards.length ? idx : shards.length - 1;
    }
    return searchBucket(table.pages, p.page);
  }
  if (p.kind === 'text') return searchBucket(table.texts, p.offset);
  return searchBucket(table.entries?.get(p.href), p.offset);
}
export function pageOf(index: IndexedBook, l: Locator) {
  const src = l.source;
  if (src.kind === 'page')
    return Math.min(index.pages.total, Math.max(1, src.page));
  const i = Math.max(0, shardIndex(index.shards, src)),
    shard = index.shards[i];
  if (!shard) return 1;
  const first = index.pages.shardStarts[i],
    next = index.pages.shardStarts[i + 1] ?? index.pages.total + 1;
  const startOff =
    shard.start.kind === 'page' ? shard.start.page : shard.start.offset;
  const endOff = shard.end
    ? shard.end.kind === 'page'
      ? shard.end.page
      : shard.end.offset
    : 0;
  const length = Math.max(1, shard.end ? endOff - startOff : shard.chars.value);
  const rawFrac = (src.offset - startOff + (src.char || 0)) / length;
  const frac = rawFrac <= 0 ? 0 : rawFrac >= 0.999999 ? 0.999999 : rawFrac;
  const p = first + Math.floor(frac * (next - first));
  return p < 1 ? 1 : p > index.pages.total ? index.pages.total : p;
}
export function atPage(index: IndexedBook, page: number): Locator | undefined {
  if (!Number.isInteger(page) || page < 1 || page > index.pages.total) return;
  if (index.shards[0]?.start.kind === 'page')
    return { v: 1, source: { kind: 'page', page } };
  const starts = index.pages.shardStarts;
  let lo = 0,
    hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] < page) lo = mid + 1;
    else hi = mid;
  }
  let i = lo < starts.length ? lo : index.shards.length - 1;
  if (i < starts.length && starts[i] > page) i = Math.max(0, i - 1);
  const s = index.shards[i],
    start = s.start;
  if (start.kind === 'page') return locator(start);
  const pages = (starts[i + 1] || index.pages.total + 1) - starts[i];
  const length = s.end ? offsetOf(s.end) - start.offset : s.chars.value;
  const offset =
    start.offset + Math.ceil(((page - starts[i]) / Math.max(pages, 1)) * length);
  if (start.kind === 'entry' && !start.fragment && start.char === undefined)
    return { v: 1, source: { kind: 'entry', href: start.href, offset } };
  if (start.kind === 'text' && start.char === undefined)
    return { v: 1, source: { kind: 'text', offset } };
  return locator({ ...start, offset });
}

// EPUB offsets start over in each document. Keep only the source coordinates
// for the current layout, so moving while the scan runs needs no second pass.
export function sourceOrder(index: IndexedBook) {
  const order = new Map<string, number>();
  for (const { start } of index.shards)
    if (start.kind === 'entry' && !order.has(start.href))
      order.set(start.href, order.size);
  function compare(a: SourcePoint, b: SourcePoint) {
    const documentOrder =
      a.kind === 'entry' && b.kind === 'entry'
        ? (order.get(a.href) ?? 0) - (order.get(b.href) ?? 0)
        : 0;
    return (
      documentOrder ||
      offsetOf(a) - offsetOf(b) ||
      (a.char || 0) - (b.char || 0)
    );
  }
  return compare;
}

export function orderedToc(
  items: readonly TocItem[],
  compare: ReturnType<typeof sourceOrder>
) {
  const flat: TocItem[] = [];
  function walk(list: readonly TocItem[]) {
    for (const item of list) {
      const at = item.target.source;
      if (at.kind !== 'entry' || !at.fragment) flat.push(item);
      if (item.children) walk(item.children);
    }
  }
  walk(items);
  // Stable sorting puts a child after its parent at a shared anchor.
  flat.sort((a, b) => compare(a.target.source, b.target.source));
  return flat;
}
