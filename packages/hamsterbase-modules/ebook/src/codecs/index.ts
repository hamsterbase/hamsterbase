import { Inflate } from 'fflate';
import type { Codecs, HuffCdicTables, RawInflate } from '../types.js';
import {
  dataView,
  defaults,
  limit,
  requireData,
  utf8,
} from '../core/common.js';

function createRawInflate(
  windowBytes = defaults.inflateWindowBytes
): RawInflate {
  // Bound worst-case deflate expansion by the inflate budget, not the
  // much smaller slice returned to the consumer on each pull.
  const feed = Math.max(1, Math.min(4096, Math.floor(windowBytes / 1032)));
  let input = new Uint8Array(0) as Uint8Array,
    pos = 0,
    output = new Uint8Array(0) as Uint8Array;
  let final = false,
    done = false;
  const stream = new Inflate((chunk, ended) => {
    output = chunk;
    done = ended;
  });
  return {
    write(bytes) {
      requireData(pos === input.length && !final, '解压输入未消费');
      input = bytes;
      pos = 0;
    },
    pull(max) {
      limit(max > 0, '解压窗口不足');
      while (!output.length && !done && (pos < input.length || final)) {
        const end = Math.min(input.length, pos + feed);
        stream.push(input.subarray(pos, end), final && end === input.length);
        pos = end;
      }
      const result = output.subarray(0, max);
      output = output.subarray(result.length);
      return result;
    },
    finish() {
      final = true;
    },
    get ended() {
      return done && !output.length;
    },
    dispose() {
      input = output = new Uint8Array(0);
    },
  };
}
function decompressPalmDoc(data: Uint8Array, max: number) {
  const out = new Uint8Array(max);
  const len = data.length;
  let n = 0;
  for (let i = 0; i < len; ) {
    const b = data[i++];
    if (b >= 1 && b <= 8) {
      requireData(i + b <= len, 'PalmDOC 字面量不完整');
      limit(n + b <= max, 'PalmDOC 记录超过预算');
      for (let end = i + b; i < end; ) out[n++] = data[i++];
    } else if (b < 128) {
      limit(n < max, 'PalmDOC 记录超过预算');
      out[n++] = b;
    } else if (b >= 192) {
      limit(n + 2 <= max, 'PalmDOC 记录超过预算');
      out[n++] = 32;
      out[n++] = b ^ 128;
    } else {
      requireData(i < len, 'PalmDOC 引用不完整');
      const pair = (b << 8) | data[i++],
        distance = (pair >> 3) & 2047,
        copy = (pair & 7) + 3;
      requireData(distance > 0 && distance <= n, 'PalmDOC 引用无效');
      limit(n + copy <= max, 'PalmDOC 记录超过预算');
      for (let j = 0; j < copy; j++) {
        out[n] = out[n - distance];
        n++;
      }
    }
  }
  return n === max ? out : out.slice(0, n);
}
function createHuffCdicDecoder({ huff, cdic }: HuffCdicTables) {
  const h = dataView(huff),
    fast = h.getUint32(8),
    slow = h.getUint32(12);
  requireData(
    utf8.decode(huff.subarray(0, 4)) === 'HUFF' &&
      fast + 1024 <= huff.length &&
      slow + 256 <= huff.length,
    'HUFF 码表无效'
  );
  const fastTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) fastTable[i] = h.getUint32(fast + i * 4);
  const slowMin = new Uint32Array(32);
  const slowBase = new Uint32Array(32);
  for (let i = 0; i < 32; i++) {
    slowMin[i] = h.getUint32(slow + i * 8);
    slowBase[i] = h.getUint32(slow + i * 8 + 4);
  }
  const dict: { literal: boolean; data: Uint8Array }[] = [];
  for (const record of cdic) {
    const v = dataView(record),
      base = v.getUint32(4),
      bits = v.getUint32(12);
    requireData(
      utf8.decode(record.subarray(0, 4)) === 'CDIC' && bits <= 20,
      'CDIC 码表无效'
    );
    const count = Math.min(2 ** bits, v.getUint32(8) - dict.length);
    limit(dict.length + count <= 1048576, 'CDIC 词典过大');
    for (let i = 0; i < count; i++) {
      const off = base + v.getUint16(base + i * 2),
        field = v.getUint16(off);
      requireData(off + 2 + (field & 32767) <= record.length, 'CDIC 项不完整');
      dict.push({
        literal: !!(field & 32768),
        data: record.subarray(off + 2, off + 2 + (field & 32767)),
      });
    }
  }
  return {
    decode(input: Uint8Array, max: number) {
      const out = new Uint8Array(max);
      let written = 0,
        steps = 0;
      const maxSteps = max * 16 + 128;
      function expand(data: Uint8Array, depth: number) {
        limit(depth < 48, 'HUFF 递归过深');
        const totalBits = data.length * 8;
        const dlen = data.length;
        for (let bit = 0; bit < totalBits; ) {
          limit(++steps < maxSteps, 'HUFF 展开次数超限');
          const byteIdx = bit >>> 3;
          const shift = bit & 7;
          const b0 = data[byteIdx] || 0;
          const b1 = byteIdx + 1 < dlen ? data[byteIdx + 1] : 0;
          const b2 = byteIdx + 2 < dlen ? data[byteIdx + 2] : 0;
          const b3 = byteIdx + 3 < dlen ? data[byteIdx + 3] : 0;
          const b4 = byteIdx + 4 < dlen ? data[byteIdx + 4] : 0;
          const word =
            ((((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) << shift) |
              (shift ? b4 >>> (8 - shift) : 0)) >>>
            0;
          const first = fastTable[word >>> 24];
          let len = first & 31,
            last = first >>> 8;
          requireData(len > 0, 'HUFF 码长无效');
          if (!(first & 128)) {
            while (len <= 32 && word >>> (32 - len) < slowMin[len - 1]) len++;
            requireData(len <= 32, 'HUFF 无匹配码字');
            last = slowBase[len - 1];
          }
          bit += len;
          if (bit > totalBits) break;
          const item = dict[last - (word >>> (32 - len))];
          requireData(item, 'HUFF 词典引用无效');
          if (item.literal) {
            const ilen = item.data.length;
            limit(written + ilen <= max, 'HUFF 记录过大');
            out.set(item.data, written);
            written += ilen;
          } else expand(item.data, depth + 1);
        }
      }
      expand(input, 0);
      return written === max ? out : out.slice(0, written);
    },
  };
}
export const defaultCodecs: Codecs = {
  createRawInflate,
  decompressPalmDoc,
  createHuffCdicDecoder,
};
