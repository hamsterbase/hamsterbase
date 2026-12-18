import type { Codecs } from '../types.js';
import {
  check,
  dataView,
  EbookError,
  KiB,
  limit,
  MiB,
  RangeReader,
  requireData,
  utf8,
} from '../core/common.js';

export interface ZipEntry {
  name: string;
  size: number;
  compressed: number;
  offset: number;
  method: number;
  flags: number;
  crc: number;
}
export function safePath(base: string, relative: string): string | undefined {
  // oxlint-disable-next-line no-control-regex
  if (/^[a-z][a-z0-9+.-]*:|^[/\\]|[\\\u0000-\u001f]/i.test(relative)) return;
  const parts = base.split('/');
  parts.pop();
  for (const part of relative.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}
export function hrefPath(base: string, url: string) {
  const hash = url.indexOf('#');
  try {
    const path = decodeURIComponent(hash < 0 ? url : url.slice(0, hash));
    const href = path ? safePath(base, path) : base;
    if (href)
      return {
        kind: 'entry' as const,
        href,
        ...(hash < 0
          ? {}
          : { fragment: decodeURIComponent(url.slice(hash + 1)) }),
      };
  } catch {
    /* Malformed URI in the book. */
  }
}
const cp437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
function u64(v: DataView, at: number) {
  const high = v.getUint32(at + 4, true);
  limit(high === 0, 'ZIP64 条目超过 4 GiB');
  return v.getUint32(at, true);
}
// Slicing-by-8 CRC32 tables (IEEE 802.3 polynomial 0xedb88320).
const crcT0 = new Uint32Array(256),
  crcT1 = new Uint32Array(256),
  crcT2 = new Uint32Array(256),
  crcT3 = new Uint32Array(256),
  crcT4 = new Uint32Array(256),
  crcT5 = new Uint32Array(256),
  crcT6 = new Uint32Array(256),
  crcT7 = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  crcT0[n] = c >>> 0;
}
for (let n = 0; n < 256; n++) {
  const c1 = (crcT0[n] >>> 8) ^ crcT0[crcT0[n] & 255];
  const c2 = (c1 >>> 8) ^ crcT0[c1 & 255];
  const c3 = (c2 >>> 8) ^ crcT0[c2 & 255];
  const c4 = (c3 >>> 8) ^ crcT0[c3 & 255];
  const c5 = (c4 >>> 8) ^ crcT0[c4 & 255];
  const c6 = (c5 >>> 8) ^ crcT0[c5 & 255];
  const c7 = (c6 >>> 8) ^ crcT0[c6 & 255];
  crcT1[n] = c1 >>> 0;
  crcT2[n] = c2 >>> 0;
  crcT3[n] = c3 >>> 0;
  crcT4[n] = c4 >>> 0;
  crcT5[n] = c5 >>> 0;
  crcT6[n] = c6 >>> 0;
  crcT7[n] = c7 >>> 0;
}
function updateCrc(crc: number, chunk: Uint8Array): number {
  let c = crc | 0;
  const len = chunk.length;
  let i = 0;
  const limit8 = len - 7;
  while (i < limit8) {
    const lo =
      c ^
      (chunk[i] |
        (chunk[i + 1] << 8) |
        (chunk[i + 2] << 16) |
        (chunk[i + 3] << 24));
    c =
      crcT7[lo & 255] ^
      crcT6[(lo >>> 8) & 255] ^
      crcT5[(lo >>> 16) & 255] ^
      crcT4[lo >>> 24] ^
      crcT3[chunk[i + 4]] ^
      crcT2[chunk[i + 5]] ^
      crcT1[chunk[i + 6]] ^
      crcT0[chunk[i + 7]];
    i += 8;
  }
  while (i < len) c = (c >>> 8) ^ crcT0[(c ^ chunk[i++]) & 255];
  return c;
}
export class Zip {
  readonly entries = new Map<string, ZipEntry>();
  constructor(readonly reader: RangeReader, private codecs: Codecs) {}
  async init(signal?: AbortSignal) {
    const r = this.reader;
    requireData(r.size >= 22, 'ZIP 文件尾缺失');
    let tail = await r.read(r.size - 22, 22, signal),
      v = dataView(tail),
      i = 0;
    if (v.getUint32(0, true) !== 0x06054b50 || v.getUint16(20, true) !== 0) {
      const length = Math.min(r.size, 65557);
      tail = await r.read(r.size - length, length, signal);
      v = dataView(tail);
      for (i = length - 22; i >= 0; i--)
        if (
          v.getUint32(i, true) === 0x06054b50 &&
          i + 22 + v.getUint16(i + 20, true) === length
        )
          break;
      requireData(i >= 0, 'ZIP 中央目录缺失');
    }
    let count = v.getUint16(i + 10, true),
      length = v.getUint32(i + 12, true),
      offset = v.getUint32(i + 16, true);
    requireData(
      v.getUint16(i + 4, true) === 0 && v.getUint16(i + 6, true) === 0,
      '不支持多卷 ZIP'
    );
    if (count === 65535 || length === 0xffffffff || offset === 0xffffffff) {
      const locator = dataView(
        await r.read(r.size - tail.length + i - 20, 20, signal)
      );
      requireData(
        locator.getUint32(0, true) === 0x07064b50,
        'ZIP64 定位器无效'
      );
      const record = dataView(await r.read(u64(locator, 8), 56, signal));
      requireData(record.getUint32(0, true) === 0x06064b50, 'ZIP64 目录无效');
      count = u64(record, 32);
      length = u64(record, 40);
      offset = u64(record, 48);
    }
    limit(count <= 20000 && length <= 16 * MiB, 'ZIP 目录超过预算');
    const raw = await r.read(offset, length, signal);
    v = dataView(raw);
    i = 0;
    for (let n = 0; n < count; n++) {
      requireData(
        i + 46 <= length && v.getUint32(i, true) === 0x02014b50,
        'ZIP 条目头无效'
      );
      const flags = v.getUint16(i + 8, true),
        nameLen = v.getUint16(i + 28, true),
        extra = i + 46 + nameLen;
      const end = extra + v.getUint16(i + 30, true),
        next = end + v.getUint16(i + 32, true);
      requireData(next <= length, 'ZIP 条目不完整');
      const nameBytes = raw.subarray(i + 46, extra);
      let name = utf8.decode(nameBytes);
      if (!(flags & 2048) && name.includes('\ufffd'))
        name = Array.from(nameBytes, (b) =>
          b < 128 ? String.fromCharCode(b) : cp437[b - 128]
        ).join('');
      const entry = {
        name,
        size: v.getUint32(i + 24, true),
        compressed: v.getUint32(i + 20, true),
        offset: v.getUint32(i + 42, true),
        method: v.getUint16(i + 10, true),
        flags,
        crc: v.getUint32(i + 16, true),
      };
      for (let j = extra; j + 4 <= end; ) {
        const tag = v.getUint16(j, true),
          size = v.getUint16(j + 2, true);
        j += 4;
        requireData(j + size <= end, 'ZIP 扩展字段不完整');
        if (tag === 1) {
          let pos = j;
          for (const key of ['size', 'compressed', 'offset'] as const)
            if (entry[key] === 0xffffffff) {
              requireData(pos + 8 <= j + size, 'ZIP64 尺寸缺失');
              entry[key] = u64(v, pos);
              pos += 8;
            }
        } else if (tag === 0x7075 && size >= 5)
          entry.name = utf8.decode(raw.subarray(j + 5, j + size));
        j += size;
      }
      if (safePath('', entry.name) === entry.name)
        this.entries.set(entry.name, entry);
      i = next;
    }
    return this;
  }
  async *stream(
    name: string,
    signal?: AbortSignal
  ): AsyncGenerator<Uint8Array> {
    const entry = this.entries.get(name);
    requireData(entry, 'ZIP 缺少条目 ' + name);
    if (entry.flags & 1) throw new EbookError('drm', 'ZIP 条目已加密');
    requireData(
      entry.method === 0 || entry.method === 8,
      '不支持的 ZIP 压缩方式'
    );
    limit(
      entry.size <= 192 * MiB &&
        entry.size <= Math.max(MiB, entry.compressed * 1100),
      'ZIP 条目解压超限'
    );
    const local = dataView(await this.reader.read(entry.offset, 30, signal));
    requireData(local.getUint32(0, true) === 0x04034b50, 'ZIP 本地文件头无效');
    let pos =
      entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    const stop = pos + entry.compressed,
      budget = this.reader.budgets.inflateWindowBytes,
      window = Math.min(32 * KiB, budget);
    limit(window >= 1, '解压窗口不足');
    const inflater =
      entry.method === 8 ? this.codecs.createRawInflate(budget) : undefined;
    let produced = 0,
      crc = -1;
    const account = (chunk: Uint8Array) => {
      check(signal);
      produced += chunk.length;
      requireData(produced <= entry.size, 'ZIP 声明尺寸错误');
      crc = updateCrc(crc, chunk);
      return chunk;
    };
    try {
      while (pos < stop) {
        check(signal);
        const part = await this.reader.read(
          pos,
          Math.min(window, stop - pos),
          signal
        );
        pos += part.length;
        if (!inflater) {
          yield account(part);
          continue;
        }
        inflater.write(part);
        for (
          let out = inflater.pull(window);
          out.length;
          out = inflater.pull(window)
        )
          yield account(out);
      }
      if (inflater) {
        inflater.finish();
        while (!inflater.ended) {
          const out = inflater.pull(window);
          if (out.length) yield account(out);
          else requireData(inflater.ended, 'ZIP 数据流不完整');
        }
      }
      requireData(
        produced === entry.size && ~crc >>> 0 === entry.crc,
        'ZIP 条目校验失败'
      );
    } finally {
      inflater?.dispose();
    }
  }
  async bytes(name: string, max: number, signal?: AbortSignal) {
    const item = this.entries.get(name);
    requireData(item, '找不到书内资源 ' + name);
    limit(
      item.size <= max && item.compressed <= max,
      '条目超过读取预算 ' + name
    );
    let out: Uint8Array<ArrayBuffer> | undefined;
    let offset = 0;
    for await (const part of this.stream(name, signal)) {
      // Allocate only after stream() has checked the header and size limits.
      out ??= new Uint8Array(item.size);
      out.set(part, offset);
      offset += part.length;
    }
    return out ?? new Uint8Array();
  }
}
