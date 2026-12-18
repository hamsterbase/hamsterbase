import { Pdb, mobiIndex } from '../container/pdb.js';
import type { Adapter, Unit } from '../core/adapter.js';
import {
  dataView,
  EbookError,
  flow,
  limit,
  Lru,
  meta,
  MiB,
  offsetOf,
  requireData,
  utf8,
} from '../core/common.js';
import type { BookHref, Chapter, Codecs, TocNode } from '../types.js';
import { markupParts } from '../markup/content.js';
import { imageInfo } from './image.js';

export async function openMobi(
  pdb: Pdb,
  codecs: Codecs,
  name: string,
  signal?: AbortSignal
): Promise<Adapter> {
  const read = (id: number, s?: AbortSignal) => pdb.record(id, 4 * MiB, s);
  function header(raw: Uint8Array) {
    const v = dataView(raw);
    requireData(utf8.decode(raw.subarray(16, 20)) === 'MOBI', 'MOBI 头无效');
    if (v.getUint16(12) !== 0) throw new EbookError('drm', 'MOBI 正文已加密');
    const len = v.getUint32(20),
      get = (at: number) => (at + 4 <= 16 + len ? v.getUint32(at) : 0xffffffff);
    const encoding = get(28) === 65001 ? 'utf-8' : 'windows-1252',
      decode = (a: Uint8Array) => new TextDecoder(encoding).decode(a);
    const fields = new Map<number, Uint8Array[]>(),
      exth = 16 + len;
    if (
      exth + 12 <= raw.length &&
      utf8.decode(raw.subarray(exth, exth + 4)) === 'EXTH'
    ) {
      let p = exth + 12;
      for (let i = 0; i < v.getUint32(exth + 8); i++) {
        requireData(p + 8 <= raw.length, 'EXTH 字段缺失');
        const id = v.getUint32(p),
          n = v.getUint32(p + 4);
        requireData(n >= 8 && p + n <= raw.length, 'EXTH 长度无效');
        const list = fields.get(id) || [];
        list.push(raw.subarray(p + 8, p + n));
        fields.set(id, list);
        p += n;
      }
    }
    const text = (id: number) => (fields.get(id) || []).map(decode),
      number = (id: number) => {
        const a = fields.get(id)?.[0];
        return a && a.length >= 4 ? dataView(a).getUint32(0) : undefined;
      };
    return {
      get,
      encoding,
      text,
      number,
      title: text(503)[0] || decode(raw.subarray(get(84), get(84) + get(88))),
      version: get(36),
      compression: v.getUint16(0),
      count: v.getUint16(8),
      size: v.getUint32(4),
      recordSize: v.getUint16(10) || 4096,
      trailing: len >= 228 ? v.getUint16(242) : 0,
    };
  }
  let base = 0,
    h = header(await read(0, signal));
  const resources = h.get(108),
    boundary = h.number(121);
  if (h.version < 8 && boundary !== undefined && boundary !== 0xffffffff) {
    base = boundary;
    h = header(await read(base, signal));
  }
  const load = (id: number, s?: AbortSignal) => read(id + base, s),
    kf = h.version >= 8;
  requireData(h.count > 0 && h.recordSize <= 65535, 'MOBI 文本记录无效');
  const decoder =
    h.compression === 17480
      ? await (async () => {
          const n = h.get(116);
          limit(n > 1 && n < 128, 'HUFF 码表数无效');
          const huff = await load(h.get(112), signal),
            cdic = [];
          for (let i = 1; i < n; i++)
            cdic.push(await load(h.get(112) + i, signal));
          return codecs.createHuffCdicDecoder({ huff, cdic });
        })()
      : undefined;
  if (![1, 2, 17480].includes(h.compression))
    throw new EbookError('unsupported', 'MOBI 压缩方式未知');
  // Filepos links use physical text offsets. Restorable record lengths map them to stable virtual coordinates.
  const lengths = new Map<number, number>(),
    ends = [0];
  function rememberLength(n: number, length: number) {
    lengths.set(n, length);
    while (lengths.has(ends.length - 1))
      ends.push(ends[ends.length - 1] + lengths.get(ends.length - 1)!);
  }
  const fileHref = (position: number): BookHref => ({
    kind: 'entry',
    href: 'filepos/' + position,
  });
  function hrefPoint(target: BookHref) {
    if (kf || target.kind !== 'entry' || !/^filepos\/\d+$/.test(target.href))
      return;
    const position = Number(target.href.slice(8)),
      known = ends.length - 1;
    let recordIndex: number, inRecord: number;
    if (position >= ends[known]) {
      const remaining = position - ends[known];
      recordIndex = known + Math.floor(remaining / h.recordSize);
      inRecord = remaining % h.recordSize;
      if (recordIndex >= h.count) {
        recordIndex = h.count - 1;
        inRecord = lengths.get(recordIndex) || 0;
      }
    } else {
      let lo = 0,
        hi = known;
      while (lo + 1 < hi) {
        const m = (lo + hi) >>> 1;
        if (ends[m] <= position) lo = m;
        else hi = m;
      }
      recordIndex = lo;
      inRecord = position - ends[lo];
    }
    return {
      kind: 'text' as const,
      offset: (recordIndex + 1) * 4096 + inRecord,
    };
  }
  const records = new Lru<Uint8Array>(256 * 1024);
  let nextRecord = -1;
  async function record(n: number, s?: AbortSignal) {
    const cached = records.get(String(n));
    if (cached) return cached;
    // Only extend consecutive text reads, stopping before images and indexes.
    const id = base + n + 1;
    let data = await pdb.record(
      id,
      4 * MiB,
      s,
      n === nextRecord ? base + h.count : undefined
    );
    nextRecord = n + 1;
    for (let flags = h.trailing >>> 1; flags; flags >>>= 1)
      if (flags & 1) {
        let len = 0;
        for (let i = Math.max(0, data.length - 4); i < data.length; i++) {
          if (data[i] & 128) len = 0;
          len = len * 128 + (data[i] & 127);
        }
        requireData(len > 0 && len <= data.length, 'MOBI 尾部数据无效');
        data = data.subarray(0, data.length - len);
      }
    if (h.trailing & 1)
      data = data.subarray(0, data.length - ((data[data.length - 1] & 3) + 1));
    // A cached uncompressed record must not pin the entire read window.
    const out = decoder
      ? decoder.decode(data, h.recordSize)
      : h.compression === 2
      ? codecs.decompressPalmDoc(data, h.recordSize)
      : data.slice();
    if (!kf) rememberLength(n, out.length);
    records.put(String(n), out, out.length);
    return out;
  }
  const units: Unit[] = [],
    sections: {
      offset: number;
      length: number;
      frags: { at: number; offset: number; length: number; id: number }[];
    }[] = [],
    fragById = new Map<
      number,
      { sectionIndex: number; at: number; length: number }
    >();
  if (kf && h.get(252) !== 0xffffffff && h.get(252) > 0) {
    const skel = (await mobiIndex((n) => load(n, signal), h.get(252))).rows,
      frags =
        h.get(248) !== 0xffffffff
          ? (await mobiIndex((n) => load(n, signal), h.get(248))).rows
          : [];
    let f = 0;
    for (const row of skel) {
      const [offset, length] = row.tags[6],
        num = row.tags[1][0],
        sectionIndex = sections.length,
        parts = frags.slice(f, f + num).map((r) => {
          const item = {
            at: Number(r.name) - offset,
            offset: r.tags[6][0],
            length: r.tags[6][1],
            id: r.tags[4][0],
          };
          if (!fragById.has(item.id))
            fragById.set(item.id, {
              sectionIndex,
              at: item.at,
              length: item.length,
            });
          return item;
        });
      f += num;
      sections.push({ offset, length, frags: parts });
      units.push({
        id: 'k' + units.length + '@0',
        start: { kind: 'entry', href: 'section-' + units.length, offset: 0 },
        size: length + parts.reduce((n, r) => n + r.length, 0),
      });
    }
  } else
    for (let i = 0; i < h.count; i++)
      units.push({
        id: 'm@' + (i + 1) * 4096,
        start: { kind: 'text', offset: (i + 1) * 4096 },
        size: h.recordSize,
      });
  const resource = (id: string) =>
    /^resource-\d+$/.test(id) ? { id, mediaType: 'image/jpeg' } : undefined;
  const cover = h.number(201),
    coverId = cover === undefined ? undefined : 'resource-' + (cover + 1);
  async function readInto(start: number, target: Uint8Array, s?: AbortSignal) {
    const len = target.length;
    let pos = start;
    while (pos < start + len) {
      const i = Math.floor(pos / h.recordSize);
      const data = await record(i, s),
        off = pos % h.recordSize,
        n = Math.min(data.length - off, start + len - pos);
      requireData(n > 0, 'KF8 正文范围无效');
      target.set(data.subarray(off, off + n), pos - start);
      pos += n;
    }
  }
  const toc: TocNode[] = [],
    chapters: Chapter[] = [];
  const textDecoder = new TextDecoder(h.encoding);
  function entryTarget(fid: number, off: number): BookHref | undefined {
    const hit = fragById.get(fid);
    if (!hit) return;
    return {
      kind: 'entry',
      href: 'section-' + hit.sectionIndex,
      fragment: 'pos-' + fid + '-' + off,
    };
  }
  function fragmentOffset(href: string, fragment: string) {
    const match = /^pos-(\d+)-(\d+)$/.exec(fragment);
    if (!match) return;
    const sectionIndex = Number(href.slice(8));
    const fid = Number(match[1]);
    const hit = fragById.get(fid);
    if (hit && hit.sectionIndex === sectionIndex)
      return hit.at + Math.min(hit.length, Number(match[2]));
    const section = sections[sectionIndex],
      frag = section?.frags.find((f) => f.id === fid);
    if (frag) return frag.at + Math.min(frag.length, Number(match[2]));
  }
  if (h.get(244) > 0 && h.get(244) < 0xffffffff) {
    const { rows, labels } = await mobiIndex(
        (n) => load(n, signal),
        h.get(244)
      ),
      parents = new Map<number, TocNode>();
    for (const [i, { tags }] of rows.entries()) {
      const target =
        kf && tags[6]
          ? entryTarget(tags[6][0], tags[6][1] || 0)
          : fileHref(tags[1]?.[0] || 0);
      if (!target) continue;
      const title = labels.get(tags[3]?.[0]) || String(i + 1),
        depth = (tags[4]?.[0] || 0) + 1;
      const node: TocNode = {
        id: 'toc-' + i,
        label: title,
        target,
        children: [],
      };
      parents.set(i, node);
      const parent = parents.get(tags[21]?.[0]);
      if (parent && parent !== node) (parent.children as TocNode[]).push(node);
      else toc.push(node);
      chapters.push({ title, depth, start: target });
    }
  }
  return {
    format: kf ? 'azw3' : 'mobi',
    metadata: {
      ...meta(h.title || name),
      authors: h.text(100),
      publisher: h.text(101)[0],
      description: h.text(103)[0],
      subjects: h.text(105),
      language: h.text(524)[0],
      identifiers: h.text(104).map((value) => ({ scheme: 'ISBN', value })),
      cover: coverId,
    },
    rendition: flow,
    toc,
    chapters,
    units,
    fragmentOffset,
    hrefPoint,
    restoreUnit(n, info) {
      const length = info[0]?.sourceBytes;
      if (!kf && length !== undefined) rememberLength(n, length);
    },
    async *parts(unit, s) {
      const start = unit.start,
        baseName = start.kind === 'entry' ? start.href : '';
      let window: { start: number; end: number } | undefined,
        inputStart = offsetOf(start);
      const prefix: Uint8Array[] = [];
      const recordIndex = start.kind === 'text' ? start.offset / 4096 - 1 : -1;
      if (recordIndex >= 0) {
        const current = await record(recordIndex, s);
        window = { start: inputStart, end: inputStart + current.length };
        // Kindle records are arbitrary compressed byte slices of one HTML stream.
        // Replay a nearby paragraph boundary and allow the lexer to finish the last token.
        for (
          let i = recordIndex - 1;
          i >= Math.max(0, recordIndex - 64) &&
          window.start - inputStart < 256 * 1024;
          i--
        ) {
          const previous = await record(i, s);
          prefix.unshift(previous);
          inputStart -= previous.length;
          if (
            previous.includes(60) &&
            /<(?:body|p|h[1-6]|mbp:pagebreak)\b/i.test(
              textDecoder.decode(previous)
            )
          )
            break;
        }
        if (prefix.length && h.encoding === 'utf-8') {
          const first = prefix[0];
          let skipped = 0;
          while (skipped < first.length && (first[skipped] & 0xc0) === 0x80)
            skipped++;
          inputStart += skipped;
          prefix[0] = first.subarray(skipped);
        }
      }
      async function* input() {
        if (start.kind !== 'entry') {
          yield* prefix;
          for (let i = recordIndex; i < h.count; i++) yield await record(i, s);
          return;
        }
        const section = sections[Number(start.href.slice(8))];
        limit(unit.size < 32 * MiB, 'KF8 章节过大');
        // Keep the unread skeleton at the end of the output. Fragment offsets
        // refer to the chapter after all preceding insertions.
        const chapter = new Uint8Array(unit.size);
        let gap = unit.size - section.length,
          cursor = 0;
        await readInto(section.offset, chapter.subarray(gap), s);
        for (const { at, offset, length } of section.frags) {
          requireData(
            at >= 0 && at <= chapter.length - gap,
            'KF8 片段位置错误'
          );
          if (at > cursor) chapter.copyWithin(cursor, cursor + gap, at + gap);
          else if (at < cursor) chapter.copyWithin(at + gap, at, cursor);
          cursor = at + length;
          await readInto(
            section.offset + section.length + offset,
            chapter.subarray(at, cursor),
            s
          );
          gap -= length;
        }
        yield chapter;
      }
      const parts = markupParts({
        unit,
        input: input(),
        start: inputStart,
        textWindow: window,
        resource,
        base: baseName,
        link: (url) => {
          if (!kf && /^filepos:\d+$/.test(url))
            return { kind: 'entry', href: 'filepos/' + Number(url.slice(8)) };
          const pos = /^kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/i.exec(url);
          if (pos) {
            const t = entryTarget(parseInt(pos[1], 32), parseInt(pos[2], 32));
            if (t?.kind === 'entry') return t;
          }
        },
        encoding: h.encoding,
        byteLength: h.encoding === 'windows-1252' ? (s) => s.length : undefined,
        signal: s,
      });
      for await (const part of parts) {
        if (!kf) part.sourceBytes = lengths.get(offsetOf(start) / 4096 - 1);
        yield part;
      }
    },
    async resource(id, s) {
      requireData(resource(id), 'MOBI 资源引用无效');
      const raw = await pdb.record(
        resources + Number(id.slice(9)) - 1,
        pdb.reader.budgets.resourceMaxBytes,
        s
      );
      return imageInfo(raw, 'image/jpeg', pdb.reader.budgets.resourceMaxPixels);
    },
    close: () => decoder?.dispose?.(),
  };
}
