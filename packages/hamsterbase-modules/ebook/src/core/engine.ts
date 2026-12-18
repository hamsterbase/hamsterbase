import type {
  BookHref,
  Chapter,
  Locator,
  ShardText,
  TextLayer,
  SourcePoint,
  TocNode,
} from '../types.js';
import {
  check,
  EbookError,
  ENGINE_VERSION,
  limit,
  Lru,
  offsetOf,
  RangeReader,
  requireData,
} from './common.js';
import { BookCache } from './cache.js';
import {
  type Adapter,
  type IndexedBook,
  type IndexedShard,
  type Part,
} from './adapter.js';
import { sameSpace, shardIndexById } from './positions.js';

const whitespace = /\s/;
// Version just the source records that now carry paragraph continuity.
const textKey = 'text/v2/';
const partKey = 'part/v2/';
function weight(text: string) {
  let count = 0,
    inWord = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if ((c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af)) {
      count++;
      inWord = false;
    } else if (
      c < 128 ? c === 32 || (c >= 9 && c <= 13) : whitespace.test(text[i])
    )
      inWord = false;
    else if (!inWord) {
      count++;
      inWord = true;
    }
  }
  return count;
}
function blocksWeight(blocks: ShardText['blocks']): {
  chars: number;
  textLen: number;
} {
  let chars = 0,
    textLen = 0;
  for (let b = 0; b < blocks.length; b++) {
    const t = blocks[b].text;
    chars += weight(t);
    textLen += t.length + (b > 0 ? 1 : 0);
  }
  return { chars, textLen };
}
export class Engine {
  private groups: IndexedShard[][];
  private done = new Set<number>();
  private content: Lru<Part>;
  private resources: Lru<Awaited<ReturnType<NonNullable<Adapter['resource']>>>>;
  private entryUnits = new Map<string, number>();
  private unitIds = new Set<string>();
  private cursor?: {
    unit: number;
    end: number;
    iterator: AsyncIterator<{ id: string; part: Part }>;
    signal?: AbortSignal;
  };
  private foreground = Promise.resolve();
  private totalShards = 0;
  private revision = 0;
  private tocVersion = 0;
  private cachedTocVersion = -1;
  private cachedToc: TocNode[] = [];
  private cachedChapters: Chapter[] = [];
  private shardsVersion = 0;
  private cachedShardsVersion = -1;
  private cachedShards: IndexedShard[] = [];
  private cachedStarts: number[] = [];
  private cachedTotal = 1;
  private snapshot?: IndexedBook;
  private closed = false;
  constructor(
    readonly reader: RangeReader,
    readonly adapter: Adapter,
    readonly cache: BookCache
  ) {
    this.content = new Lru(reader.budgets.shardCacheBytes);
    this.resources = new Lru(reader.budgets.resourceCacheBytes);
    this.groups = adapter.units.map((u, i) => {
      this.unitIds.add(u.id);
      if (u.start.kind === 'entry' && !this.entryUnits.has(u.start.href))
        this.entryUnits.set(u.start.href, i);
      return [
        {
          id: u.id,
          start: u.start,
          unit: i,
          kind: u.fixed ? 'fixed' : 'flow',
          linear: u.linear !== false,
          chapterStart: true,
          breakBefore: true,
          pageSpread: u.spread,
          chars: { value: u.size, exact: false },
        },
      ];
    });
    this.totalShards = this.groups.length;
  }
  private replaceGroup(unit: number, next: IndexedShard[]) {
    const oldGroup = this.groups[unit];
    if (
      oldGroup.length === next.length &&
      next.every((s, idx) => oldGroup[idx] === s)
    )
      return;
    if (
      !!this.adapter.hrefPoint ||
      !this.adapter.chapters.length ||
      this.hasTocData(oldGroup) ||
      this.hasTocData(next)
    )
      this.tocVersion++;
    this.totalShards += next.length - oldGroup.length;
    this.groups[unit] = next;
    this.shardsVersion++;
  }
  private setShard(unit: number, idx: number, shard: IndexedShard) {
    const group = this.groups[unit];
    const old = group[idx];
    if (old === shard) return;
    if (
      !!this.adapter.hrefPoint ||
      (!this.adapter.chapters.length && idx === 0) ||
      (old && this.shardHasTocData(old)) ||
      this.shardHasTocData(shard)
    )
      this.tocVersion++;
    if (!old && idx >= group.length) {
      this.totalShards += idx - group.length + 1;
    }
    group[idx] = shard;
    this.shardsVersion++;
  }
  private validUnitShards(unit: number, list: IndexedShard[]) {
    if (!Array.isArray(list) || !list.length) return false;
    const seen = new Set<string>();
    for (let j = 0; j < list.length; j++) {
      const p = list[j];
      if (
        !p ||
        typeof p.id !== 'string' ||
        !p.id ||
        p.unit !== unit ||
        !p.chars?.exact ||
        !p.start
      )
        return false;
      const expected = this.shardId(unit, p.start, j, seen);
      if (p.id !== expected) return false;
      seen.add(p.id);
    }
    return true;
  }
  async restore() {
    const saved = await this.cache.get<IndexedShard[][]>('index');
    if (
      saved?.length === this.groups.length &&
      saved.every((g, i) => this.validUnitShards(i, g))
    ) {
      const allIds = new Set<string>();
      for (let i = 0; i < saved.length; i++) {
        for (const p of saved[i]) {
          if (allIds.has(p.id)) return;
          allIds.add(p.id);
        }
      }
      this.groups = saved;
      let total = 0;
      for (let i = 0; i < saved.length; i++) {
        const g = saved[i];
        total += g.length;
        this.adapter.restoreUnit?.(i, g);
        this.done.add(i);
      }
      this.totalShards = total;
      this.shardsVersion++;
      this.tocVersion++;
      this.changed();
    }
  }
  private changed() {
    this.revision++;
    this.snapshot = undefined;
  }
  private shardHasTocData(s: IndexedShard) {
    if (s.headings?.length) return true;
    if (s.anchors) {
      for (const k in s.anchors)
        if (Object.prototype.hasOwnProperty.call(s.anchors, k)) return true;
    }
    return false;
  }
  private hasTocData(shards: readonly IndexedShard[]) {
    for (let i = 0; i < shards.length; i++) {
      if (this.shardHasTocData(shards[i])) return true;
    }
    return false;
  }
  get index(): IndexedBook {
    if (this.snapshot) return this.snapshot;
    const a = this.adapter;
    const pdf = a.format === 'pdf';
    let shards: IndexedShard[], starts: number[], total: number;
    if (this.cachedShardsVersion === this.shardsVersion) {
      shards = this.cachedShards;
      starts = this.cachedStarts;
      total = this.cachedTotal;
    } else {
      // oxlint-disable-next-line no-new-array
      shards = new Array<IndexedShard>(this.totalShards);
      let sp = 0;
      for (let g = 0; g < this.groups.length; g++) {
        const grp = this.groups[g];
        for (let j = 0; j < grp.length; j++) shards[sp++] = grp[j];
      }
      if (sp !== shards.length) shards.length = sp;
      let sum = 0;
      // oxlint-disable-next-line no-new-array
      starts = new Array<number>(shards.length);
      if (pdf) {
        for (let i = 0; i < shards.length; i++) starts[i] = i + 1;
        total = shards.length;
      } else {
        for (let i = 0; i < shards.length; i++) {
          starts[i] = Math.floor(sum / 1000) + 1;
          sum += shards[i].chars.value;
        }
        total = Math.max(
          1,
          Math.ceil(sum / 1000),
          starts[starts.length - 1] || 1
        );
      }
      this.cachedShards = shards;
      this.cachedStarts = starts;
      this.cachedTotal = total;
      this.cachedShardsVersion = this.shardsVersion;
    }
    let chapters: Chapter[], toc: TocNode[];
    if (this.cachedTocVersion === this.tocVersion) {
      chapters = this.cachedChapters;
      toc = this.cachedToc;
    } else {
      chapters = [];
      toc = [];
      let anchorIndex: Map<string, Map<string, number>> | undefined;
      const find = (href: BookHref): SourcePoint | undefined => {
        const special = a.hrefPoint?.(href);
        if (special) return special;
        if (href.kind !== 'entry') return href;
        if (!href.fragment) return { ...href, offset: 0 };
        const known = a.fragmentOffset?.(href.href, href.fragment);
        if (known !== undefined)
          return { kind: 'entry', href: href.href, offset: known };
        if (!anchorIndex) {
          anchorIndex = new Map();
          for (let i = 0; i < shards.length; i++) {
            const p = shards[i];
            if (p.start.kind !== 'entry' || !p.anchors) continue;
            let map = anchorIndex.get(p.start.href);
            if (!map) {
              map = new Map();
              anchorIndex.set(p.start.href, map);
            }
            for (const k in p.anchors) {
              if (
                Object.prototype.hasOwnProperty.call(p.anchors, k) &&
                !map.has(k)
              )
                map.set(k, p.anchors[k]);
            }
          }
        }
        const off = anchorIndex.get(href.href)?.get(href.fragment);
        if (off !== undefined)
          return { kind: 'entry', href: href.href, offset: off };
      };
      const fill = (nodes: readonly TocNode[]): TocNode[] =>
        nodes.map((n) => ({
          ...n,
          resolved: find(n.target),
          children: fill(n.children),
        }));
      if (a.chapters.length) {
        chapters.push(
          ...a.chapters.map((c) => ({ ...c, resolved: find(c.start) }))
        );
        toc.push(...fill(a.toc));
      } else {
        let parent: TocNode | undefined;
        for (const p of shards)
          for (const h of p.headings || []) {
            const target = { kind: 'text' as const, offset: h.offset },
              node = {
                id: 'h' + h.offset,
                label: h.title,
                target,
                resolved: target,
                children: [] as TocNode[],
              };
            chapters.push({
              title: h.title,
              depth: h.depth,
              start: target,
              resolved: target,
            });
            if (h.depth === 1 || !parent) toc.push(node);
            else (parent.children as TocNode[]).push(node);
            if (h.depth === 1) parent = node;
          }
        if (!chapters.length && a.format !== 'pdf')
          for (const group of this.groups) {
            const p = group[0];
            chapters.push({
              title:
                this.groups.length === 1
                  ? a.metadata.title
                  : '§ ' + (p.unit + 1),
              depth: 1,
              start: p.start,
              resolved: p.start,
            });
          }
      }
      this.cachedToc = toc;
      this.cachedChapters = chapters;
      this.cachedTocVersion = this.tocVersion;
    }
    const complete = this.done.size === this.groups.length;
    this.snapshot = {
      engineVersion: ENGINE_VERSION,
      revision: this.revision,
      completeness: complete
        ? 'complete'
        : this.revision
        ? 'partial'
        : 'skeleton',
      metadata: a.metadata,
      rendition: a.rendition,
      toc,
      chapters,
      shards,
      pages: {
        total,
        exact: pdf || complete,
        shardStarts: starts,
      },
      printedPages: a.printedPages,
    };
    return this.snapshot;
  }
  private shardId(
    unit: number,
    start: SourcePoint,
    i: number,
    seen?: Set<string>
  ) {
    const u = this.adapter.units[unit];
    if (i === 0) return u.id;
    const off = offsetOf(start);
    const base = u.id.replace(/@\d+$/, '@' + off);
    const next = this.adapter.units[unit + 1];
    const outOfNominal =
      off < offsetOf(u.start) ||
      (next !== undefined &&
        sameSpace(u.start, next.start) &&
        off >= offsetOf(next.start));
    return outOfNominal || this.unitIds.has(base) || seen?.has(base)
      ? base + '-' + unit + '-' + i
      : base;
  }
  private async *scan(
    unit: number,
    s?: AbortSignal
  ): AsyncGenerator<{ id: string; part: Part }> {
    check(s);
    requireData(!this.closed, '书籍已关闭');
    const u = this.adapter.units[unit];
    let i = 0;
    const info: IndexedShard[] = [];
    const seen = new Set<string>();
    const stream = this.adapter.parts(u, s);
    try {
      for await (const part of stream) {
        check(s);
        const idx = i++;
        const id = this.shardId(unit, part.start, idx, seen);
        seen.add(id);
        const { chars, textLen } = blocksWeight(part.text.blocks);
        const p: IndexedShard = {
          id,
          start: part.start,
          end: part.end,
          unit,
          kind: part.content.kind === 'flow' ? 'flow' : 'fixed',
          linear: u.linear !== false,
          chapterStart: i === 1 || !!part.headings?.length,
          breakBefore: i === 1,
          pageSpread: u.spread,
          chars: { value: chars, exact: true },
          anchors: part.anchors,
          headings: part.headings,
          ...(part.sourceBytes === undefined
            ? {}
            : { sourceBytes: part.sourceBytes }),
          ...(part.content.kind === 'fixed-page'
            ? {
                fixedSize: {
                  width: part.content.width,
                  height: part.content.height,
                },
              }
            : {}),
        };
        info.push(p);
        if (!this.done.has(unit)) {
          this.setShard(unit, i - 1, p);
          const end = offsetOf(part.end);
          // A MOBI record can be shorter than its nominal size. Only expose
          // a provisional next shard if the decoded record still has bytes.
          const remaining = offsetOf(u.start) + (part.sourceBytes ?? u.size) - end;
          if (
            p.kind === 'flow' &&
            end > offsetOf(part.start) &&
            remaining > 0 &&
            !this.groups[unit][i]?.end
          ) {
            this.setShard(unit, i, {
              ...p,
              id: this.shardId(unit, part.end, i, seen),
              start: part.end,
              end: undefined,
              anchors: undefined,
              headings: undefined,
              chapterStart: false,
              breakBefore: false,
              chars: {
                value: remaining,
                exact: false,
              },
            });
          }
          this.changed();
        }
        const size =
          (textLen + ('html' in part.content ? part.content.html.length : 0)) *
            2 +
          512;
        this.content.put(id, part, size);
        if (this.cache.enabled) {
          await this.cache.stage(textKey + id, part.text, textLen * 2);
          if (u.size > 256 * 1024 || this.adapter.format === 'mobi')
            await this.cache.stage(partKey + id, part, size);
        }
        yield { id, part };
      }
    } catch (e) {
      if (
        !(e instanceof EbookError) ||
        (e.code !== 'corrupted' && e.code !== 'budget-exceeded') ||
        this.adapter.format !== 'epub'
      )
        throw e;
      const p = info.length ? info[info.length - 1].end! : u.start;
      const span = { start: p, end: p },
        part: Part = {
          ...span,
          content: {
            kind: 'flow',
            span,
            html: '',
            resources: [],
            diagnostics: [
              { severity: 'error', code: e.code, message: e.message },
            ],
          },
          text: { blocks: [] },
        };
      const id = this.shardId(unit, part.start, i, seen);
      seen.add(id);
      info.push({
        ...this.groups[unit][0],
        id,
        ...span,
        chars: { value: 0, exact: true },
      });
      this.content.put(id, part, 512);
      yield { id, part };
    }
    if (!this.done.has(unit)) {
      this.replaceGroup(unit, info);
      this.done.add(unit);
      this.changed();
      if (this.cache.enabled)
        await this.cache.stage('unit/' + unit, info, info.length * 256);
    }
  }
  unitFor(p: SourcePoint) {
    if (p.kind === 'entry') return this.entryUnits.get(p.href) ?? -1;
    if (p.kind === 'page') return p.page - 1;
    let low = 0,
      high = this.adapter.units.length;
    while (low + 1 < high) {
      const mid = (low + high) >> 1;
      if (offsetOf(this.adapter.units[mid].start) <= p.offset) low = mid;
      else high = mid;
    }
    if (
      low > 0 &&
      this.groups[low][0].start.kind === 'text' &&
      offsetOf(this.groups[low][0].start) > p.offset
    )
      low--;
    return low;
  }
  private locate(
    unit: number,
    match: (part: Part, id: string) => boolean,
    s?: AbortSignal,
    minimum = 0
  ) {
    const work = this.foreground.then(async () => {
      requireData(unit >= 0 && unit < this.groups.length, '目标超出书籍范围');
      check(s);
      if (
        !this.cursor ||
        this.cursor.unit !== unit ||
        this.cursor.end > minimum ||
        this.cursor.signal?.aborted
      ) {
        await this.cursor?.iterator.return?.();
        this.cursor = {
          unit,
          end: -1,
          iterator: this.scan(unit, s)[Symbol.asyncIterator](),
          signal: s,
        };
      }
      const cursor = this.cursor;
      let last: { id: string; part: Part } | undefined;
      try {
        while (true) {
          check(s);
          const next = await cursor.iterator.next();
          if (next.done) {
            this.cursor = undefined;
            break;
          }
          last = next.value;
          cursor.end = offsetOf(last.part.end);
          if (match(last.part, last.id)) return last;
        }
      } catch (e) {
        this.cursor = undefined;
        await cursor.iterator.return?.();
        throw e;
      }
      if (!last) {
        const group = this.groups[unit],
          id = group[group.length - 1].id;
        const part = this.content.get(id);
        if (part) return { id, part };
      }
      requireData(last, '分片不存在');
      return last;
    });
    this.foreground = work.then(
      () => {},
      () => {}
    );
    return work;
  }
  async resolve(target: BookHref | Locator, s?: AbortSignal) {
    check(s);
    let point: SourcePoint, fragment: string | undefined;
    const original = 'v' in target ? target : undefined;
    if ('v' in target) {
      point = target.source;
      if (point.kind === 'entry' && point.fragment) {
        fragment = point.fragment;
        point = { kind: 'entry', href: point.href, offset: point.offset };
      }
    } else if (target.kind === 'entry') {
      point = this.adapter.hrefPoint?.(target) || {
        kind: 'entry',
        href: target.href,
        offset: 0,
      };
      fragment = target.fragment;
    } else point = target;
    if (point.kind === 'entry' && fragment) {
      const off = this.adapter.fragmentOffset?.(point.href, fragment);
      if (off !== undefined) {
        point = { ...point, offset: off };
        fragment = undefined;
      }
    }
    let unit = this.unitFor(point);
    if (unit < 0 || unit >= this.groups.length) {
      unit = Math.max(
        0,
        Math.min(
          this.groups.length - 1,
          Math.floor((original?.progression || 0) * this.groups.length)
        )
      );
      point = this.adapter.units[unit].start;
    }
    const current = this.groups[unit],
      off = offsetOf(point);
    let info = current.find((p) =>
      fragment
        ? p.anchors && Object.prototype.hasOwnProperty.call(p.anchors, fragment)
        : p.end &&
          (p.start.kind === 'page' ||
            (off >= offsetOf(p.start) && off < offsetOf(p.end)))
    );
    if (!info) {
      const item = await this.locate(
        unit,
        (p) =>
          fragment
            ? !!p.anchors &&
              Object.prototype.hasOwnProperty.call(p.anchors, fragment)
            : p.start.kind === 'page' || off < offsetOf(p.end),
        s,
        fragment ? 0 : off
      );
      info =
        this.groups[unit].find((p) => p.id === item.id) || this.groups[unit][0];
    }
    if (fragment && point.kind === 'entry')
      point = {
        ...point,
        offset: info.anchors?.[fragment] ?? offsetOf(info.start),
      };
    return {
      shardId: info.id,
      locator: { ...original, v: 1 as const, source: point },
    };
  }
  private validCachedText(id: string, text: ShardText) {
    if (!Array.isArray(text.blocks)) return false;
    const shards = this.index.shards;
    const idx = shardIndexById(shards, id);
    const info = idx >= 0 ? shards[idx] : undefined;
    if (
      info?.end &&
      info.start.kind === 'text' &&
      text.blocks.length > 0 &&
      (text.blocks[0].offset < offsetOf(info.start) ||
        text.blocks[0].offset >= offsetOf(info.end))
    )
      return false;
    return true;
  }
  async part(id: string, s?: AbortSignal): Promise<Part> {
    check(s);
    const old = this.content.get(id);
    if (old) return old;
    const cached = await this.cache.get<Part>(partKey + id);
    if (cached?.content && cached.text && this.validCachedText(id, cached.text))
      return cached;
    const shards = this.index.shards;
    const idx = shardIndexById(shards, id);
    const info = idx >= 0 ? shards[idx] : undefined;
    requireData(info, '未知分片 ' + id);
    const item = await this.locate(
      info.unit,
      (_, key) => key === id,
      s,
      offsetOf(info.start)
    );
    requireData(item.id === id, '分片已变更');
    return item.part;
  }
  async text(id: string, s?: AbortSignal): Promise<ShardText> {
    check(s);
    const old = this.content.get(id);
    if (old) return old.text;
    const cached = await this.cache.get<ShardText>(textKey + id);
    if (cached && this.validCachedText(id, cached)) return cached;
    return (await this.part(id, s)).text;
  }
  async resource(id: string, s?: AbortSignal) {
    check(s);
    requireData(this.adapter.resource, '该书没有资源');
    const cached = this.resources.get(id);
    if (cached) return cached;
    const result = await this.adapter.resource(id, s);
    this.resources.put(id, result, result.bytes.length);
    return result;
  }
  async textLayer(id: string, signal?: AbortSignal): Promise<TextLayer> {
    check(signal);
    requireData(
      this.adapter.layer && /^p@\d+$/.test(id),
      '该分片没有 PDF 文字层'
    );
    const key = 'layer/' + id;
    const saved = await this.cache.get<TextLayer>(key);
    if (saved) {
      check(signal);
      return saved;
    }
    const layer = await this.adapter.layer(Number(id.slice(2)), signal);
    const size = layer.runs.reduce(
      (n, r) => n + r.text.length * 2 + (r.charBoxes?.length || 0) * 40,
      128
    );
    await this.cache.stage(key, layer, size);
    return layer;
  }
  private async restoreUnit(i: number) {
    if (this.done.has(i)) return true;
    const checkpoint = await this.cache.get<IndexedShard[]>('unit/' + i);
    if (!checkpoint || !this.validUnitShards(i, checkpoint)) return false;
    this.replaceGroup(i, checkpoint);
    this.adapter.restoreUnit?.(i, checkpoint);
    this.done.add(i);
    this.tocVersion++;
    this.changed();
    return true;
  }
  async build(s?: AbortSignal, notify?: () => void) {
    let yielded = performance.now();
    const useCache = this.cache.enabled;
    for (let i = 0; i < this.groups.length; i++) {
      check(s);
      if (this.done.has(i) || (useCache && (await this.restoreUnit(i)))) continue;
      for await (const { part } of this.scan(i, s)) {
        let textBytes = 0;
        const blocks = part.text.blocks;
        for (let k = 0; k < blocks.length; k++) textBytes += blocks[k].text.length;
        const size =
          (textBytes +
            ('html' in part.content ? part.content.html.length : 0)) *
            2 +
          256;
        limit(
          size <= this.reader.budgets.indexBuildBytes,
          '建索引工作集超过预算'
        );
        if (performance.now() - yielded > 16) {
          notify?.();
          await new Promise<void>((r) => setTimeout(r, 0));
          yielded = performance.now();
        }
      }
    }
    if (useCache) await this.cache.set('index', this.groups);
    notify?.();
  }
  /** Iterate one source unit without collecting the book or rescanning hot shards. */
  async *texts(unit: number, signal?: AbortSignal) {
    if (this.done.has(unit) || (this.cache.enabled && (await this.restoreUnit(unit)))) {
      for (const part of this.groups[unit])
        yield await this.text(part.id, signal);
    } else {
      for await (const { part } of this.scan(unit, signal)) yield part.text;
    }
  }
  flushCache() {
    return this.cache.flush();
  }
  metrics() {
    const r = this.reader;
    return {
      inFlightBytes: r.inFlight,
      pdfHeapBytes: this.adapter.heapBytes?.() || 0,
      reads: r.reads,
      bytes: r.readBytes,
      merged: r.merged,
      peakInFlight: r.peakInFlight,
      shardCacheBytes: this.content.bytes,
      resourceCacheBytes: this.resources.bytes,
      ranges: r.log.slice(),
    };
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    void this.cursor?.iterator.return?.();
    this.cursor = undefined;
    this.adapter.close?.();
  }
}
