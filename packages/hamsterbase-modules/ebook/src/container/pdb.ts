import {
  dataView,
  KiB,
  limit,
  RangeReader,
  requireData,
  utf8,
} from '../core/common.js';
export class Pdb {
  private offsets: number[] = [];
  constructor(readonly reader: RangeReader) {}
  async init(s?: AbortSignal) {
    const header = await this.reader.read(0, 78, s);
    requireData(
      utf8.decode(header.subarray(60, 68)) === 'BOOKMOBI',
      'PDB 类型错误'
    );
    const count = dataView(header).getUint16(76),
      v = dataView(await this.reader.read(78, count * 8, s));
    requireData(count > 1, 'MOBI 缺少记录');
    for (let i = 0; i < count; i++) {
      const p = v.getUint32(i * 8);
      requireData(
        p >= 78 + count * 8 &&
          p <= this.reader.size &&
          (!i || p >= this.offsets[i - 1]),
        'PDB 记录范围不正确'
      );
      this.offsets.push(p);
    }
    this.offsets.push(this.reader.size);
    return this;
  }
  record(id: number, max: number, s?: AbortSignal, readThrough?: number) {
    requireData(
      Number.isInteger(id) && id >= 0 && id + 1 < this.offsets.length,
      'PDB 记录号无效'
    );
    const start = this.offsets[id],
      len = this.offsets[id + 1] - start;
    limit(len <= max, 'PDB 记录超出预算');
    if (readThrough === undefined) return this.reader.read(start, len, s);
    const end = this.offsets[readThrough + 1] ?? start;
    return this.reader.read(start, len, s, Math.min(64 * KiB, end - start));
  }
}
// KF8 INDX records store the number of values per tag in control-byte masks.
export async function mobiIndex(
  load: (n: number) => Promise<Uint8Array>,
  first: number
) {
  const head = await load(first),
    v = dataView(head),
    tag = v.getUint32(4),
    parts = v.getUint32(24);
  requireData(
    utf8.decode(head.subarray(0, 4)) === 'INDX' &&
      utf8.decode(head.subarray(tag, tag + 4)) === 'TAGX',
    'KF8 索引头错误'
  );
  const end = tag + v.getUint32(tag + 4),
    controls = v.getUint32(tag + 8);
  requireData(end <= head.length && controls <= 64, 'KF8 标签表错误');
  const out: { name: string; tags: Record<number, number[]> }[] = [];
  for (let i = 0; i < parts; i++) {
    const raw = await load(first + i + 1),
      d = dataView(raw),
      idxt = d.getUint32(20),
      n = d.getUint32(24);
    limit(n + out.length <= 100000, 'KF8 索引项过多');
    for (let j = 0; j < n; j++) {
      const p = d.getUint16(idxt + 4 + j * 2),
        name = utf8.decode(raw.subarray(p + 1, p + 1 + raw[p])),
        base = p + 1 + raw[p];
      let pos = base + controls,
        c = 0;
      function vint() {
        let val = 0;
        for (let k = 0; k < 5; k++) {
          requireData(pos < raw.length, 'KF8 整数不完整');
          const b = raw[pos++];
          val = val * 128 + (b & 127);
          if (b & 128) return val;
        }
        throw new Error('KF8 整数溢出');
      }
      const fields: { id: number; count: number; bytes: number }[] = [];
      for (let t = tag + 12; t + 4 <= end; t += 4) {
        const [id, multiple, mask, next] = head.subarray(t, t + 4);
        if (next) {
          c++;
          continue;
        }
        if (!mask) continue;
        const val = raw[base + c] & mask,
          low = mask & -mask;
        const variable = val === mask && mask !== low;
        fields.push({
          id,
          count: variable ? 0 : (val / low) * multiple,
          bytes: variable ? vint() : 0,
        });
      }
      const tags: Record<number, number[]> = Object.create(null);
      for (const f of fields) {
        const vals: number[] = [],
          stop = pos + f.bytes;
        for (let k = 0; k < f.count || pos < stop; k++) vals.push(vint());
        tags[f.id] = vals;
      }
      out.push({ name, tags });
    }
  }
  const labels = new Map<number, string>(),
    encoding = v.getUint32(28) === 1252 ? 'windows-1252' : 'utf-8',
    decoder = new TextDecoder(encoding);
  const count = v.getUint32(52);
  limit(count <= 256, 'CNCX 字符串表过大');
  for (let i = 0; i < count; i++) {
    const raw = await load(first + parts + 1 + i);
    for (let pos = 0; pos < raw.length; ) {
      const key = i * 65536 + pos;
      let size = 0,
        ended = false;
      for (let k = 0; k < 5 && pos < raw.length; k++) {
        const b = raw[pos++];
        size = size * 128 + (b & 127);
        if (b & 128) {
          ended = true;
          break;
        }
      }
      if (!ended && !size && pos === raw.length) break;
      requireData(ended && pos + size <= raw.length, 'CNCX 字符串不完整');
      labels.set(key, decoder.decode(raw.subarray(pos, pos + size)));
      pos += size;
    }
  }
  return { rows: out, labels };
}
