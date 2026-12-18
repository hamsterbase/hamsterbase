import type { KeyValueStore, OpenOptions, ShardText } from '../types.js';
import {
  bytes,
  concat,
  countTokens,
  dataView,
  ENGINE_VERSION,
  KiB,
  MiB,
  utf8,
} from './common.js';
// Earlier cached markup may have flattened linked images and lost their targets.
export const cachePrefix = (key: string) =>
  'ebook/v4/' + encodeURIComponent(key) + '/';
const CHUNK_SIZE = 512 * KiB;
const MAX_BATCH_BYTES = MiB;
// Magic headers for single-key binary envelopes and integrity-checked manifests.
// Valid JSON never starts with 'H' (0x48), so legacy JSON entries remain distinct.
const M0 = 0x48,
  M1 = 0x42,
  M2 = 0x43,
  M_JSON = 0x31, // 'HBC1': [4B magic][4B h1][4B h2][utf8 json]
  M_RAW = 0x32, // 'HBC2': [4B magic][4B h1][4B h2][4B metaLen][metaJson][rawBytes]
  M_TEXT = 0x34, // 'HBC4': [4B magic][4B h1][4B h2][4B count][count*14B][utf8 joined]
  M_CHUNKS = 0x35, // 'HBC5': [4B magic][4B h1][4B h2][utf8 chunked json manifest]
  M_RAW_CHUNKS = 0x36; // 'HBC6': [4B magic][4B h1][4B h2][utf8 chunked raw manifest]

// Preserve leading U+FEFF characters in HBC4 text round-trips.
const utf8Raw = new TextDecoder('utf-8', { ignoreBOM: true });

const shardTokenCounts = new WeakMap<object, Uint32Array>();
export function getCachedTokenCounts(part: ShardText): Uint32Array | undefined {
  return shardTokenCounts.get(part);
}

/** Byte-wise FNV-1a 32-bit hash (preserved verbatim for cachePath and legacy chunks). */
function fnv32(data: Uint8Array, start = 0, end = data.length) {
  let n = 2166136261;
  for (let i = start; i < end; i++) n = Math.imul(n ^ data[i], 16777619);
  return n >>> 0;
}
/** Domain-separated FNV-1a binding both envelope tag/index and logical storage key. */
function fnv32Bound(
  keyBytes: Uint8Array,
  domain: number,
  data: Uint8Array,
  start = 0,
  end = data.length
) {
  let n = 2166136261;
  n = Math.imul(n ^ (domain & 0xff), 16777619);
  n = Math.imul(n ^ ((domain >>> 8) & 0xff), 16777619);
  n = Math.imul(n ^ ((domain >>> 16) & 0xff), 16777619);
  n = Math.imul(n ^ ((domain >>> 24) & 0xff), 16777619);
  for (let i = 0; i < keyBytes.length; i++)
    n = Math.imul(n ^ keyBytes[i], 16777619);
  n = Math.imul(n ^ 0xff, 16777619);
  for (let i = start; i < end; i++) n = Math.imul(n ^ data[i], 16777619);
  return n >>> 0;
}
/** Independent second 32-bit mixing hash paired with fnv32Bound for 64-bit integrity. */
function mix32Bound(
  keyBytes: Uint8Array,
  domain: number,
  data: Uint8Array,
  start = 0,
  end = data.length
) {
  let n = (0x84222325 ^ Math.imul(domain | 0, 2654435761)) >>> 0;
  for (let i = 0; i < keyBytes.length; i++) {
    n = Math.imul(n ^ keyBytes[i], 2246822519);
    n ^= n >>> 15;
  }
  n = Math.imul(n ^ 0xff, 2246822519);
  n ^= n >>> 15;
  for (let i = start; i < end; i++) {
    n = Math.imul(n ^ data[i], 2246822519);
    n ^= n >>> 15;
  }
  n = Math.imul(n ^ (end - start) ^ (domain << 24), 3266489917);
  n ^= n >>> 16;
  return n >>> 0;
}
function hash(data: Uint8Array) {
  return fnv32(data).toString(36);
}
function chunkDigest(keyBytes: Uint8Array, idx: number, data: Uint8Array) {
  return (
    idx +
    '-' +
    fnv32Bound(keyBytes, idx, data).toString(36) +
    '-' +
    mix32Bound(keyBytes, idx, data).toString(36)
  );
}
function encodeEnvelope(
  keyBytes: Uint8Array,
  tag: number,
  data: Uint8Array
): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  out[0] = M0;
  out[1] = M1;
  out[2] = M2;
  out[3] = tag;
  const dv = dataView(out);
  dv.setUint32(4, fnv32Bound(keyBytes, tag, data), true);
  dv.setUint32(8, mix32Bound(keyBytes, tag, data), true);
  out.set(data, 12);
  return out;
}
function verifyEnvelope(
  keyBytes: Uint8Array,
  tag: number,
  raw: Uint8Array,
  payloadStart: number
): boolean {
  const dv = dataView(raw);
  return (
    fnv32Bound(keyBytes, tag, raw, payloadStart, raw.length) ===
      dv.getUint32(4, true) &&
    mix32Bound(keyBytes, tag, raw, payloadStart, raw.length) ===
      dv.getUint32(8, true)
  );
}
function isShardText(value: unknown): value is ShardText {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.blocks)) return false;
  for (const k in v) {
    if (Object.prototype.hasOwnProperty.call(v, k) && k !== 'blocks')
      return false;
  }
  return true;
}
const surrogateRe = /[\ud800-\udfff]/;
function hasLoneSurrogate(s: string): boolean {
  if (!surrogateRe.test(s)) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      if (
        i + 1 >= s.length ||
        s.charCodeAt(i + 1) < 0xdc00 ||
        s.charCodeAt(i + 1) > 0xdfff
      )
        return true;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}
function encodeShardText(
  keyBytes: Uint8Array,
  value: ShardText
): Uint8Array | undefined {
  const blocks = value.blocks;
  const count = blocks.length;
  let joined = '';
  for (let i = 0; i < count; i++) {
    const b = blocks[i];
    if (
      !b ||
      typeof b !== 'object' ||
      typeof b.offset !== 'number' ||
      !Number.isInteger(b.offset) ||
      b.offset < 0 ||
      b.offset > 0xffffffff ||
      typeof b.text !== 'string' ||
      (b.headingLevel !== undefined &&
        (!Number.isInteger(b.headingLevel) ||
          b.headingLevel < 1 ||
          b.headingLevel > 65535))
    )
      return;
    for (const k in b) {
      if (
        Object.prototype.hasOwnProperty.call(b, k) &&
        k !== 'offset' &&
        k !== 'text' &&
        k !== 'headingLevel'
      )
        return;
    }
    joined += b.text;
  }
  if (hasLoneSurrogate(joined)) return;
  const textBytes = bytes.encode(joined);
  const headerSize = 16 + count * 14;
  if (headerSize + textBytes.length > CHUNK_SIZE) return;
  const out = new Uint8Array(headerSize + textBytes.length);
  out[0] = M0;
  out[1] = M1;
  out[2] = M2;
  out[3] = M_TEXT;
  const dv = dataView(out);
  dv.setUint32(12, count, true);
  let p = 16;
  const existingCounts = shardTokenCounts.get(value);
  for (let i = 0; i < count; i++) {
    const b = blocks[i];
    const tok =
      existingCounts && existingCounts.length === count
        ? existingCounts[i]
        : countTokens(b.text);
    dv.setUint32(p, b.offset, true);
    dv.setUint16(p + 4, b.headingLevel ?? 0, true);
    dv.setUint32(p + 6, b.text.length, true);
    dv.setUint32(p + 10, tok, true);
    p += 14;
  }
  out.set(textBytes, headerSize);
  dv.setUint32(4, fnv32Bound(keyBytes, M_TEXT, out, 12, out.length), true);
  dv.setUint32(8, mix32Bound(keyBytes, M_TEXT, out, 12, out.length), true);
  return out;
}
function decodeShardText(keyBytes: Uint8Array, raw: Uint8Array) {
  if (raw.length < 16 || !verifyEnvelope(keyBytes, M_TEXT, raw, 12)) return;
  const dv = dataView(raw);
  const count = dv.getUint32(12, true);
  const headerSize = 16 + count * 14;
  if (headerSize > raw.length) return;
  const joined = utf8Raw.decode(raw.subarray(headerSize));
  // oxlint-disable-next-line no-new-array
  const blocks = new Array(count);
  const tokens = new Uint32Array(count);
  let p = 16,
    pos = 0;
  for (let i = 0; i < count; i++) {
    const offset = dv.getUint32(p, true);
    const heading = dv.getUint16(p + 4, true);
    const len = dv.getUint32(p + 6, true);
    tokens[i] = dv.getUint32(p + 10, true);
    p += 14;
    if (pos + len > joined.length) return;
    blocks[i] = heading
      ? { offset, text: joined.slice(pos, pos + len), headingLevel: heading }
      : { offset, text: joined.slice(pos, pos + len) };
    pos += len;
  }
  if (pos !== joined.length) return;
  const result = { blocks };
  shardTokenCounts.set(result, tokens);
  return result;
}
function makeIndexedChunks(
  key: string,
  keyBytes: Uint8Array,
  data: Uint8Array
): { chunks: string[]; entries: { key: string; value: Uint8Array }[] } {
  const chunks: string[] = [];
  const entries: { key: string; value: Uint8Array }[] = [];
  for (let i = 0, idx = 0; i < data.length; i += CHUNK_SIZE, idx++) {
    const part = data.slice(i, i + CHUNK_SIZE);
    const id = chunkDigest(keyBytes, idx, part);
    chunks.push(id);
    entries.push({ key: key + '/' + id, value: part });
  }
  return { chunks, entries };
}
export function cachePath(options: OpenOptions, size: number) {
  const t = options.txt;
  const key = JSON.stringify([
    size,
    options.fileName || '',
    t?.encoding,
    t?.chapterPatterns,
    t?.volumePatterns,
    t?.unwrapHardLines,
  ]);
  return options.cacheKey
    ? cachePrefix(options.cacheKey) +
        ENGINE_VERSION +
        '/' +
        hash(bytes.encode(key)) +
        '/'
    : '';
}
export class BookCache {
  private staged = new Map<string, { value: unknown; bytes: number }>();
  private queuedBytes = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private writes = Promise.resolve();
  constructor(
    private store: KeyValueStore | undefined,
    private prefix: string
  ) {}
  get enabled() {
    return !!this.store && !!this.prefix;
  }
  private async putBatch(entries: { key: string; value: Uint8Array }[]) {
    if (!entries.length || !this.enabled) return;
    if (!this.store!.setMany) {
      for (const e of entries) await this.store!.set(e.key, e.value);
      return;
    }
    let slice: { key: string; value: Uint8Array }[] = [];
    let sliceBytes = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const len = e.value.byteLength;
      if (slice.length && sliceBytes + len > MAX_BATCH_BYTES) {
        await this.store!.setMany(slice);
        slice = [];
        sliceBytes = 0;
      }
      slice.push(e);
      sliceBytes += len;
    }
    if (slice.length) await this.store!.setMany(slice);
  }
  private async readIndexedChunks(
    key: string,
    keyBytes: Uint8Array,
    chunks: unknown,
    length: unknown
  ): Promise<Uint8Array | undefined> {
    if (
      !Array.isArray(chunks) ||
      !Number.isSafeInteger(length) ||
      (length as number) < 0 ||
      (length as number) > 128 * 1024 * 1024 ||
      chunks.length !== Math.ceil((length as number) / CHUNK_SIZE)
    )
      return;
    const total = length as number;
    const parts: Uint8Array[] = [];
    for (let idx = 0; idx < chunks.length; idx++) {
      const id = chunks[idx];
      if (typeof id !== 'string') return;
      const expectedLen =
        idx + 1 < chunks.length ? CHUNK_SIZE : total - idx * CHUNK_SIZE;
      const part = await this.store!.get(key + '/' + id);
      if (
        !part ||
        part.length !== expectedLen ||
        chunkDigest(keyBytes, idx, part) !== id
      )
        return;
      parts.push(part);
    }
    return total ? concat(parts, total) : new Uint8Array(0);
  }
  async get<T>(name: string): Promise<T | undefined> {
    if (!this.enabled) return;
    const staged = this.staged.get(name);
    if (staged) return staged.value as T;
    try {
      const key = this.prefix + name,
        raw = await this.store!.get(key);
      if (!raw || raw.length < 2) return;
      if (
        raw.length >= 12 &&
        raw[0] === M0 &&
        raw[1] === M1 &&
        raw[2] === M2
      ) {
        const keyBytes = bytes.encode(key);
        const tag = raw[3];
        if (tag === M_TEXT)
          return decodeShardText(keyBytes, raw) as T | undefined;
        if (tag === M_JSON) {
          if (!verifyEnvelope(keyBytes, M_JSON, raw, 12)) return;
          return JSON.parse(utf8.decode(raw.subarray(12)));
        }
        if (tag === M_CHUNKS) {
          if (!verifyEnvelope(keyBytes, M_CHUNKS, raw, 12)) return;
          const { chunks, length } = JSON.parse(utf8.decode(raw.subarray(12)));
          const joined = await this.readIndexedChunks(
            key,
            keyBytes,
            chunks,
            length
          );
          if (!joined) return;
          return JSON.parse(utf8.decode(joined));
        }
        return;
      }
      // Legacy HEAD chunked JSON format fallback.
      const { chunks, length } = JSON.parse(utf8.decode(raw));
      if (
        !Array.isArray(chunks) ||
        !Number.isSafeInteger(length) ||
        length < 0 ||
        length > 128 * 1024 * 1024 ||
        chunks.length !== Math.ceil(length / CHUNK_SIZE)
      )
        return;
      const parts = [];
      let total = 0;
      for (const id of chunks) {
        if (typeof id !== 'string') return;
        const part = await this.store!.get(key + '/' + id);
        if (!part || hash(part) !== id) return;
        total += part.length;
        parts.push(part);
      }
      if (total !== length) return;
      return JSON.parse(utf8.decode(concat(parts, length)));
    } catch {
      return;
    }
  }
  /** Read metadata paired with an optional raw binary payload without base64/JSON encoding. */
  async getRaw<T>(
    name: string
  ): Promise<{ meta: T; binary?: Uint8Array } | undefined> {
    if (!this.enabled) return;
    try {
      const key = this.prefix + name,
        raw = await this.store!.get(key);
      if (!raw || raw.length < 12) return;
      if (raw[0] !== M0 || raw[1] !== M1 || raw[2] !== M2) return;
      const keyBytes = bytes.encode(key);
      if (raw[3] === M_RAW) {
        if (raw.length < 16 || !verifyEnvelope(keyBytes, M_RAW, raw, 12))
          return;
        const metaLen = dataView(raw).getUint32(12, true);
        if (16 + metaLen > raw.length) return;
        const meta = JSON.parse(utf8.decode(raw.subarray(16, 16 + metaLen)));
        const binary =
          16 + metaLen < raw.length
            ? raw.subarray(16 + metaLen)
            : undefined;
        return { meta, binary };
      }
      if (raw[3] === M_RAW_CHUNKS) {
        if (!verifyEnvelope(keyBytes, M_RAW_CHUNKS, raw, 12)) return;
        const parsed = JSON.parse(utf8.decode(raw.subarray(12)));
        if (!parsed || typeof parsed !== 'object') return;
        const joined = await this.readIndexedChunks(
          key,
          keyBytes,
          parsed.chunks,
          parsed.length
        );
        if (!joined) return;
        return {
          meta: parsed.meta as T,
          binary: joined.length ? joined : undefined,
        };
      }
    } catch {
      return;
    }
  }
  async setRaw(name: string, meta: unknown, binary?: Uint8Array) {
    await this.flush();
    if (!this.enabled) return;
    try {
      const key = this.prefix + name;
      const keyBytes = bytes.encode(key);
      const metaBytes = bytes.encode(JSON.stringify(meta));
      const binLen = binary?.length ?? 0;
      if (16 + metaBytes.length + binLen <= CHUNK_SIZE) {
        const out = new Uint8Array(16 + metaBytes.length + binLen);
        out[0] = M0;
        out[1] = M1;
        out[2] = M2;
        out[3] = M_RAW;
        const dv = dataView(out);
        dv.setUint32(12, metaBytes.length, true);
        out.set(metaBytes, 16);
        if (binary && binLen) out.set(binary, 16 + metaBytes.length);
        dv.setUint32(4, fnv32Bound(keyBytes, M_RAW, out, 12, out.length), true);
        dv.setUint32(8, mix32Bound(keyBytes, M_RAW, out, 12, out.length), true);
        await this.store!.set(key, out);
        return;
      }
      const { chunks, entries } = binary
        ? makeIndexedChunks(key, keyBytes, binary)
        : {
            chunks: [] as string[],
            entries: [] as { key: string; value: Uint8Array }[],
          };
      const manifest = encodeEnvelope(
        keyBytes,
        M_RAW_CHUNKS,
        bytes.encode(JSON.stringify({ meta, length: binLen, chunks }))
      );
      if (manifest.length > CHUNK_SIZE) return;
      await this.putBatch(entries);
      await this.store!.set(key, manifest);
    } catch {
      this.store = undefined;
    }
  }
  async stage(name: string, value: unknown, size: number) {
    if (!this.enabled) return;
    const old = this.staged.get(name);
    this.queuedBytes += size - (old?.bytes || 0);
    this.staged.set(name, { value, bytes: size });
    if (this.staged.size >= 32 || this.queuedBytes >= 4 * 1024 * 1024)
      await this.flush();
    else if (!this.timer)
      this.timer = setTimeout(() => {
        void this.flush();
      }, 500);
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const batch = this.staged;
    this.staged = new Map();
    this.queuedBytes = 0;
    if (batch.size)
      this.writes = this.writes
        .then(async () => {
          if (!this.enabled) return;
          if (!this.store!.setMany) {
            for (const [name, entry] of batch)
              await this.write(name, entry.value);
            return;
          }
          // Bound actual encoded bytes in memory and per RPC batch.
          let topEntries: { key: string; value: Uint8Array }[] = [];
          let topBytes = 0;
          const flushTop = async () => {
            if (!topEntries.length) return;
            await this.store!.setMany!(topEntries);
            topEntries = [];
            topBytes = 0;
          };
          for (const [name, entry] of batch) {
            const key = this.prefix + name;
            const keyBytes = bytes.encode(key);
            let encoded: Uint8Array | undefined;
            if (name.startsWith('text/') && isShardText(entry.value)) {
              encoded = encodeShardText(keyBytes, entry.value);
            }
            if (!encoded) {
              const data = bytes.encode(JSON.stringify(entry.value));
              if (12 + data.length <= CHUNK_SIZE) {
                encoded = encodeEnvelope(keyBytes, M_JSON, data);
              } else {
                const { chunks, entries } = makeIndexedChunks(
                  key,
                  keyBytes,
                  data
                );
                const manifest = encodeEnvelope(
                  keyBytes,
                  M_CHUNKS,
                  bytes.encode(JSON.stringify({ length: data.length, chunks }))
                );
                if (manifest.length > CHUNK_SIZE) continue;
                await this.putBatch(entries);
                encoded = manifest;
              }
            }
            if (
              topEntries.length &&
              topBytes + encoded.byteLength > MAX_BATCH_BYTES
            )
              await flushTop();
            topEntries.push({ key, value: encoded });
            topBytes += encoded.byteLength;
          }
          await flushTop();
        })
        .catch(() => {
          this.store = undefined;
        });
    return this.writes;
  }
  async set(name: string, value: unknown) {
    await this.flush();
    try {
      await this.write(name, value);
    } catch {
      this.store = undefined;
    }
  }
  private async write(name: string, value: unknown) {
    if (!this.enabled) return;
    const key = this.prefix + name;
    const keyBytes = bytes.encode(key);
    if (name.startsWith('text/') && isShardText(value)) {
      const packed = encodeShardText(keyBytes, value);
      if (packed) {
        await this.store!.set(key, packed);
        return;
      }
    }
    const data = bytes.encode(JSON.stringify(value));
    if (12 + data.length <= CHUNK_SIZE) {
      await this.store!.set(key, encodeEnvelope(keyBytes, M_JSON, data));
      return;
    }
    const { chunks, entries } = makeIndexedChunks(key, keyBytes, data);
    const manifest = encodeEnvelope(
      keyBytes,
      M_CHUNKS,
      bytes.encode(JSON.stringify({ length: data.length, chunks }))
    );
    if (manifest.length > CHUNK_SIZE) return;
    await this.putBatch(entries);
    await this.store!.set(key, manifest);
  }
}
