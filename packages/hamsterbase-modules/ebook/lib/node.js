import {createRequire as __createRequire} from 'node:module';const require=__createRequire(import.meta.url);

// src/node.ts
import { readFile } from "node:fs/promises";
import { Worker as Thread, parentPort, workerData } from "node:worker_threads";

// src/core/common.ts
var EbookError = class extends Error {
  constructor(code, message, cause) {
    super(message);
    this.code = code;
    this.cause = cause;
    this.name = "EbookError";
    this.retryable = code === "source-failed" || code === "aborted";
  }
};
function check(signal) {
  if (signal?.aborted) throw new EbookError("aborted", "操作已取消");
}
function requireData(valid, message) {
  if (!valid) throw new EbookError("corrupted", message);
}
function limit(valid, message) {
  if (!valid) throw new EbookError("budget-exceeded", message);
}
var KiB = 1024;
var MiB = KiB * KiB;
var ENGINE_VERSION = "3";
var defaults = {
  totalTargetBytes: 500 * MiB,
  sourceInFlightBytes: 16 * MiB,
  inflateWindowBytes: 4 * MiB,
  shardCacheBytes: 32 * MiB,
  resourceCacheBytes: 64 * MiB,
  resourceMaxBytes: 32 * MiB,
  resourceMaxPixels: 48 * 1e3 * 1e3,
  indexBuildBytes: 32 * MiB,
  pdfEngineBytes: 256 * MiB,
  pdfFullLoadMaxBytes: 16 * MiB,
  pdfRenderPixels: 16 * 1e3 * 1e3,
  viewMountedShards: 5,
  viewDecodedImageBytes: 128 * MiB
};
var flow = {
  layout: "reflowable",
  pageProgression: "ltr",
  writingMode: "horizontal-tb",
  spread: "auto"
};
var meta = (title) => ({
  title,
  authors: [],
  identifiers: [],
  subjects: []
});
var bytes = new TextEncoder();
var utf8 = new TextDecoder();
var dataView = (v) => new DataView(v.buffer, v.byteOffset, v.byteLength);
var offsetOf = (point) => point.kind === "page" ? point.page : point.offset;
var escapeRe = /[&<>"]/;
function escaped(s) {
  if (!escapeRe.test(s)) return s;
  let out = "", last = 0;
  for (let i2 = 0; i2 < s.length; i2++) {
    const c = s.charCodeAt(i2);
    let rep;
    if (c === 38) rep = "&amp;";
    else if (c === 60) rep = "&lt;";
    else if (c === 62) rep = "&gt;";
    else if (c === 34) rep = "&quot;";
    else continue;
    if (i2 > last) out += s.slice(last, i2);
    out += rep;
    last = i2 + 1;
  }
  return last < s.length ? out + s.slice(last) : out;
}
function isCjk(c) {
  return c >= 11904 && c <= 40959 || c >= 44032 && c <= 55215;
}
function isWs(c) {
  if (c < 128) return c === 32 || c >= 9 && c <= 13;
  return c === 160 || c === 5760 || c >= 8192 && c <= 8202 || c === 8232 || c === 8233 || c === 8239 || c === 8287 || c === 12288 || c === 65279;
}
function countTokens(text) {
  const len = text.length;
  let tokens = 0;
  for (let i2 = 0; i2 < len; ) {
    const c = text.charCodeAt(i2);
    if (isCjk(c)) {
      i2++;
      tokens++;
    } else if (isWs(c)) {
      i2++;
    } else {
      let cp = 0;
      while (i2 < len && cp < 32) {
        const ch = text.charCodeAt(i2);
        if (isCjk(ch) || isWs(ch)) break;
        if (ch >= 55296 && ch <= 56319 && i2 + 1 < len) {
          const lo = text.charCodeAt(i2 + 1);
          if (lo >= 56320 && lo <= 57343) i2 += 2;
          else i2 += 1;
        } else i2 += 1;
        cp++;
      }
      tokens++;
    }
  }
  return tokens;
}
function concat(parts, length = parts.reduce((n, p) => n + p.length, 0)) {
  const out = new Uint8Array(length);
  let i2 = 0;
  for (const p of parts) {
    out.set(p, i2);
    i2 += p.length;
  }
  return out;
}
var Lru = class {
  constructor(max2) {
    this.max = max2;
    this.entries = /* @__PURE__ */ new Map();
    this.bytes = 0;
  }
  get(key) {
    const item = this.entries.get(key);
    if (item) {
      this.entries.delete(key);
      this.entries.set(key, item);
    }
    return item?.value;
  }
  put(key, value, size) {
    const old = this.entries.get(key);
    if (old) {
      this.entries.delete(key);
      this.bytes -= old.size;
    }
    if (size > this.max) return;
    while (this.bytes + size > this.max) {
      const first = this.entries.keys().next().value;
      this.bytes -= this.entries.get(first).size;
      this.entries.delete(first);
    }
    this.entries.set(key, { value, size });
    this.bytes += size;
  }
};
function validRange(size, start, count) {
  requireData(
    Number.isSafeInteger(start) && Number.isSafeInteger(count) && start >= 0 && count >= 0 && start + count <= size,
    "读取范围超出文件边界"
  );
}
var blobs = /* @__PURE__ */ new WeakMap();
function blobSource(blob) {
  const source = {
    size: blob.size,
    async read(start, count, signal) {
      check(signal);
      validRange(blob.size, start, count);
      const data = await blob.slice(start, start + count).arrayBuffer();
      check(signal);
      return new Uint8Array(data);
    }
  };
  blobs.set(source, blob);
  return source;
}
var localBlob = (source) => blobs.get(source);
var RangeReader = class {
  constructor(source, budgets) {
    this.source = source;
    this.budgets = budgets;
    this.log = [];
    this.reads = 0;
    this.readBytes = 0;
    this.merged = 0;
    this.inFlight = 0;
    this.peakInFlight = 0;
    this.queue = [];
    this.active = [];
    this.scheduled = false;
    this.size = source.size;
    limit(
      Number.isSafeInteger(this.size) && this.size <= 4294967295 && this.size > 0,
      "文件为空或超过 4 GiB"
    );
  }
  async read(start, count, signal, windowBytes = Math.min(4096, Math.ceil(this.size / 4))) {
    check(signal);
    validRange(this.size, start, count);
    if (!count) return new Uint8Array();
    const cap = this.budgets.sourceInFlightBytes;
    limit(cap >= 1, "区间读取预算不足");
    if (count > cap) {
      const result = new Uint8Array(count);
      for (let i2 = 0; i2 < count; i2 += cap)
        result.set(
          await this.read(start + i2, Math.min(count - i2, cap), signal),
          i2
        );
      return result;
    }
    const last = this.last, end = start + count;
    if (last && start >= last.start && end <= last.start + last.bytes.length) {
      this.merged++;
      return last.bytes.subarray(start - last.start, end - last.start);
    }
    return new Promise((resolve, reject) => {
      const job = {
        start,
        end,
        windowBytes,
        signal,
        resolve,
        reject,
        cancel: () => {
          reject(new EbookError("aborted", "读取已取消"));
          const group = this.active.find((g) => g.jobs.includes(job));
          if (group && group.jobs.every((j) => j.signal?.aborted))
            group.controller.abort();
        }
      };
      signal?.addEventListener("abort", job.cancel, { once: true });
      const reading = this.active.find(
        (g) => !g.controller.signal.aborted && start >= g.start && end <= g.end
      );
      if (reading) {
        reading.jobs.push(job);
        this.merged++;
        return;
      }
      this.queue.push(job);
      this.schedule();
    });
  }
  schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.drain();
    });
  }
  drain() {
    this.queue = this.queue.filter((j) => !j.signal?.aborted).sort((a, b) => a.start - b.start);
    const cap = this.budgets.sourceInFlightBytes;
    while (this.queue.length && this.active.length < 8) {
      const first = this.queue[0], room = cap - this.inFlight;
      if (first.end - first.start > room) return;
      this.queue.shift();
      const start = first.start, jobs = [first];
      let end = first.end;
      while (this.queue.length) {
        const next = this.queue[0], union = Math.max(end, next.end);
        if (next.start - end > 128 * KiB || union - start > room) break;
        jobs.push(this.queue.shift());
        end = union;
        this.merged++;
      }
      end = Math.min(
        this.size,
        start + room,
        Math.max(end, start + Math.min(first.windowBytes, 128 * KiB))
      );
      const group = { start, end, jobs, controller: new AbortController() };
      this.active.push(group);
      void this.fetch(group);
    }
  }
  async fetch(group) {
    const { start, end, jobs, controller } = group, length = end - start;
    this.inFlight += length;
    this.peakInFlight = Math.max(this.peakInFlight, this.inFlight);
    this.readBytes += length;
    this.reads++;
    if (this.log.length === 256) this.log.shift();
    this.log.push({ offset: start, length });
    try {
      const data = await this.source.read(start, length, controller.signal);
      if (data.length !== length) throw Error("文件读取不完整");
      if (length <= 128 * KiB) this.last = { start, bytes: data };
      for (const j of jobs)
        if (!j.signal?.aborted)
          j.resolve(data.subarray(j.start - start, j.end - start));
    } catch (e) {
      const error = e instanceof EbookError ? e : new EbookError("source-failed", String(e), e);
      for (const j of jobs) j.reject(error);
    } finally {
      for (const j of jobs) j.signal?.removeEventListener("abort", j.cancel);
      this.inFlight -= length;
      this.active.splice(this.active.indexOf(group), 1);
      this.schedule();
    }
  }
};

// src/core/cache.ts
var cachePrefix = (key) => "ebook/v4/" + encodeURIComponent(key) + "/";
var CHUNK_SIZE = 512 * KiB;
var MAX_BATCH_BYTES = MiB;
var M0 = 72;
var M1 = 66;
var M2 = 67;
var M_JSON = 49;
var M_RAW = 50;
var M_TEXT = 52;
var M_CHUNKS = 53;
var M_RAW_CHUNKS = 54;
var utf8Raw = new TextDecoder("utf-8", { ignoreBOM: true });
var shardTokenCounts = /* @__PURE__ */ new WeakMap();
function getCachedTokenCounts(part) {
  return shardTokenCounts.get(part);
}
function fnv32(data, start = 0, end = data.length) {
  let n = 2166136261;
  for (let i2 = start; i2 < end; i2++) n = Math.imul(n ^ data[i2], 16777619);
  return n >>> 0;
}
function fnv32Bound(keyBytes, domain, data, start = 0, end = data.length) {
  let n = 2166136261;
  n = Math.imul(n ^ domain & 255, 16777619);
  n = Math.imul(n ^ domain >>> 8 & 255, 16777619);
  n = Math.imul(n ^ domain >>> 16 & 255, 16777619);
  n = Math.imul(n ^ domain >>> 24 & 255, 16777619);
  for (let i2 = 0; i2 < keyBytes.length; i2++)
    n = Math.imul(n ^ keyBytes[i2], 16777619);
  n = Math.imul(n ^ 255, 16777619);
  for (let i2 = start; i2 < end; i2++) n = Math.imul(n ^ data[i2], 16777619);
  return n >>> 0;
}
function mix32Bound(keyBytes, domain, data, start = 0, end = data.length) {
  let n = (2216829733 ^ Math.imul(domain | 0, 2654435761)) >>> 0;
  for (let i2 = 0; i2 < keyBytes.length; i2++) {
    n = Math.imul(n ^ keyBytes[i2], 2246822519);
    n ^= n >>> 15;
  }
  n = Math.imul(n ^ 255, 2246822519);
  n ^= n >>> 15;
  for (let i2 = start; i2 < end; i2++) {
    n = Math.imul(n ^ data[i2], 2246822519);
    n ^= n >>> 15;
  }
  n = Math.imul(n ^ end - start ^ domain << 24, 3266489917);
  n ^= n >>> 16;
  return n >>> 0;
}
function hash(data) {
  return fnv32(data).toString(36);
}
function chunkDigest(keyBytes, idx, data) {
  return idx + "-" + fnv32Bound(keyBytes, idx, data).toString(36) + "-" + mix32Bound(keyBytes, idx, data).toString(36);
}
function encodeEnvelope(keyBytes, tag, data) {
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
function verifyEnvelope(keyBytes, tag, raw, payloadStart) {
  const dv = dataView(raw);
  return fnv32Bound(keyBytes, tag, raw, payloadStart, raw.length) === dv.getUint32(4, true) && mix32Bound(keyBytes, tag, raw, payloadStart, raw.length) === dv.getUint32(8, true);
}
function isShardText(value) {
  if (!value || typeof value !== "object") return false;
  const v = value;
  if (!Array.isArray(v.blocks)) return false;
  for (const k in v) {
    if (Object.prototype.hasOwnProperty.call(v, k) && k !== "blocks")
      return false;
  }
  return true;
}
var surrogateRe = /[\ud800-\udfff]/;
function hasLoneSurrogate(s) {
  if (!surrogateRe.test(s)) return false;
  for (let i2 = 0; i2 < s.length; i2++) {
    const c = s.charCodeAt(i2);
    if (c >= 55296 && c <= 56319) {
      if (i2 + 1 >= s.length || s.charCodeAt(i2 + 1) < 56320 || s.charCodeAt(i2 + 1) > 57343)
        return true;
      i2++;
    } else if (c >= 56320 && c <= 57343) return true;
  }
  return false;
}
function encodeShardText(keyBytes, value) {
  const blocks3 = value.blocks;
  const count = blocks3.length;
  let joined = "";
  for (let i2 = 0; i2 < count; i2++) {
    const b = blocks3[i2];
    if (!b || typeof b !== "object" || typeof b.offset !== "number" || !Number.isInteger(b.offset) || b.offset < 0 || b.offset > 4294967295 || typeof b.text !== "string" || b.headingLevel !== void 0 && (!Number.isInteger(b.headingLevel) || b.headingLevel < 1 || b.headingLevel > 65535))
      return;
    for (const k in b) {
      if (Object.prototype.hasOwnProperty.call(b, k) && k !== "offset" && k !== "text" && k !== "headingLevel")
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
  for (let i2 = 0; i2 < count; i2++) {
    const b = blocks3[i2];
    const tok = existingCounts && existingCounts.length === count ? existingCounts[i2] : countTokens(b.text);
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
function decodeShardText(keyBytes, raw) {
  if (raw.length < 16 || !verifyEnvelope(keyBytes, M_TEXT, raw, 12)) return;
  const dv = dataView(raw);
  const count = dv.getUint32(12, true);
  const headerSize = 16 + count * 14;
  if (headerSize > raw.length) return;
  const joined = utf8Raw.decode(raw.subarray(headerSize));
  const blocks3 = new Array(count);
  const tokens = new Uint32Array(count);
  let p = 16, pos = 0;
  for (let i2 = 0; i2 < count; i2++) {
    const offset = dv.getUint32(p, true);
    const heading = dv.getUint16(p + 4, true);
    const len = dv.getUint32(p + 6, true);
    tokens[i2] = dv.getUint32(p + 10, true);
    p += 14;
    if (pos + len > joined.length) return;
    blocks3[i2] = heading ? { offset, text: joined.slice(pos, pos + len), headingLevel: heading } : { offset, text: joined.slice(pos, pos + len) };
    pos += len;
  }
  if (pos !== joined.length) return;
  const result = { blocks: blocks3 };
  shardTokenCounts.set(result, tokens);
  return result;
}
function makeIndexedChunks(key, keyBytes, data) {
  const chunks = [];
  const entries = [];
  for (let i2 = 0, idx = 0; i2 < data.length; i2 += CHUNK_SIZE, idx++) {
    const part = data.slice(i2, i2 + CHUNK_SIZE);
    const id = chunkDigest(keyBytes, idx, part);
    chunks.push(id);
    entries.push({ key: key + "/" + id, value: part });
  }
  return { chunks, entries };
}
function cachePath(options, size) {
  const t = options.txt;
  const key = JSON.stringify([
    size,
    options.fileName || "",
    t?.encoding,
    t?.chapterPatterns,
    t?.volumePatterns,
    t?.unwrapHardLines
  ]);
  return options.cacheKey ? cachePrefix(options.cacheKey) + ENGINE_VERSION + "/" + hash(bytes.encode(key)) + "/" : "";
}
var BookCache = class {
  constructor(store, prefix) {
    this.store = store;
    this.prefix = prefix;
    this.staged = /* @__PURE__ */ new Map();
    this.queuedBytes = 0;
    this.writes = Promise.resolve();
  }
  get enabled() {
    return !!this.store && !!this.prefix;
  }
  async putBatch(entries) {
    if (!entries.length || !this.enabled) return;
    if (!this.store.setMany) {
      for (const e of entries) await this.store.set(e.key, e.value);
      return;
    }
    let slice2 = [];
    let sliceBytes = 0;
    for (let i2 = 0; i2 < entries.length; i2++) {
      const e = entries[i2];
      const len = e.value.byteLength;
      if (slice2.length && sliceBytes + len > MAX_BATCH_BYTES) {
        await this.store.setMany(slice2);
        slice2 = [];
        sliceBytes = 0;
      }
      slice2.push(e);
      sliceBytes += len;
    }
    if (slice2.length) await this.store.setMany(slice2);
  }
  async readIndexedChunks(key, keyBytes, chunks, length) {
    if (!Array.isArray(chunks) || !Number.isSafeInteger(length) || length < 0 || length > 128 * 1024 * 1024 || chunks.length !== Math.ceil(length / CHUNK_SIZE))
      return;
    const total = length;
    const parts = [];
    for (let idx = 0; idx < chunks.length; idx++) {
      const id = chunks[idx];
      if (typeof id !== "string") return;
      const expectedLen = idx + 1 < chunks.length ? CHUNK_SIZE : total - idx * CHUNK_SIZE;
      const part = await this.store.get(key + "/" + id);
      if (!part || part.length !== expectedLen || chunkDigest(keyBytes, idx, part) !== id)
        return;
      parts.push(part);
    }
    return total ? concat(parts, total) : new Uint8Array(0);
  }
  async get(name) {
    if (!this.enabled) return;
    const staged = this.staged.get(name);
    if (staged) return staged.value;
    try {
      const key = this.prefix + name, raw = await this.store.get(key);
      if (!raw || raw.length < 2) return;
      if (raw.length >= 12 && raw[0] === M0 && raw[1] === M1 && raw[2] === M2) {
        const keyBytes = bytes.encode(key);
        const tag = raw[3];
        if (tag === M_TEXT)
          return decodeShardText(keyBytes, raw);
        if (tag === M_JSON) {
          if (!verifyEnvelope(keyBytes, M_JSON, raw, 12)) return;
          return JSON.parse(utf8.decode(raw.subarray(12)));
        }
        if (tag === M_CHUNKS) {
          if (!verifyEnvelope(keyBytes, M_CHUNKS, raw, 12)) return;
          const { chunks: chunks2, length: length2 } = JSON.parse(utf8.decode(raw.subarray(12)));
          const joined = await this.readIndexedChunks(
            key,
            keyBytes,
            chunks2,
            length2
          );
          if (!joined) return;
          return JSON.parse(utf8.decode(joined));
        }
        return;
      }
      const { chunks, length } = JSON.parse(utf8.decode(raw));
      if (!Array.isArray(chunks) || !Number.isSafeInteger(length) || length < 0 || length > 128 * 1024 * 1024 || chunks.length !== Math.ceil(length / CHUNK_SIZE))
        return;
      const parts = [];
      let total = 0;
      for (const id of chunks) {
        if (typeof id !== "string") return;
        const part = await this.store.get(key + "/" + id);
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
  async getRaw(name) {
    if (!this.enabled) return;
    try {
      const key = this.prefix + name, raw = await this.store.get(key);
      if (!raw || raw.length < 12) return;
      if (raw[0] !== M0 || raw[1] !== M1 || raw[2] !== M2) return;
      const keyBytes = bytes.encode(key);
      if (raw[3] === M_RAW) {
        if (raw.length < 16 || !verifyEnvelope(keyBytes, M_RAW, raw, 12))
          return;
        const metaLen = dataView(raw).getUint32(12, true);
        if (16 + metaLen > raw.length) return;
        const meta2 = JSON.parse(utf8.decode(raw.subarray(16, 16 + metaLen)));
        const binary = 16 + metaLen < raw.length ? raw.subarray(16 + metaLen) : void 0;
        return { meta: meta2, binary };
      }
      if (raw[3] === M_RAW_CHUNKS) {
        if (!verifyEnvelope(keyBytes, M_RAW_CHUNKS, raw, 12)) return;
        const parsed = JSON.parse(utf8.decode(raw.subarray(12)));
        if (!parsed || typeof parsed !== "object") return;
        const joined = await this.readIndexedChunks(
          key,
          keyBytes,
          parsed.chunks,
          parsed.length
        );
        if (!joined) return;
        return {
          meta: parsed.meta,
          binary: joined.length ? joined : void 0
        };
      }
    } catch {
      return;
    }
  }
  async setRaw(name, meta2, binary) {
    await this.flush();
    if (!this.enabled) return;
    try {
      const key = this.prefix + name;
      const keyBytes = bytes.encode(key);
      const metaBytes = bytes.encode(JSON.stringify(meta2));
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
        await this.store.set(key, out);
        return;
      }
      const { chunks, entries } = binary ? makeIndexedChunks(key, keyBytes, binary) : {
        chunks: [],
        entries: []
      };
      const manifest = encodeEnvelope(
        keyBytes,
        M_RAW_CHUNKS,
        bytes.encode(JSON.stringify({ meta: meta2, length: binLen, chunks }))
      );
      if (manifest.length > CHUNK_SIZE) return;
      await this.putBatch(entries);
      await this.store.set(key, manifest);
    } catch {
      this.store = void 0;
    }
  }
  async stage(name, value, size) {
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
    this.timer = void 0;
    const batch = this.staged;
    this.staged = /* @__PURE__ */ new Map();
    this.queuedBytes = 0;
    if (batch.size)
      this.writes = this.writes.then(async () => {
        if (!this.enabled) return;
        if (!this.store.setMany) {
          for (const [name, entry] of batch)
            await this.write(name, entry.value);
          return;
        }
        let topEntries = [];
        let topBytes = 0;
        const flushTop = async () => {
          if (!topEntries.length) return;
          await this.store.setMany(topEntries);
          topEntries = [];
          topBytes = 0;
        };
        for (const [name, entry] of batch) {
          const key = this.prefix + name;
          const keyBytes = bytes.encode(key);
          let encoded;
          if (name.startsWith("text/") && isShardText(entry.value)) {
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
          if (topEntries.length && topBytes + encoded.byteLength > MAX_BATCH_BYTES)
            await flushTop();
          topEntries.push({ key, value: encoded });
          topBytes += encoded.byteLength;
        }
        await flushTop();
      }).catch(() => {
        this.store = void 0;
      });
    return this.writes;
  }
  async set(name, value) {
    await this.flush();
    try {
      await this.write(name, value);
    } catch {
      this.store = void 0;
    }
  }
  async write(name, value) {
    if (!this.enabled) return;
    const key = this.prefix + name;
    const keyBytes = bytes.encode(key);
    if (name.startsWith("text/") && isShardText(value)) {
      const packed = encodeShardText(keyBytes, value);
      if (packed) {
        await this.store.set(key, packed);
        return;
      }
    }
    const data = bytes.encode(JSON.stringify(value));
    if (12 + data.length <= CHUNK_SIZE) {
      await this.store.set(key, encodeEnvelope(keyBytes, M_JSON, data));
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
    await this.store.set(key, manifest);
  }
};

// src/core/adapter.ts
var locator = (source) => ({ v: 1, source });

// src/core/content.ts
var continuations = /* @__PURE__ */ new WeakSet();
function shift(at, n) {
  return locator({ ...at.source, char: (at.source.char ?? 0) + n });
}
function slice(block, start, end) {
  return {
    ...block,
    text: block.text.slice(start, end),
    location: start ? shift(block.location, start) : block.location
  };
}
async function* blocks(book, unit, signal) {
  const source = book.adapter.units[unit].start;
  let char = 0;
  for await (const part of book.texts(unit, signal)) {
    const cachedTokens = getCachedTokenCounts(part);
    const validTokens = cachedTokens && cachedTokens.length === part.blocks.length ? cachedTokens : void 0;
    for (let i2 = 0; i2 < part.blocks.length; i2++) {
      const block = part.blocks[i2];
      check(signal);
      const { offset, text, headingLevel } = block;
      const at = source.kind === "page" ? { ...source, char } : { ...source, offset, char: 0 };
      const location = locator(at);
      if (block.continued || part.continued && i2 === 0)
        continuations.add(location);
      yield {
        block: {
          text,
          location,
          type: headingLevel ? "heading" : source.kind === "page" ? "text" : "paragraph",
          headingLevel
        },
        tokens: validTokens ? validTokens[i2] : void 0
      };
      char += text.length + 1;
    }
  }
}
function boundaries(text) {
  const ends = [];
  const len = text.length;
  for (let i2 = 0; i2 < len; ) {
    const c = text.charCodeAt(i2);
    if (isCjk(c)) {
      i2++;
      ends.push(i2);
    } else if (isWs(c)) {
      i2++;
    } else {
      let cp = 0;
      while (i2 < len && cp < 32) {
        const ch = text.charCodeAt(i2);
        if (isCjk(ch) || isWs(ch)) break;
        if (ch >= 55296 && ch <= 56319 && i2 + 1 < len) {
          const lo = text.charCodeAt(i2 + 1);
          if (lo >= 56320 && lo <= 57343) i2 += 2;
          else i2 += 1;
        } else i2 += 1;
        cp++;
      }
      ends.push(i2);
    }
  }
  return ends;
}
var STARTS_KEY = "content/starts/v2";
function validStarts(value, unitCount) {
  return Array.isArray(value) && value.length > 0 && value.every(
    (s) => !!s && typeof s === "object" && Number.isInteger(s.unit) && s.unit >= 0 && s.unit < unitCount && !!s.point && typeof s.point.kind === "string" && Number.isInteger(s.block) && s.block >= 0
  );
}
async function* pages(book, first, last, signal, onlyUnit) {
  const { units, rendition } = book.adapter;
  const fixed = rendition.layout === "fixed";
  const cacheStarts = !fixed && onlyUnit === void 0 && book.cache.enabled;
  const cachedStarts = cacheStarts ? await book.cache.get(STARTS_KEY) : void 0;
  const starts = validStarts(cachedStarts, units.length) ? cachedStarts : [];
  const resume = starts[first - 1];
  let page = fixed || resume ? first : 1;
  let items = [], count = 0, unitStart = 0, blockStart;
  const saveStarts = cacheStarts && !starts.length;
  const finish = (at) => {
    const location = items[0]?.location ?? locator(at);
    const value = { page: page++, blocks: items, location };
    if (saveStarts)
      starts.push({
        unit: unitStart,
        point: location.source,
        block: blockStart ?? 0
      });
    items = [];
    count = 0;
    blockStart = void 0;
    return value;
  };
  const begin = onlyUnit ?? (fixed ? first - 1 : resume?.unit ?? 0);
  const end = onlyUnit === void 0 ? units.length : onlyUnit + 1;
  let resumed = !resume;
  for (let u = begin; u < end; u++) {
    check(signal);
    const unit = units[u];
    const single = fixed || unit.fixed;
    if (single && items.length) {
      const value = finish(unit.start);
      if (value.page >= first) yield value;
      if (page > last) return;
    }
    let blockIdx = 0;
    for await (const entry of blocks(book, u, signal)) {
      const curBlock = blockIdx++;
      let item = entry.block;
      let tokLen = entry.tokens;
      if (single) {
        items.push(item);
        continue;
      }
      if (!resumed && resume && u === resume.unit) {
        if (curBlock < resume.block) continue;
        resumed = true;
        if (curBlock === resume.block && resume.point.char) {
          item = slice(item, resume.point.char);
          tokLen = void 0;
        }
      }
      const tokenCount = tokLen ?? countTokens(item.text);
      if (count && (count >= 1e3 || tokenCount <= 1e3 && count + tokenCount > 1e3)) {
        const value = finish(unit.start);
        if (value.page >= first) yield value;
        if (page > last) return;
      }
      if (count + tokenCount <= 1e3) {
        if (!items.length) {
          unitStart = u;
          blockStart = curBlock;
        }
        count += tokenCount;
        items.push(item);
        continue;
      }
      const ends = boundaries(item.text);
      let from = 0;
      for (let i2 = 0; i2 < ends.length; ) {
        if (!items.length) {
          unitStart = u;
          blockStart = curBlock;
        }
        const take = Math.min(1e3 - count, ends.length - i2);
        count += take;
        i2 += take;
        if (i2 === ends.length) break;
        items.push(slice(item, from, ends[i2 - 1]));
        from = ends[i2 - 1];
        const value = finish(unit.start);
        if (value.page >= first) yield value;
        if (page > last) return;
      }
      if (!items.length) {
        unitStart = u;
        blockStart = curBlock;
      }
      items.push(from ? slice(item, from) : item);
    }
    if (single) {
      unitStart = u;
      const value = finish(unit.start);
      if (value.page >= first) yield value;
      if (page > last) return;
    }
  }
  if (items.length || page === 1) {
    const value = finish(units[begin].start);
    if (value.page >= first) yield value;
  }
  if (saveStarts) await book.cache.set(STARTS_KEY, starts);
}
async function contentCount(book, signal) {
  if (book.adapter.rendition.layout === "fixed")
    return book.adapter.units.length;
  const starts = await book.cache.get(STARTS_KEY);
  if (validStarts(starts, book.adapter.units.length)) return starts.length;
  let count = 0;
  for await (const page of pages(book, 1, Infinity, signal)) count = page.page;
  return count;
}
async function contentPage(book, n, signal) {
  requireData(Number.isSafeInteger(n) && n >= 1, "页码无效");
  for await (const page of pages(book, n, n, signal)) return page;
  throw new RangeError("页码超出书籍范围");
}
async function around(book, location, before, after, maxPages, signal) {
  const point = location.source, pos = book.unitFor(point);
  requireData(pos >= 0 && pos < book.adapter.units.length, "位置无效");
  const result = [];
  if (!before && !after) return { location, blocks: result };
  let back = Math.floor((maxPages - 1) / 2);
  let forward = maxPages - 1 - back;
  const localPages = (unit) => pages(book, 1, Infinity, signal, unit);
  const prior = [];
  let length = 0;
  function remember(page, limit2) {
    if (!before || !limit2) return;
    const size = page.blocks.reduce((n, b) => n + b.text.length, 0);
    prior.push({ blocks: page.blocks, size });
    length += size;
    while (prior.length > limit2 || length - prior[0].size >= before)
      length -= prior.shift().size;
  }
  function prepend(items) {
    for (let i2 = items.length - 1; i2 >= 0 && before > 0; i2--) {
      const block = items[i2];
      const start = Math.max(0, block.text.length - before);
      result.unshift(start ? slice(block, start) : block);
      before -= block.text.length - start;
    }
  }
  function append(items) {
    for (const block of items) {
      if (after <= 0) break;
      result.push(block.text.length > after ? slice(block, 0, after) : block);
      after -= block.text.length;
    }
  }
  let found = false;
  for await (const page of localPages(pos)) {
    if (found) {
      append(page.blocks);
      forward--;
    } else {
      const i2 = page.blocks.findIndex(({ location: at, text }) => {
        const diff = offsetOf(at.source) - offsetOf(point);
        return diff > 0 || diff === 0 && (point.char ?? 0) < (at.source.char ?? 0) + text.length;
      });
      if (i2 < 0) {
        remember(page, back + 1);
        continue;
      }
      found = true;
      const block = page.blocks[i2];
      const start = block.location.source;
      const cut = offsetOf(start) === offsetOf(point) ? Math.max(0, (point.char ?? 0) - (start.char ?? 0)) : 0;
      const begin = Math.max(0, cut - before);
      if (begin < cut || after) result.push(slice(block, begin, cut + after));
      before -= cut - begin;
      after -= block.text.length - cut;
      prepend(page.blocks.slice(0, i2));
      if (after > 0) append(page.blocks.slice(i2 + 1));
    }
    if (!forward || after <= 0) break;
  }
  if (!found && prior.length) prepend(prior.pop().blocks);
  for (let u = pos + 1; forward > 0 && after > 0 && u < book.adapter.units.length; u++) {
    for await (const page of localPages(u)) {
      append(page.blocks);
      if (--forward === 0 || after <= 0) break;
    }
  }
  for (let u = pos - 1; before > 0 && back > 0; u--) {
    while (prior.length && before > 0 && back > 0) {
      prepend(prior.pop().blocks);
      back--;
    }
    if (u < 0 || !before || !back) break;
    length = 0;
    for await (const page of localPages(u)) remember(page, back);
  }
  return { location, blocks: result };
}
async function* search(book, query, o, fold) {
  const { fromPage = 1, toPage = Infinity, limit: limit2 = Infinity, signal } = o;
  requireData(
    Number.isSafeInteger(fromPage) && fromPage >= 1 && toPage >= fromPage && (toPage === Infinity || Number.isSafeInteger(toPage)) && (limit2 === Infinity || Number.isSafeInteger(limit2) && limit2 >= 0),
    "搜索范围无效"
  );
  if (!query || !limit2) return;
  if (fold) query = fold(query);
  const re = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    o.caseSensitive ? "gu" : "giu"
  );
  let hasLoneSurrogate2 = false;
  let allAsciiOrCjk = true;
  let hasAsciiLetter = false;
  let hasAsciiS = false;
  for (let i2 = 0; i2 < query.length; i2++) {
    const c = query.charCodeAt(i2);
    if (c >= 55296 && c <= 56319) {
      if (i2 + 1 < query.length && query.charCodeAt(i2 + 1) >= 56320 && query.charCodeAt(i2 + 1) <= 57343) {
        allAsciiOrCjk = false;
        i2++;
      } else {
        hasLoneSurrogate2 = true;
        allAsciiOrCjk = false;
      }
    } else if (c >= 56320 && c <= 57343) {
      hasLoneSurrogate2 = true;
      allAsciiOrCjk = false;
    } else if (c < 128) {
      if (c >= 65 && c <= 90 || c >= 97 && c <= 122) {
        hasAsciiLetter = true;
        if (c === 83 || c === 115) hasAsciiS = true;
      }
    } else if (!isCjk(c)) {
      allAsciiOrCjk = false;
    }
  }
  const exactIndexOf = !!o.caseSensitive && !hasLoneSurrogate2 || !o.caseSensitive && allAsciiOrCjk && !hasAsciiLetter;
  const foldIndexOf = !exactIndexOf && !o.caseSensitive && allAsciiOrCjk;
  const needle = exactIndexOf ? query : foldIndexOf ? query.toLowerCase() : "";
  const qLen = query.length;
  let hits = 0;
  let tail = [];
  for await (const page of pages(book, fromPage, toPage, signal)) {
    for (const block of page.blocks) {
      check(signal);
      const point = block.location.source;
      if (point.kind === "page" || !point.char && !continuations.has(block.location))
        tail = [];
      let text;
      if (tail.length === 0) {
        text = block.text;
      } else if (tail.length === 1) {
        text = tail[0].text + block.text;
      } else {
        let prefix = "";
        for (let t = 0; t < tail.length; t++) prefix += tail[t].text;
        text = prefix + block.text;
      }
      tail.push({ text: block.text, at: block.location, page: page.page });
      let consumed = 0;
      const folded = fold ? fold(text) : text;
      let hay;
      if (exactIndexOf) {
        hay = folded;
      } else if (foldIndexOf) {
        const lower = folded.toLowerCase();
        if (lower.length === folded.length && (!hasAsciiS || !folded.includes("ſ")))
          hay = lower;
      }
      if (hay !== void 0) {
        let pos = hay.indexOf(needle, 0);
        while (pos >= 0) {
          const start = pos > 24 ? pos - 24 : 0, end = pos + qLen;
          consumed = end;
          let n = pos;
          let origin = tail[0];
          for (let t = 0; t < tail.length; t++) {
            const seg = tail[t];
            if (n < seg.text.length) {
              origin = seg;
              break;
            }
            n -= seg.text.length;
          }
          yield {
            page: origin.page,
            location: shift(origin.at, n),
            excerpt: text.slice(start, end + 24),
            matchOffset: pos - start,
            matchLength: qLen
          };
          if (++hits >= limit2) return;
          pos = hay.indexOf(needle, end);
        }
      } else {
        for (const m of folded.matchAll(re)) {
          const i2 = m.index, start = Math.max(i2 - 24, 0), end = i2 + m[0].length;
          consumed = end;
          let n = i2;
          const origin = tail.find((t) => {
            if (n < t.text.length) return true;
            n -= t.text.length;
            return false;
          });
          const location = shift(origin.at, n);
          yield {
            page: origin.page,
            location,
            excerpt: text.slice(start, end + 24),
            matchOffset: i2 - start,
            matchLength: m[0].length
          };
          if (++hits >= limit2) return;
        }
      }
      let trim = Math.max(consumed, text.length - qLen + 1);
      while (tail.length && trim >= tail[0].text.length)
        trim -= tail.shift().text.length;
      if (trim && tail.length) {
        const first = tail[0];
        first.text = first.text.slice(trim);
        first.at = shift(first.at, trim);
      }
    }
  }
}

// src/core/chinese.ts
function contexts(rows) {
  const before = /* @__PURE__ */ new Map(), after = /* @__PURE__ */ new Map();
  for (const [source, target, left, right] of rows) {
    const base = source.charCodeAt(0) * 65536;
    for (const c of left)
      before.set(base + c.charCodeAt(0), target.charCodeAt(0));
    for (const c of right)
      after.set(base + c.charCodeAt(0), target.charCodeAt(0));
  }
  return (text, i2) => {
    const base = text.charCodeAt(i2) * 65536;
    return before.get(base + text.charCodeAt(i2 - 1)) ?? after.get(base + text.charCodeAt(i2 + 1));
  };
}
function replace(text, table, context) {
  let start = 0, out = "";
  for (let i2 = 0; i2 < text.length; i2++) {
    const source = text.charCodeAt(i2);
    const code = context?.(text, i2) ?? table[source];
    if (!code || code === source) continue;
    out += text.slice(start, i2) + String.fromCharCode(code);
    start = i2 + 1;
  }
  return start ? out + text.slice(start) : text;
}
function chineseConverter(data) {
  const simplified = new Uint16Array(65536);
  const traditional = new Uint16Array(65536);
  const folded = new Uint16Array(65536);
  function root(code) {
    while (folded[code]) code = folded[code];
    return code;
  }
  function fill(pairs, direction) {
    for (let i2 = 0; i2 < pairs.length; i2 += 2) {
      const s = pairs.charCodeAt(direction === "simplified" ? i2 + 1 : i2);
      const t = pairs.charCodeAt(direction === "simplified" ? i2 : i2 + 1);
      if (direction !== "traditional") simplified[t] = s;
      if (direction !== "simplified") traditional[s] = t;
      const a = root(s), b = root(t);
      if (a !== b) folded[b] = a;
    }
  }
  fill(data.pairs, "both");
  fill(data.toSimplified, "simplified");
  fill(data.toTraditional, "traditional");
  for (let i2 = 13312; i2 <= 40959; i2++) if (folded[i2]) folded[i2] = root(i2);
  const exceptions = {
    simplified: contexts([["乾", "乾", "康", "坤隆卦元綱"]]),
    traditional: contexts([
      [
        "发",
        "髮",
        "头頭理毛剪染假秀洗脱脫短卷鬓鬢",
        "型丝絲梢髻辫辮际際廊夹夾"
      ],
      ["后", "后", "皇太王帝母", "妃羿稷"],
      ["干", "乾", "晒曬饼餅晾烘擦吹风風", "净淨燥杯旱脆湿濕粮糧洗枯涸坤隆"],
      ["干", "干", "若无無", "涉扰擾预預戈支"],
      ["制", "製", "复複定订訂印录錄研", "作造品药藥衣"],
      ["复", "複", "重繁", "杂雜制製数數印合写寫"],
      ["钟", "鐘", "分时時秒闹鬧点點警敲", "表錶声聲楼樓摆擺"],
      ["表", "錶", "手钟鐘怀懷腕秒", "盘盤带帶"],
      ["面", "麵", "拉泡煮吃炒汤湯碗", "粉包条條饼餅馆館团團"],
      ["松", "鬆", "轻輕放宽寬蓬", "开開弛散软軟"],
      ["历", "曆", "日月公农農阴陰阳陽", "法"],
      ["里", "里", "公英千百十万萬邻鄰乡鄉", "程"],
      ["系", "係", "关關", ""],
      ["系", "繫", "联聯维維牵牽", "紧緊带帶"],
      ["台", "颱", "", "风風"],
      ["只", "隻", "一两兩三四五六七八九十每", ""],
      ["签", "簽", "", "名字订訂证證署收约約"]
    ])
  };
  return {
    fold: (text) => replace(text, folded),
    display(text, script) {
      return replace(
        text,
        script === "simplified" ? simplified : traditional,
        exceptions[script]
      );
    }
  };
}

// src/pdfium/bitmap.ts
function bmpBlob(raster) {
  const { width, height, rgba } = raster;
  const header = new Uint8Array(54);
  const view = new DataView(header.buffer);
  header.set([66, 77]);
  view.setUint32(2, header.length + rgba.length, true);
  view.setUint32(10, header.length, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, -height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(34, rgba.length, true);
  for (let i2 = 0; i2 < rgba.length; i2 += 4) {
    const r = rgba[i2];
    rgba[i2] = rgba[i2 + 2];
    rgba[i2 + 2] = r;
  }
  return new Blob([header, rgba], { type: "image/bmp" });
}
function stageBitmap(raster, exclusive = true) {
  const { width, height, rgba } = raster;
  if (typeof OffscreenCanvas !== "undefined") {
    let canvas;
    try {
      canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d", { alpha: false });
      if (context) {
        context.putImageData(new ImageData(rgba, width, height), 0, 0);
        return { canvas, context, width, height, bytes: width * height * 4 };
      }
      canvas.width = canvas.height = 0;
    } catch {
      if (canvas) canvas.width = canvas.height = 0;
    }
  }
  return {
    width,
    height,
    bytes: 0,
    fallback: bmpBlob(
      exclusive ? raster : { width, height, rgba: rgba.slice() }
    )
  };
}
function releaseStagedBitmap(staged) {
  if (staged.canvas) staged.canvas.width = staged.canvas.height = 0;
}
function encodeStagedBitmap(staged, signal, registerClose) {
  if (staged.fallback) {
    check(signal);
    return Promise.resolve(staged.fallback);
  }
  const { canvas, context, width, height } = staged;
  if (!canvas || !context)
    return Promise.reject(new Error("Staged bitmap missing canvas"));
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
      unregisterClose?.();
      canvas.width = canvas.height = 0;
    };
    const fail = (err2) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err2);
    };
    const succeed = (blob) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(blob);
    };
    const onAbort = () => fail(new EbookError("aborted", "操作已取消"));
    const onClose = () => fail(new EbookError("corrupted", "PDF 已关闭"));
    const unregisterClose = registerClose?.(onClose);
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    let pngPromise;
    try {
      pngPromise = canvas.convertToBlob({ type: "image/png" });
    } catch (err2) {
      pngPromise = Promise.reject(err2);
    }
    pngPromise.then(
      (blob) => {
        if (settled || signal?.aborted) {
          canvas.width = canvas.height = 0;
          return;
        }
        succeed(blob);
      },
      () => {
        if (settled || signal?.aborted) {
          canvas.width = canvas.height = 0;
          return;
        }
        try {
          const image = context.getImageData(0, 0, width, height);
          succeed(bmpBlob({ width, height, rgba: image.data }));
        } catch (err2) {
          fail(err2);
        }
      }
    );
  });
}
async function bitmapBlob(raster, exclusive = true) {
  if (typeof OffscreenCanvas !== "undefined") {
    const { width, height, rgba } = raster;
    let canvas;
    try {
      canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d", { alpha: false });
      if (context) {
        context.putImageData(new ImageData(rgba, width, height), 0, 0);
        return await canvas.convertToBlob({ type: "image/png" });
      }
    } catch {
    } finally {
      if (canvas) canvas.width = canvas.height = 0;
    }
  }
  return bmpBlob(
    exclusive ? raster : { width: raster.width, height: raster.height, rgba: raster.rgba.slice() }
  );
}

// src/core/positions.ts
function sameSpace(a, b) {
  return a.kind === b.kind && (a.kind !== "entry" || b.kind === "entry" && a.href === b.href);
}
var lookupCache = /* @__PURE__ */ new WeakMap();
var seenOnce = /* @__PURE__ */ new WeakSet();
function pushBucket(bucket, idx, off) {
  if (Number.isNaN(off) || bucket.offsets.length && off < bucket.offsets[bucket.offsets.length - 1])
    bucket.monotonic = false;
  bucket.indices.push(idx);
  bucket.offsets.push(off);
}
function buildLookup(shards) {
  const byId = /* @__PURE__ */ new Map();
  let allPageLinear = true;
  let pages2;
  let texts;
  let entries;
  for (let i2 = 0; i2 < shards.length; i2++) {
    const sh = shards[i2];
    if (!byId.has(sh.id)) byId.set(sh.id, i2);
    const s = sh.start;
    if (s.kind === "page") {
      if (s.page !== i2 + 1) allPageLinear = false;
      if (!pages2) pages2 = { indices: [], offsets: [], monotonic: true };
      pushBucket(pages2, i2, s.page);
    } else if (s.kind === "text") {
      allPageLinear = false;
      if (!texts) texts = { indices: [], offsets: [], monotonic: true };
      pushBucket(texts, i2, s.offset);
    } else {
      allPageLinear = false;
      if (!entries) entries = /* @__PURE__ */ new Map();
      let b = entries.get(s.href);
      if (!b) {
        b = { indices: [], offsets: [], monotonic: true };
        entries.set(s.href, b);
      }
      pushBucket(b, i2, s.offset);
    }
  }
  const table = {
    length: shards.length,
    byId,
    allPageLinear,
    pages: pages2,
    texts,
    entries
  };
  lookupCache.set(shards, table);
  return table;
}
function getLookup(shards) {
  const cached = lookupCache.get(shards);
  if (cached && cached.length === shards.length) return cached;
  if (!seenOnce.has(shards)) {
    seenOnce.add(shards);
    return void 0;
  }
  return buildLookup(shards);
}
function scanShardIndex(shards, p) {
  let found = -1;
  const off = offsetOf(p);
  for (let i2 = 0; i2 < shards.length; i2++) {
    const s = shards[i2].start;
    if (sameSpace(s, p) && offsetOf(s) <= off) found = i2;
  }
  return found;
}
function searchBucket(bucket, off) {
  if (!bucket) return -1;
  const { indices, offsets, monotonic } = bucket;
  const len = offsets.length;
  if (!len) return -1;
  if (!monotonic || len <= 8) {
    let found = -1;
    for (let i2 = 0; i2 < len; i2++) {
      if (offsets[i2] <= off) found = indices[i2];
      else if (monotonic) break;
    }
    return found;
  }
  if (!(off >= offsets[0])) return -1;
  let lo = 0, hi = len;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (offsets[mid] <= off) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 ? indices[lo - 1] : -1;
}
function shardIndexById(shards, id) {
  const table = getLookup(shards);
  if (table) return table.byId.get(id) ?? -1;
  for (let i2 = 0; i2 < shards.length; i2++) if (shards[i2].id === id) return i2;
  return -1;
}
function shardIndex(shards, p) {
  if (!shards.length) return -1;
  const table = getLookup(shards);
  if (!table) return scanShardIndex(shards, p);
  if (p.kind === "page") {
    if (table.allPageLinear) {
      if (!(p.page >= 1)) return -1;
      const idx = Math.floor(p.page) - 1;
      return idx < shards.length ? idx : shards.length - 1;
    }
    return searchBucket(table.pages, p.page);
  }
  if (p.kind === "text") return searchBucket(table.texts, p.offset);
  return searchBucket(table.entries?.get(p.href), p.offset);
}
function pageOf(index, l) {
  const src = l.source;
  if (src.kind === "page")
    return Math.min(index.pages.total, Math.max(1, src.page));
  const i2 = Math.max(0, shardIndex(index.shards, src)), shard = index.shards[i2];
  if (!shard) return 1;
  const first = index.pages.shardStarts[i2], next = index.pages.shardStarts[i2 + 1] ?? index.pages.total + 1;
  const startOff = shard.start.kind === "page" ? shard.start.page : shard.start.offset;
  const endOff = shard.end ? shard.end.kind === "page" ? shard.end.page : shard.end.offset : 0;
  const length = Math.max(1, shard.end ? endOff - startOff : shard.chars.value);
  const rawFrac = (src.offset - startOff + (src.char || 0)) / length;
  const frac = rawFrac <= 0 ? 0 : rawFrac >= 0.999999 ? 0.999999 : rawFrac;
  const p = first + Math.floor(frac * (next - first));
  return p < 1 ? 1 : p > index.pages.total ? index.pages.total : p;
}
function atPage(index, page) {
  if (!Number.isInteger(page) || page < 1 || page > index.pages.total) return;
  if (index.shards[0]?.start.kind === "page")
    return { v: 1, source: { kind: "page", page } };
  const starts = index.pages.shardStarts;
  let lo = 0, hi = starts.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (starts[mid] < page) lo = mid + 1;
    else hi = mid;
  }
  let i2 = lo < starts.length ? lo : index.shards.length - 1;
  if (i2 < starts.length && starts[i2] > page) i2 = Math.max(0, i2 - 1);
  const s = index.shards[i2], start = s.start;
  if (start.kind === "page") return locator(start);
  const pages2 = (starts[i2 + 1] || index.pages.total + 1) - starts[i2];
  const length = s.end ? offsetOf(s.end) - start.offset : s.chars.value;
  const offset = start.offset + Math.ceil((page - starts[i2]) / Math.max(pages2, 1) * length);
  if (start.kind === "entry" && !start.fragment && start.char === void 0)
    return { v: 1, source: { kind: "entry", href: start.href, offset } };
  if (start.kind === "text" && start.char === void 0)
    return { v: 1, source: { kind: "text", offset } };
  return locator({ ...start, offset });
}
function sourceOrder(index) {
  const order = /* @__PURE__ */ new Map();
  for (const { start } of index.shards)
    if (start.kind === "entry" && !order.has(start.href))
      order.set(start.href, order.size);
  function compare2(a, b) {
    const documentOrder = a.kind === "entry" && b.kind === "entry" ? (order.get(a.href) ?? 0) - (order.get(b.href) ?? 0) : 0;
    return documentOrder || offsetOf(a) - offsetOf(b) || (a.char || 0) - (b.char || 0);
  }
  return compare2;
}
function orderedToc(items, compare2) {
  const flat = [];
  function walk(list) {
    for (const item of list) {
      const at = item.target.source;
      if (at.kind !== "entry" || !at.fragment) flat.push(item);
      if (item.children) walk(item.children);
    }
  }
  walk(items);
  flat.sort((a, b) => compare2(a.target.source, b.target.source));
  return flat;
}

// src/core/engine.ts
var whitespace = /\s/;
var textKey = "text/v2/";
var partKey = "part/v2/";
function weight(text) {
  let count = 0, inWord = false;
  for (let i2 = 0; i2 < text.length; i2++) {
    const c = text.charCodeAt(i2);
    if (c >= 11904 && c <= 40959 || c >= 44032 && c <= 55215) {
      count++;
      inWord = false;
    } else if (c < 128 ? c === 32 || c >= 9 && c <= 13 : whitespace.test(text[i2]))
      inWord = false;
    else if (!inWord) {
      count++;
      inWord = true;
    }
  }
  return count;
}
function blocksWeight(blocks3) {
  let chars = 0, textLen = 0;
  for (let b = 0; b < blocks3.length; b++) {
    const t = blocks3[b].text;
    chars += weight(t);
    textLen += t.length + (b > 0 ? 1 : 0);
  }
  return { chars, textLen };
}
var Engine = class {
  constructor(reader, adapter, cache) {
    this.reader = reader;
    this.adapter = adapter;
    this.cache = cache;
    this.done = /* @__PURE__ */ new Set();
    this.entryUnits = /* @__PURE__ */ new Map();
    this.unitIds = /* @__PURE__ */ new Set();
    this.foreground = Promise.resolve();
    this.totalShards = 0;
    this.revision = 0;
    this.tocVersion = 0;
    this.cachedTocVersion = -1;
    this.cachedToc = [];
    this.cachedChapters = [];
    this.shardsVersion = 0;
    this.cachedShardsVersion = -1;
    this.cachedShards = [];
    this.cachedStarts = [];
    this.cachedTotal = 1;
    this.closed = false;
    this.content = new Lru(reader.budgets.shardCacheBytes);
    this.resources = new Lru(reader.budgets.resourceCacheBytes);
    this.groups = adapter.units.map((u, i2) => {
      this.unitIds.add(u.id);
      if (u.start.kind === "entry" && !this.entryUnits.has(u.start.href))
        this.entryUnits.set(u.start.href, i2);
      return [
        {
          id: u.id,
          start: u.start,
          unit: i2,
          kind: u.fixed ? "fixed" : "flow",
          linear: u.linear !== false,
          chapterStart: true,
          breakBefore: true,
          pageSpread: u.spread,
          chars: { value: u.size, exact: false }
        }
      ];
    });
    this.totalShards = this.groups.length;
  }
  replaceGroup(unit, next) {
    const oldGroup = this.groups[unit];
    if (oldGroup.length === next.length && next.every((s, idx) => oldGroup[idx] === s))
      return;
    if (!!this.adapter.hrefPoint || !this.adapter.chapters.length || this.hasTocData(oldGroup) || this.hasTocData(next))
      this.tocVersion++;
    this.totalShards += next.length - oldGroup.length;
    this.groups[unit] = next;
    this.shardsVersion++;
  }
  setShard(unit, idx, shard) {
    const group = this.groups[unit];
    const old = group[idx];
    if (old === shard) return;
    if (!!this.adapter.hrefPoint || !this.adapter.chapters.length && idx === 0 || old && this.shardHasTocData(old) || this.shardHasTocData(shard))
      this.tocVersion++;
    if (!old && idx >= group.length) {
      this.totalShards += idx - group.length + 1;
    }
    group[idx] = shard;
    this.shardsVersion++;
  }
  validUnitShards(unit, list) {
    if (!Array.isArray(list) || !list.length) return false;
    const seen = /* @__PURE__ */ new Set();
    for (let j = 0; j < list.length; j++) {
      const p = list[j];
      if (!p || typeof p.id !== "string" || !p.id || p.unit !== unit || !p.chars?.exact || !p.start)
        return false;
      const expected = this.shardId(unit, p.start, j, seen);
      if (p.id !== expected) return false;
      seen.add(p.id);
    }
    return true;
  }
  async restore() {
    const saved = await this.cache.get("index");
    if (saved?.length === this.groups.length && saved.every((g, i2) => this.validUnitShards(i2, g))) {
      const allIds = /* @__PURE__ */ new Set();
      for (let i2 = 0; i2 < saved.length; i2++) {
        for (const p of saved[i2]) {
          if (allIds.has(p.id)) return;
          allIds.add(p.id);
        }
      }
      this.groups = saved;
      let total = 0;
      for (let i2 = 0; i2 < saved.length; i2++) {
        const g = saved[i2];
        total += g.length;
        this.adapter.restoreUnit?.(i2, g);
        this.done.add(i2);
      }
      this.totalShards = total;
      this.shardsVersion++;
      this.tocVersion++;
      this.changed();
    }
  }
  changed() {
    this.revision++;
    this.snapshot = void 0;
  }
  shardHasTocData(s) {
    if (s.headings?.length) return true;
    if (s.anchors) {
      for (const k in s.anchors)
        if (Object.prototype.hasOwnProperty.call(s.anchors, k)) return true;
    }
    return false;
  }
  hasTocData(shards) {
    for (let i2 = 0; i2 < shards.length; i2++) {
      if (this.shardHasTocData(shards[i2])) return true;
    }
    return false;
  }
  get index() {
    if (this.snapshot) return this.snapshot;
    const a = this.adapter;
    const pdf = a.format === "pdf";
    let shards, starts, total;
    if (this.cachedShardsVersion === this.shardsVersion) {
      shards = this.cachedShards;
      starts = this.cachedStarts;
      total = this.cachedTotal;
    } else {
      shards = new Array(this.totalShards);
      let sp = 0;
      for (let g = 0; g < this.groups.length; g++) {
        const grp = this.groups[g];
        for (let j = 0; j < grp.length; j++) shards[sp++] = grp[j];
      }
      if (sp !== shards.length) shards.length = sp;
      let sum = 0;
      starts = new Array(shards.length);
      if (pdf) {
        for (let i2 = 0; i2 < shards.length; i2++) starts[i2] = i2 + 1;
        total = shards.length;
      } else {
        for (let i2 = 0; i2 < shards.length; i2++) {
          starts[i2] = Math.floor(sum / 1e3) + 1;
          sum += shards[i2].chars.value;
        }
        total = Math.max(
          1,
          Math.ceil(sum / 1e3),
          starts[starts.length - 1] || 1
        );
      }
      this.cachedShards = shards;
      this.cachedStarts = starts;
      this.cachedTotal = total;
      this.cachedShardsVersion = this.shardsVersion;
    }
    let chapters, toc;
    if (this.cachedTocVersion === this.tocVersion) {
      chapters = this.cachedChapters;
      toc = this.cachedToc;
    } else {
      chapters = [];
      toc = [];
      let anchorIndex;
      const find = (href) => {
        const special = a.hrefPoint?.(href);
        if (special) return special;
        if (href.kind !== "entry") return href;
        if (!href.fragment) return { ...href, offset: 0 };
        const known = a.fragmentOffset?.(href.href, href.fragment);
        if (known !== void 0)
          return { kind: "entry", href: href.href, offset: known };
        if (!anchorIndex) {
          anchorIndex = /* @__PURE__ */ new Map();
          for (let i2 = 0; i2 < shards.length; i2++) {
            const p = shards[i2];
            if (p.start.kind !== "entry" || !p.anchors) continue;
            let map = anchorIndex.get(p.start.href);
            if (!map) {
              map = /* @__PURE__ */ new Map();
              anchorIndex.set(p.start.href, map);
            }
            for (const k in p.anchors) {
              if (Object.prototype.hasOwnProperty.call(p.anchors, k) && !map.has(k))
                map.set(k, p.anchors[k]);
            }
          }
        }
        const off = anchorIndex.get(href.href)?.get(href.fragment);
        if (off !== void 0)
          return { kind: "entry", href: href.href, offset: off };
      };
      const fill = (nodes2) => nodes2.map((n) => ({
        ...n,
        resolved: find(n.target),
        children: fill(n.children)
      }));
      if (a.chapters.length) {
        chapters.push(
          ...a.chapters.map((c) => ({ ...c, resolved: find(c.start) }))
        );
        toc.push(...fill(a.toc));
      } else {
        let parent;
        for (const p of shards)
          for (const h of p.headings || []) {
            const target = { kind: "text", offset: h.offset }, node = {
              id: "h" + h.offset,
              label: h.title,
              target,
              resolved: target,
              children: []
            };
            chapters.push({
              title: h.title,
              depth: h.depth,
              start: target,
              resolved: target
            });
            if (h.depth === 1 || !parent) toc.push(node);
            else parent.children.push(node);
            if (h.depth === 1) parent = node;
          }
        if (!chapters.length && a.format !== "pdf")
          for (const group of this.groups) {
            const p = group[0];
            chapters.push({
              title: this.groups.length === 1 ? a.metadata.title : "§ " + (p.unit + 1),
              depth: 1,
              start: p.start,
              resolved: p.start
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
      completeness: complete ? "complete" : this.revision ? "partial" : "skeleton",
      metadata: a.metadata,
      rendition: a.rendition,
      toc,
      chapters,
      shards,
      pages: {
        total,
        exact: pdf || complete,
        shardStarts: starts
      },
      printedPages: a.printedPages
    };
    return this.snapshot;
  }
  shardId(unit, start, i2, seen) {
    const u = this.adapter.units[unit];
    if (i2 === 0) return u.id;
    const off = offsetOf(start);
    const base = u.id.replace(/@\d+$/, "@" + off);
    const next = this.adapter.units[unit + 1];
    const outOfNominal = off < offsetOf(u.start) || next !== void 0 && sameSpace(u.start, next.start) && off >= offsetOf(next.start);
    return outOfNominal || this.unitIds.has(base) || seen?.has(base) ? base + "-" + unit + "-" + i2 : base;
  }
  async *scan(unit, s) {
    check(s);
    requireData(!this.closed, "书籍已关闭");
    const u = this.adapter.units[unit];
    let i2 = 0;
    const info = [];
    const seen = /* @__PURE__ */ new Set();
    const stream = this.adapter.parts(u, s);
    try {
      for await (const part of stream) {
        check(s);
        const idx = i2++;
        const id = this.shardId(unit, part.start, idx, seen);
        seen.add(id);
        const { chars, textLen } = blocksWeight(part.text.blocks);
        const p = {
          id,
          start: part.start,
          end: part.end,
          unit,
          kind: part.content.kind === "flow" ? "flow" : "fixed",
          linear: u.linear !== false,
          chapterStart: i2 === 1 || !!part.headings?.length,
          breakBefore: i2 === 1,
          pageSpread: u.spread,
          chars: { value: chars, exact: true },
          anchors: part.anchors,
          headings: part.headings,
          ...part.sourceBytes === void 0 ? {} : { sourceBytes: part.sourceBytes },
          ...part.content.kind === "fixed-page" ? {
            fixedSize: {
              width: part.content.width,
              height: part.content.height
            }
          } : {}
        };
        info.push(p);
        if (!this.done.has(unit)) {
          this.setShard(unit, i2 - 1, p);
          const end = offsetOf(part.end);
          const remaining = offsetOf(u.start) + (part.sourceBytes ?? u.size) - end;
          if (p.kind === "flow" && end > offsetOf(part.start) && remaining > 0 && !this.groups[unit][i2]?.end) {
            this.setShard(unit, i2, {
              ...p,
              id: this.shardId(unit, part.end, i2, seen),
              start: part.end,
              end: void 0,
              anchors: void 0,
              headings: void 0,
              chapterStart: false,
              breakBefore: false,
              chars: {
                value: remaining,
                exact: false
              }
            });
          }
          this.changed();
        }
        const size = (textLen + ("html" in part.content ? part.content.html.length : 0)) * 2 + 512;
        this.content.put(id, part, size);
        if (this.cache.enabled) {
          await this.cache.stage(textKey + id, part.text, textLen * 2);
          if (u.size > 256 * 1024 || this.adapter.format === "mobi")
            await this.cache.stage(partKey + id, part, size);
        }
        yield { id, part };
      }
    } catch (e) {
      if (!(e instanceof EbookError) || e.code !== "corrupted" && e.code !== "budget-exceeded" || this.adapter.format !== "epub")
        throw e;
      const p = info.length ? info[info.length - 1].end : u.start;
      const span = { start: p, end: p }, part = {
        ...span,
        content: {
          kind: "flow",
          span,
          html: "",
          resources: [],
          diagnostics: [
            { severity: "error", code: e.code, message: e.message }
          ]
        },
        text: { blocks: [] }
      };
      const id = this.shardId(unit, part.start, i2, seen);
      seen.add(id);
      info.push({
        ...this.groups[unit][0],
        id,
        ...span,
        chars: { value: 0, exact: true }
      });
      this.content.put(id, part, 512);
      yield { id, part };
    }
    if (!this.done.has(unit)) {
      this.replaceGroup(unit, info);
      this.done.add(unit);
      this.changed();
      if (this.cache.enabled)
        await this.cache.stage("unit/" + unit, info, info.length * 256);
    }
  }
  unitFor(p) {
    if (p.kind === "entry") return this.entryUnits.get(p.href) ?? -1;
    if (p.kind === "page") return p.page - 1;
    let low = 0, high = this.adapter.units.length;
    while (low + 1 < high) {
      const mid = low + high >> 1;
      if (offsetOf(this.adapter.units[mid].start) <= p.offset) low = mid;
      else high = mid;
    }
    if (low > 0 && this.groups[low][0].start.kind === "text" && offsetOf(this.groups[low][0].start) > p.offset)
      low--;
    return low;
  }
  locate(unit, match, s, minimum = 0) {
    const work = this.foreground.then(async () => {
      requireData(unit >= 0 && unit < this.groups.length, "目标超出书籍范围");
      check(s);
      if (!this.cursor || this.cursor.unit !== unit || this.cursor.end > minimum || this.cursor.signal?.aborted) {
        await this.cursor?.iterator.return?.();
        this.cursor = {
          unit,
          end: -1,
          iterator: this.scan(unit, s)[Symbol.asyncIterator](),
          signal: s
        };
      }
      const cursor = this.cursor;
      let last;
      try {
        while (true) {
          check(s);
          const next = await cursor.iterator.next();
          if (next.done) {
            this.cursor = void 0;
            break;
          }
          last = next.value;
          cursor.end = offsetOf(last.part.end);
          if (match(last.part, last.id)) return last;
        }
      } catch (e) {
        this.cursor = void 0;
        await cursor.iterator.return?.();
        throw e;
      }
      if (!last) {
        const group = this.groups[unit], id = group[group.length - 1].id;
        const part = this.content.get(id);
        if (part) return { id, part };
      }
      requireData(last, "分片不存在");
      return last;
    });
    this.foreground = work.then(
      () => {
      },
      () => {
      }
    );
    return work;
  }
  async resolve(target, s) {
    check(s);
    let point, fragment;
    const original = "v" in target ? target : void 0;
    if ("v" in target) {
      point = target.source;
      if (point.kind === "entry" && point.fragment) {
        fragment = point.fragment;
        point = { kind: "entry", href: point.href, offset: point.offset };
      }
    } else if (target.kind === "entry") {
      point = this.adapter.hrefPoint?.(target) || {
        kind: "entry",
        href: target.href,
        offset: 0
      };
      fragment = target.fragment;
    } else point = target;
    if (point.kind === "entry" && fragment) {
      const off2 = this.adapter.fragmentOffset?.(point.href, fragment);
      if (off2 !== void 0) {
        point = { ...point, offset: off2 };
        fragment = void 0;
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
    const current = this.groups[unit], off = offsetOf(point);
    let info = current.find(
      (p) => fragment ? p.anchors && Object.prototype.hasOwnProperty.call(p.anchors, fragment) : p.end && (p.start.kind === "page" || off >= offsetOf(p.start) && off < offsetOf(p.end))
    );
    if (!info) {
      const item = await this.locate(
        unit,
        (p) => fragment ? !!p.anchors && Object.prototype.hasOwnProperty.call(p.anchors, fragment) : p.start.kind === "page" || off < offsetOf(p.end),
        s,
        fragment ? 0 : off
      );
      info = this.groups[unit].find((p) => p.id === item.id) || this.groups[unit][0];
    }
    if (fragment && point.kind === "entry")
      point = {
        ...point,
        offset: info.anchors?.[fragment] ?? offsetOf(info.start)
      };
    return {
      shardId: info.id,
      locator: { ...original, v: 1, source: point }
    };
  }
  validCachedText(id, text) {
    if (!Array.isArray(text.blocks)) return false;
    const shards = this.index.shards;
    const idx = shardIndexById(shards, id);
    const info = idx >= 0 ? shards[idx] : void 0;
    if (info?.end && info.start.kind === "text" && text.blocks.length > 0 && (text.blocks[0].offset < offsetOf(info.start) || text.blocks[0].offset >= offsetOf(info.end)))
      return false;
    return true;
  }
  async part(id, s) {
    check(s);
    const old = this.content.get(id);
    if (old) return old;
    const cached = await this.cache.get(partKey + id);
    if (cached?.content && cached.text && this.validCachedText(id, cached.text))
      return cached;
    const shards = this.index.shards;
    const idx = shardIndexById(shards, id);
    const info = idx >= 0 ? shards[idx] : void 0;
    requireData(info, "未知分片 " + id);
    const item = await this.locate(
      info.unit,
      (_, key) => key === id,
      s,
      offsetOf(info.start)
    );
    requireData(item.id === id, "分片已变更");
    return item.part;
  }
  async text(id, s) {
    check(s);
    const old = this.content.get(id);
    if (old) return old.text;
    const cached = await this.cache.get(textKey + id);
    if (cached && this.validCachedText(id, cached)) return cached;
    return (await this.part(id, s)).text;
  }
  async resource(id, s) {
    check(s);
    requireData(this.adapter.resource, "该书没有资源");
    const cached = this.resources.get(id);
    if (cached) return cached;
    const result = await this.adapter.resource(id, s);
    this.resources.put(id, result, result.bytes.length);
    return result;
  }
  async textLayer(id, signal) {
    check(signal);
    requireData(
      this.adapter.layer && /^p@\d+$/.test(id),
      "该分片没有 PDF 文字层"
    );
    const key = "layer/" + id;
    const saved = await this.cache.get(key);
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
  async restoreUnit(i2) {
    if (this.done.has(i2)) return true;
    const checkpoint = await this.cache.get("unit/" + i2);
    if (!checkpoint || !this.validUnitShards(i2, checkpoint)) return false;
    this.replaceGroup(i2, checkpoint);
    this.adapter.restoreUnit?.(i2, checkpoint);
    this.done.add(i2);
    this.tocVersion++;
    this.changed();
    return true;
  }
  async build(s, notify) {
    let yielded = performance.now();
    const useCache = this.cache.enabled;
    for (let i2 = 0; i2 < this.groups.length; i2++) {
      check(s);
      if (this.done.has(i2) || useCache && await this.restoreUnit(i2)) continue;
      for await (const { part } of this.scan(i2, s)) {
        let textBytes = 0;
        const blocks3 = part.text.blocks;
        for (let k = 0; k < blocks3.length; k++) textBytes += blocks3[k].text.length;
        const size = (textBytes + ("html" in part.content ? part.content.html.length : 0)) * 2 + 256;
        limit(
          size <= this.reader.budgets.indexBuildBytes,
          "建索引工作集超过预算"
        );
        if (performance.now() - yielded > 16) {
          notify?.();
          await new Promise((r) => setTimeout(r, 0));
          yielded = performance.now();
        }
      }
    }
    if (useCache) await this.cache.set("index", this.groups);
    notify?.();
  }
  /** Iterate one source unit without collecting the book or rescanning hot shards. */
  async *texts(unit, signal) {
    if (this.done.has(unit) || this.cache.enabled && await this.restoreUnit(unit)) {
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
      ranges: r.log.slice()
    };
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    void this.cursor?.iterator.return?.();
    this.cursor = void 0;
    this.adapter.close?.();
  }
};

// ../../node_modules/.pnpm/fflate@0.8.3/node_modules/fflate/esm/index.mjs
import { createRequire } from "module";
var require2 = createRequire("/");
var _a;
var Worker2;
var isMarkedAsUntransferable;
try {
  _a = require2("worker_threads"), Worker2 = _a.Worker, isMarkedAsUntransferable = _a.isMarkedAsUntransferable;
} catch (e) {
}
var u8 = Uint8Array;
var u16 = Uint16Array;
var i32 = Int32Array;
var fleb = new u8([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  3,
  3,
  3,
  4,
  4,
  4,
  4,
  5,
  5,
  5,
  5,
  0,
  /* unused */
  0,
  0,
  /* impossible */
  0
]);
var fdeb = new u8([
  0,
  0,
  0,
  0,
  1,
  1,
  2,
  2,
  3,
  3,
  4,
  4,
  5,
  5,
  6,
  6,
  7,
  7,
  8,
  8,
  9,
  9,
  10,
  10,
  11,
  11,
  12,
  12,
  13,
  13,
  /* unused */
  0,
  0
]);
var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var freb = function(eb, start) {
  var b = new u16(31);
  for (var i2 = 0; i2 < 31; ++i2) {
    b[i2] = start += 1 << eb[i2 - 1];
  }
  var r = new i32(b[30]);
  for (var i2 = 1; i2 < 30; ++i2) {
    for (var j = b[i2]; j < b[i2 + 1]; ++j) {
      r[j] = j - b[i2] << 5 | i2;
    }
  }
  return { b, r };
};
var _a = freb(fleb, 2);
var fl = _a.b;
var revfl = _a.r;
fl[28] = 258, revfl[258] = 28;
var _b = freb(fdeb, 0);
var fd = _b.b;
var revfd = _b.r;
var rev = new u16(32768);
for (i = 0; i < 32768; ++i) {
  x = (i & 43690) >> 1 | (i & 21845) << 1;
  x = (x & 52428) >> 2 | (x & 13107) << 2;
  x = (x & 61680) >> 4 | (x & 3855) << 4;
  rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
}
var x;
var i;
var hMap = (function(cd, mb, r) {
  var s = cd.length;
  var i2 = 0;
  var l = new u16(mb);
  for (; i2 < s; ++i2) {
    if (cd[i2])
      ++l[cd[i2] - 1];
  }
  var le = new u16(mb);
  for (i2 = 1; i2 < mb; ++i2) {
    le[i2] = le[i2 - 1] + l[i2 - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        var sv = i2 << 4 | cd[i2];
        var r_1 = mb - cd[i2];
        var v = le[cd[i2] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i2 = 0; i2 < s; ++i2) {
      if (cd[i2]) {
        co[i2] = rev[le[cd[i2] - 1]++] >> 15 - cd[i2];
      }
    }
  }
  return co;
});
var flt = new u8(288);
for (i = 0; i < 144; ++i)
  flt[i] = 8;
var i;
for (i = 144; i < 256; ++i)
  flt[i] = 9;
var i;
for (i = 256; i < 280; ++i)
  flt[i] = 7;
var i;
for (i = 280; i < 288; ++i)
  flt[i] = 8;
var i;
var fdt = new u8(32);
for (i = 0; i < 32; ++i)
  fdt[i] = 5;
var i;
var flrm = /* @__PURE__ */ hMap(flt, 9, 1);
var fdrm = /* @__PURE__ */ hMap(fdt, 5, 1);
var max = function(a) {
  var m = a[0];
  for (var i2 = 1; i2 < a.length; ++i2) {
    if (a[i2] > m)
      m = a[i2];
  }
  return m;
};
var bits = function(d, p, m) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8) >> (p & 7) & m;
};
var bits16 = function(d, p) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8 | d[o + 2] << 16) >> (p & 7);
};
var shft = function(p) {
  return (p + 7) / 8 | 0;
};
var slc = function(v, s, e) {
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  return new u8(v.subarray(s, e));
};
var ec = [
  "unexpected EOF",
  "invalid block type",
  "invalid length/literal",
  "invalid distance",
  "stream finished",
  "no stream handler",
  ,
  // determined by compression function
  "no callback",
  "invalid UTF-8 data",
  "extra field too long",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data"
  // determined by unknown compression method
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var inflt = function(dat, st, buf, dict) {
  var sl = dat.length, dl = dict ? dict.length : 0;
  if (!sl || st.f && !st.l)
    return buf || new u8(0);
  var noBuf = !buf;
  var resize = noBuf || st.i != 2;
  var noSt = st.i;
  if (noBuf)
    buf = new u8(sl * 3);
  var cbuf = function(l2) {
    var bl = buf.length;
    if (l2 > bl) {
      var nbuf = new u8(Math.max(bl * 2, l2));
      nbuf.set(buf);
      buf = nbuf;
    }
  };
  var final = st.f || 0, pos = st.p || 0, bt = st.b || 0, lm = st.l, dm = st.d, lbt = st.m, dbt = st.n;
  var tbts = sl * 8;
  do {
    if (!lm) {
      final = bits(dat, pos, 1);
      var type = bits(dat, pos + 1, 3);
      pos += 3;
      if (!type) {
        var s = shft(pos) + 4, l = dat[s - 4] | dat[s - 3] << 8, t = s + l;
        if (t > sl) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + l);
        buf.set(dat.subarray(s, t), bt);
        st.b = bt += l, st.p = pos = t * 8, st.f = final;
        continue;
      } else if (type == 1)
        lm = flrm, dm = fdrm, lbt = 9, dbt = 5;
      else if (type == 2) {
        var hLit = bits(dat, pos, 31) + 257, hcLen = bits(dat, pos + 10, 15) + 4;
        var tl = hLit + bits(dat, pos + 5, 31) + 1;
        pos += 14;
        var ldt = new u8(tl);
        var clt = new u8(19);
        for (var i2 = 0; i2 < hcLen; ++i2) {
          clt[clim[i2]] = bits(dat, pos + i2 * 3, 7);
        }
        pos += hcLen * 3;
        var clb = max(clt), clbmsk = (1 << clb) - 1;
        var clm = hMap(clt, clb, 1);
        for (var i2 = 0; i2 < tl; ) {
          var r = clm[bits(dat, pos, clbmsk)];
          pos += r & 15;
          var s = r >> 4;
          if (s < 16) {
            ldt[i2++] = s;
          } else {
            var c = 0, n = 0;
            if (s == 16)
              n = 3 + bits(dat, pos, 3), pos += 2, c = ldt[i2 - 1];
            else if (s == 17)
              n = 3 + bits(dat, pos, 7), pos += 3;
            else if (s == 18)
              n = 11 + bits(dat, pos, 127), pos += 7;
            while (n--)
              ldt[i2++] = c;
          }
        }
        var lt = ldt.subarray(0, hLit), dt = ldt.subarray(hLit);
        lbt = max(lt);
        dbt = max(dt);
        lm = hMap(lt, lbt, 1);
        dm = hMap(dt, dbt, 1);
      } else
        err(1);
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
    }
    if (resize)
      cbuf(bt + 131072);
    var lms = (1 << lbt) - 1, dms = (1 << dbt) - 1;
    var lpos = pos;
    for (; ; lpos = pos) {
      var c = lm[bits16(dat, pos) & lms], sym = c >> 4;
      pos += c & 15;
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
      if (!c)
        err(2);
      if (sym < 256)
        buf[bt++] = sym;
      else if (sym == 256) {
        lpos = pos, lm = null;
        break;
      } else {
        var add = sym - 254;
        if (sym > 264) {
          var i2 = sym - 257, b = fleb[i2];
          add = bits(dat, pos, (1 << b) - 1) + fl[i2];
          pos += b;
        }
        var d = dm[bits16(dat, pos) & dms], dsym = d >> 4;
        if (!d)
          err(3);
        pos += d & 15;
        var dt = fd[dsym];
        if (dsym > 3) {
          var b = fdeb[dsym];
          dt += bits16(dat, pos) & (1 << b) - 1, pos += b;
        }
        if (pos > tbts) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + 131072);
        var end = bt + add;
        if (bt < dt) {
          var shift2 = dl - dt, dend = Math.min(dt, end);
          if (shift2 + bt < 0)
            err(3);
          for (; bt < dend; ++bt)
            buf[bt] = dict[shift2 + bt];
        }
        for (; bt < end; ++bt)
          buf[bt] = buf[bt - dt];
      }
    }
    st.l = lm, st.p = lpos, st.b = bt, st.f = final;
    if (lm)
      final = 1, st.m = lbt, st.d = dm, st.n = dbt;
  } while (!final);
  return bt != buf.length && noBuf ? slc(buf, 0, bt) : buf.subarray(0, bt);
};
var et = /* @__PURE__ */ new u8(0);
var Inflate = /* @__PURE__ */ (function() {
  function Inflate2(opts, cb) {
    if (typeof opts == "function")
      cb = opts, opts = {};
    this.ondata = cb;
    var dict = opts && opts.dictionary && opts.dictionary.subarray(-32768);
    this.s = { i: 0, b: dict ? dict.length : 0 };
    this.o = new u8(32768);
    this.p = new u8(0);
    if (dict)
      this.o.set(dict);
  }
  Inflate2.prototype.e = function(c) {
    if (!this.ondata)
      err(5);
    if (this.d)
      err(4);
    if (!this.p.length)
      this.p = c;
    else if (c.length) {
      var n = new u8(this.p.length + c.length);
      n.set(this.p), n.set(c, this.p.length), this.p = n;
    }
  };
  Inflate2.prototype.c = function(final) {
    this.s.i = +(this.d = final || false);
    var bts = this.s.b;
    var dt = inflt(this.p, this.s, this.o);
    this.ondata(slc(dt, bts, this.s.b), this.d);
    this.o = slc(dt, this.s.b - 32768), this.s.b = this.o.length;
    this.p = slc(this.p, this.s.p / 8 | 0), this.s.p &= 7;
  };
  Inflate2.prototype.push = function(chunk, final) {
    this.e(chunk), this.c(final);
  };
  return Inflate2;
})();
var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
var tds = 0;
try {
  td.decode(et, { stream: true });
  tds = 1;
} catch (e) {
}

// src/codecs/index.ts
function createRawInflate(windowBytes = defaults.inflateWindowBytes) {
  const feed = Math.max(1, Math.min(4096, Math.floor(windowBytes / 1032)));
  let input = new Uint8Array(0), pos = 0, output = new Uint8Array(0);
  let final = false, done = false;
  const stream = new Inflate((chunk, ended) => {
    output = chunk;
    done = ended;
  });
  return {
    write(bytes2) {
      requireData(pos === input.length && !final, "解压输入未消费");
      input = bytes2;
      pos = 0;
    },
    pull(max2) {
      limit(max2 > 0, "解压窗口不足");
      while (!output.length && !done && (pos < input.length || final)) {
        const end = Math.min(input.length, pos + feed);
        stream.push(input.subarray(pos, end), final && end === input.length);
        pos = end;
      }
      const result = output.subarray(0, max2);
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
    }
  };
}
function decompressPalmDoc(data, max2) {
  const out = new Uint8Array(max2);
  const len = data.length;
  let n = 0;
  for (let i2 = 0; i2 < len; ) {
    const b = data[i2++];
    if (b >= 1 && b <= 8) {
      requireData(i2 + b <= len, "PalmDOC 字面量不完整");
      limit(n + b <= max2, "PalmDOC 记录超过预算");
      for (let end = i2 + b; i2 < end; ) out[n++] = data[i2++];
    } else if (b < 128) {
      limit(n < max2, "PalmDOC 记录超过预算");
      out[n++] = b;
    } else if (b >= 192) {
      limit(n + 2 <= max2, "PalmDOC 记录超过预算");
      out[n++] = 32;
      out[n++] = b ^ 128;
    } else {
      requireData(i2 < len, "PalmDOC 引用不完整");
      const pair = b << 8 | data[i2++], distance = pair >> 3 & 2047, copy = (pair & 7) + 3;
      requireData(distance > 0 && distance <= n, "PalmDOC 引用无效");
      limit(n + copy <= max2, "PalmDOC 记录超过预算");
      for (let j = 0; j < copy; j++) {
        out[n] = out[n - distance];
        n++;
      }
    }
  }
  return n === max2 ? out : out.slice(0, n);
}
function createHuffCdicDecoder({ huff, cdic }) {
  const h = dataView(huff), fast = h.getUint32(8), slow = h.getUint32(12);
  requireData(
    utf8.decode(huff.subarray(0, 4)) === "HUFF" && fast + 1024 <= huff.length && slow + 256 <= huff.length,
    "HUFF 码表无效"
  );
  const fastTable = new Uint32Array(256);
  for (let i2 = 0; i2 < 256; i2++) fastTable[i2] = h.getUint32(fast + i2 * 4);
  const slowMin = new Uint32Array(32);
  const slowBase = new Uint32Array(32);
  for (let i2 = 0; i2 < 32; i2++) {
    slowMin[i2] = h.getUint32(slow + i2 * 8);
    slowBase[i2] = h.getUint32(slow + i2 * 8 + 4);
  }
  const dict = [];
  for (const record of cdic) {
    const v = dataView(record), base = v.getUint32(4), bits2 = v.getUint32(12);
    requireData(
      utf8.decode(record.subarray(0, 4)) === "CDIC" && bits2 <= 20,
      "CDIC 码表无效"
    );
    const count = Math.min(2 ** bits2, v.getUint32(8) - dict.length);
    limit(dict.length + count <= 1048576, "CDIC 词典过大");
    for (let i2 = 0; i2 < count; i2++) {
      const off = base + v.getUint16(base + i2 * 2), field = v.getUint16(off);
      requireData(off + 2 + (field & 32767) <= record.length, "CDIC 项不完整");
      dict.push({
        literal: !!(field & 32768),
        data: record.subarray(off + 2, off + 2 + (field & 32767))
      });
    }
  }
  return {
    decode(input, max2) {
      const out = new Uint8Array(max2);
      let written = 0, steps = 0;
      const maxSteps = max2 * 16 + 128;
      function expand(data, depth) {
        limit(depth < 48, "HUFF 递归过深");
        const totalBits = data.length * 8;
        const dlen = data.length;
        for (let bit = 0; bit < totalBits; ) {
          limit(++steps < maxSteps, "HUFF 展开次数超限");
          const byteIdx = bit >>> 3;
          const shift2 = bit & 7;
          const b0 = data[byteIdx] || 0;
          const b1 = byteIdx + 1 < dlen ? data[byteIdx + 1] : 0;
          const b2 = byteIdx + 2 < dlen ? data[byteIdx + 2] : 0;
          const b3 = byteIdx + 3 < dlen ? data[byteIdx + 3] : 0;
          const b4 = byteIdx + 4 < dlen ? data[byteIdx + 4] : 0;
          const word = ((b0 << 24 | b1 << 16 | b2 << 8 | b3) << shift2 | (shift2 ? b4 >>> 8 - shift2 : 0)) >>> 0;
          const first = fastTable[word >>> 24];
          let len = first & 31, last = first >>> 8;
          requireData(len > 0, "HUFF 码长无效");
          if (!(first & 128)) {
            while (len <= 32 && word >>> 32 - len < slowMin[len - 1]) len++;
            requireData(len <= 32, "HUFF 无匹配码字");
            last = slowBase[len - 1];
          }
          bit += len;
          if (bit > totalBits) break;
          const item = dict[last - (word >>> 32 - len)];
          requireData(item, "HUFF 词典引用无效");
          if (item.literal) {
            const ilen = item.data.length;
            limit(written + ilen <= max2, "HUFF 记录过大");
            out.set(item.data, written);
            written += ilen;
          } else expand(item.data, depth + 1);
        }
      }
      expand(input, 0);
      return written === max2 ? out : out.slice(0, written);
    }
  };
}
var defaultCodecs = {
  createRawInflate,
  decompressPalmDoc,
  createHuffCdicDecoder
};

// src/container/zip.ts
function safePath(base, relative) {
  if (/^[a-z][a-z0-9+.-]*:|^[/\\]|[\\\u0000-\u001f]/i.test(relative)) return;
  const parts = base.split("/");
  parts.pop();
  for (const part of relative.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}
function hrefPath(base, url) {
  const hash2 = url.indexOf("#");
  try {
    const path = decodeURIComponent(hash2 < 0 ? url : url.slice(0, hash2));
    const href = path ? safePath(base, path) : base;
    if (href)
      return {
        kind: "entry",
        href,
        ...hash2 < 0 ? {} : { fragment: decodeURIComponent(url.slice(hash2 + 1)) }
      };
  } catch {
  }
}
var cp437 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";
function u64(v, at) {
  const high = v.getUint32(at + 4, true);
  limit(high === 0, "ZIP64 条目超过 4 GiB");
  return v.getUint32(at, true);
}
var crcT0 = new Uint32Array(256);
var crcT1 = new Uint32Array(256);
var crcT2 = new Uint32Array(256);
var crcT3 = new Uint32Array(256);
var crcT4 = new Uint32Array(256);
var crcT5 = new Uint32Array(256);
var crcT6 = new Uint32Array(256);
var crcT7 = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 3988292384 : 0);
  crcT0[n] = c >>> 0;
}
for (let n = 0; n < 256; n++) {
  const c1 = crcT0[n] >>> 8 ^ crcT0[crcT0[n] & 255];
  const c2 = c1 >>> 8 ^ crcT0[c1 & 255];
  const c3 = c2 >>> 8 ^ crcT0[c2 & 255];
  const c4 = c3 >>> 8 ^ crcT0[c3 & 255];
  const c5 = c4 >>> 8 ^ crcT0[c4 & 255];
  const c6 = c5 >>> 8 ^ crcT0[c5 & 255];
  const c7 = c6 >>> 8 ^ crcT0[c6 & 255];
  crcT1[n] = c1 >>> 0;
  crcT2[n] = c2 >>> 0;
  crcT3[n] = c3 >>> 0;
  crcT4[n] = c4 >>> 0;
  crcT5[n] = c5 >>> 0;
  crcT6[n] = c6 >>> 0;
  crcT7[n] = c7 >>> 0;
}
function updateCrc(crc, chunk) {
  let c = crc | 0;
  const len = chunk.length;
  let i2 = 0;
  const limit8 = len - 7;
  while (i2 < limit8) {
    const lo = c ^ (chunk[i2] | chunk[i2 + 1] << 8 | chunk[i2 + 2] << 16 | chunk[i2 + 3] << 24);
    c = crcT7[lo & 255] ^ crcT6[lo >>> 8 & 255] ^ crcT5[lo >>> 16 & 255] ^ crcT4[lo >>> 24] ^ crcT3[chunk[i2 + 4]] ^ crcT2[chunk[i2 + 5]] ^ crcT1[chunk[i2 + 6]] ^ crcT0[chunk[i2 + 7]];
    i2 += 8;
  }
  while (i2 < len) c = c >>> 8 ^ crcT0[(c ^ chunk[i2++]) & 255];
  return c;
}
var Zip = class {
  constructor(reader, codecs) {
    this.reader = reader;
    this.codecs = codecs;
    this.entries = /* @__PURE__ */ new Map();
  }
  async init(signal) {
    const r = this.reader;
    requireData(r.size >= 22, "ZIP 文件尾缺失");
    let tail = await r.read(r.size - 22, 22, signal), v = dataView(tail), i2 = 0;
    if (v.getUint32(0, true) !== 101010256 || v.getUint16(20, true) !== 0) {
      const length2 = Math.min(r.size, 65557);
      tail = await r.read(r.size - length2, length2, signal);
      v = dataView(tail);
      for (i2 = length2 - 22; i2 >= 0; i2--)
        if (v.getUint32(i2, true) === 101010256 && i2 + 22 + v.getUint16(i2 + 20, true) === length2)
          break;
      requireData(i2 >= 0, "ZIP 中央目录缺失");
    }
    let count = v.getUint16(i2 + 10, true), length = v.getUint32(i2 + 12, true), offset = v.getUint32(i2 + 16, true);
    requireData(
      v.getUint16(i2 + 4, true) === 0 && v.getUint16(i2 + 6, true) === 0,
      "不支持多卷 ZIP"
    );
    if (count === 65535 || length === 4294967295 || offset === 4294967295) {
      const locator2 = dataView(
        await r.read(r.size - tail.length + i2 - 20, 20, signal)
      );
      requireData(
        locator2.getUint32(0, true) === 117853008,
        "ZIP64 定位器无效"
      );
      const record = dataView(await r.read(u64(locator2, 8), 56, signal));
      requireData(record.getUint32(0, true) === 101075792, "ZIP64 目录无效");
      count = u64(record, 32);
      length = u64(record, 40);
      offset = u64(record, 48);
    }
    limit(count <= 2e4 && length <= 16 * MiB, "ZIP 目录超过预算");
    const raw = await r.read(offset, length, signal);
    v = dataView(raw);
    i2 = 0;
    for (let n = 0; n < count; n++) {
      requireData(
        i2 + 46 <= length && v.getUint32(i2, true) === 33639248,
        "ZIP 条目头无效"
      );
      const flags = v.getUint16(i2 + 8, true), nameLen = v.getUint16(i2 + 28, true), extra = i2 + 46 + nameLen;
      const end = extra + v.getUint16(i2 + 30, true), next = end + v.getUint16(i2 + 32, true);
      requireData(next <= length, "ZIP 条目不完整");
      const nameBytes = raw.subarray(i2 + 46, extra);
      let name = utf8.decode(nameBytes);
      if (!(flags & 2048) && name.includes("�"))
        name = Array.from(
          nameBytes,
          (b) => b < 128 ? String.fromCharCode(b) : cp437[b - 128]
        ).join("");
      const entry = {
        name,
        size: v.getUint32(i2 + 24, true),
        compressed: v.getUint32(i2 + 20, true),
        offset: v.getUint32(i2 + 42, true),
        method: v.getUint16(i2 + 10, true),
        flags,
        crc: v.getUint32(i2 + 16, true)
      };
      for (let j = extra; j + 4 <= end; ) {
        const tag = v.getUint16(j, true), size = v.getUint16(j + 2, true);
        j += 4;
        requireData(j + size <= end, "ZIP 扩展字段不完整");
        if (tag === 1) {
          let pos = j;
          for (const key of ["size", "compressed", "offset"])
            if (entry[key] === 4294967295) {
              requireData(pos + 8 <= j + size, "ZIP64 尺寸缺失");
              entry[key] = u64(v, pos);
              pos += 8;
            }
        } else if (tag === 28789 && size >= 5)
          entry.name = utf8.decode(raw.subarray(j + 5, j + size));
        j += size;
      }
      if (safePath("", entry.name) === entry.name)
        this.entries.set(entry.name, entry);
      i2 = next;
    }
    return this;
  }
  async *stream(name, signal) {
    const entry = this.entries.get(name);
    requireData(entry, "ZIP 缺少条目 " + name);
    if (entry.flags & 1) throw new EbookError("drm", "ZIP 条目已加密");
    requireData(
      entry.method === 0 || entry.method === 8,
      "不支持的 ZIP 压缩方式"
    );
    limit(
      entry.size <= 192 * MiB && entry.size <= Math.max(MiB, entry.compressed * 1100),
      "ZIP 条目解压超限"
    );
    const local = dataView(await this.reader.read(entry.offset, 30, signal));
    requireData(local.getUint32(0, true) === 67324752, "ZIP 本地文件头无效");
    let pos = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    const stop = pos + entry.compressed, budget = this.reader.budgets.inflateWindowBytes, window2 = Math.min(32 * KiB, budget);
    limit(window2 >= 1, "解压窗口不足");
    const inflater = entry.method === 8 ? this.codecs.createRawInflate(budget) : void 0;
    let produced = 0, crc = -1;
    const account = (chunk) => {
      check(signal);
      produced += chunk.length;
      requireData(produced <= entry.size, "ZIP 声明尺寸错误");
      crc = updateCrc(crc, chunk);
      return chunk;
    };
    try {
      while (pos < stop) {
        check(signal);
        const part = await this.reader.read(
          pos,
          Math.min(window2, stop - pos),
          signal
        );
        pos += part.length;
        if (!inflater) {
          yield account(part);
          continue;
        }
        inflater.write(part);
        for (let out = inflater.pull(window2); out.length; out = inflater.pull(window2))
          yield account(out);
      }
      if (inflater) {
        inflater.finish();
        while (!inflater.ended) {
          const out = inflater.pull(window2);
          if (out.length) yield account(out);
          else requireData(inflater.ended, "ZIP 数据流不完整");
        }
      }
      requireData(
        produced === entry.size && ~crc >>> 0 === entry.crc,
        "ZIP 条目校验失败"
      );
    } finally {
      inflater?.dispose();
    }
  }
  async bytes(name, max2, signal) {
    const item = this.entries.get(name);
    requireData(item, "找不到书内资源 " + name);
    limit(
      item.size <= max2 && item.compressed <= max2,
      "条目超过读取预算 " + name
    );
    let out;
    let offset = 0;
    for await (const part of this.stream(name, signal)) {
      out ??= new Uint8Array(item.size);
      out.set(part, offset);
      offset += part.length;
    }
    return out ?? new Uint8Array();
  }
};

// src/container/pdb.ts
var Pdb = class {
  constructor(reader) {
    this.reader = reader;
    this.offsets = [];
  }
  async init(s) {
    const header = await this.reader.read(0, 78, s);
    requireData(
      utf8.decode(header.subarray(60, 68)) === "BOOKMOBI",
      "PDB 类型错误"
    );
    const count = dataView(header).getUint16(76), v = dataView(await this.reader.read(78, count * 8, s));
    requireData(count > 1, "MOBI 缺少记录");
    for (let i2 = 0; i2 < count; i2++) {
      const p = v.getUint32(i2 * 8);
      requireData(
        p >= 78 + count * 8 && p <= this.reader.size && (!i2 || p >= this.offsets[i2 - 1]),
        "PDB 记录范围不正确"
      );
      this.offsets.push(p);
    }
    this.offsets.push(this.reader.size);
    return this;
  }
  record(id, max2, s, readThrough) {
    requireData(
      Number.isInteger(id) && id >= 0 && id + 1 < this.offsets.length,
      "PDB 记录号无效"
    );
    const start = this.offsets[id], len = this.offsets[id + 1] - start;
    limit(len <= max2, "PDB 记录超出预算");
    if (readThrough === void 0) return this.reader.read(start, len, s);
    const end = this.offsets[readThrough + 1] ?? start;
    return this.reader.read(start, len, s, Math.min(64 * KiB, end - start));
  }
};
async function mobiIndex(load, first) {
  const head = await load(first), v = dataView(head), tag = v.getUint32(4), parts = v.getUint32(24);
  requireData(
    utf8.decode(head.subarray(0, 4)) === "INDX" && utf8.decode(head.subarray(tag, tag + 4)) === "TAGX",
    "KF8 索引头错误"
  );
  const end = tag + v.getUint32(tag + 4), controls = v.getUint32(tag + 8);
  requireData(end <= head.length && controls <= 64, "KF8 标签表错误");
  const out = [];
  for (let i2 = 0; i2 < parts; i2++) {
    const raw = await load(first + i2 + 1), d = dataView(raw), idxt = d.getUint32(20), n = d.getUint32(24);
    limit(n + out.length <= 1e5, "KF8 索引项过多");
    for (let j = 0; j < n; j++) {
      let vint2 = function() {
        let val = 0;
        for (let k = 0; k < 5; k++) {
          requireData(pos < raw.length, "KF8 整数不完整");
          const b = raw[pos++];
          val = val * 128 + (b & 127);
          if (b & 128) return val;
        }
        throw new Error("KF8 整数溢出");
      };
      var vint = vint2;
      const p = d.getUint16(idxt + 4 + j * 2), name = utf8.decode(raw.subarray(p + 1, p + 1 + raw[p])), base = p + 1 + raw[p];
      let pos = base + controls, c = 0;
      const fields = [];
      for (let t = tag + 12; t + 4 <= end; t += 4) {
        const [id, multiple, mask, next] = head.subarray(t, t + 4);
        if (next) {
          c++;
          continue;
        }
        if (!mask) continue;
        const val = raw[base + c] & mask, low = mask & -mask;
        const variable = val === mask && mask !== low;
        fields.push({
          id,
          count: variable ? 0 : val / low * multiple,
          bytes: variable ? vint2() : 0
        });
      }
      const tags = /* @__PURE__ */ Object.create(null);
      for (const f of fields) {
        const vals = [], stop = pos + f.bytes;
        for (let k = 0; k < f.count || pos < stop; k++) vals.push(vint2());
        tags[f.id] = vals;
      }
      out.push({ name, tags });
    }
  }
  const labels = /* @__PURE__ */ new Map(), encoding = v.getUint32(28) === 1252 ? "windows-1252" : "utf-8", decoder = new TextDecoder(encoding);
  const count = v.getUint32(52);
  limit(count <= 256, "CNCX 字符串表过大");
  for (let i2 = 0; i2 < count; i2++) {
    const raw = await load(first + parts + 1 + i2);
    for (let pos = 0; pos < raw.length; ) {
      const key = i2 * 65536 + pos;
      let size = 0, ended = false;
      for (let k = 0; k < 5 && pos < raw.length; k++) {
        const b = raw[pos++];
        size = size * 128 + (b & 127);
        if (b & 128) {
          ended = true;
          break;
        }
      }
      if (!ended && !size && pos === raw.length) break;
      requireData(ended && pos + size <= raw.length, "CNCX 字符串不完整");
      labels.set(key, decoder.decode(raw.subarray(pos, pos + size)));
      pos += size;
    }
  }
  return { rows: out, labels };
}

// src/markup/xml.ts
var entities = (s) => s.replace(
  /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
  (full, key) => {
    if (key[0] === "#") {
      const n = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return n > 0 && n <= 1114111 && !(n >= 55296 && n <= 57343) ? String.fromCodePoint(n) : "�";
    }
    return {
      amp: "&",
      lt: "<",
      gt: ">",
      quot: '"',
      apos: "'",
      nbsp: " "
    }[key] || full;
  }
);
var voids = new Set(
  "img image br hr meta link input area col source wbr mbp:pagebreak".split(" ")
);
var Lexer = class {
  constructor(offset = 0, byteLength = (s) => bytes.encode(s).length, htmlVoids = true, captureRawText = false) {
    this.offset = offset;
    this.byteLength = byteLength;
    this.htmlVoids = htmlVoids;
    this.captureRawText = captureRawText;
    this.rest = "";
  }
  *write(text, final = false) {
    this.rest += text;
    let cursor = 0;
    while (cursor < this.rest.length) {
      const s = this.rest, start = cursor;
      let end, kind = "text", skip = false, name = "", empty = false;
      const attrs = /* @__PURE__ */ Object.create(null);
      if (s[start] !== "<") {
        const tag = s.indexOf("<", start);
        end = tag < 0 ? s.length : tag;
        if (end - start > 2048) {
          end = start + 2048;
          if (s.charCodeAt(end - 1) >= 55296 && s.charCodeAt(end - 1) <= 56319)
            end--;
          const amp = s.lastIndexOf("&", end - 1);
          if (amp > start && end - amp < 16) {
            const semi = s.indexOf(";", amp);
            if (semi >= end || semi < 0 && !final && tag < 0) end = amp;
          }
        } else if (!final && tag < 0) break;
      } else if (s.startsWith("<!--", start) || s.startsWith("<![CDATA[", start)) {
        const comment = s.startsWith("<!--", start), terminator = comment ? "-->" : "]]>";
        const found = s.indexOf(terminator, start + 4);
        if (found < 0 && !final) break;
        end = found < 0 ? s.length : found + 3;
        skip = comment;
      } else {
        let quote = "", j = start + 1;
        for (; j < s.length; j++) {
          const c = s[j];
          if (quote) {
            if (c === quote) quote = "";
          } else if (c === '"' || c === "'") quote = c;
          else if (c === ">") break;
        }
        if (j === s.length && !final) break;
        end = Math.min(j + 1, s.length);
        const inside = s.slice(start + 1, j), match = /^(\/?)\s*([a-zA-Z][\w:.-]*)/.exec(inside);
        if (match) {
          name = match[2].toLowerCase();
          kind = match[1] ? "end" : "start";
          empty = /\/\s*$/.test(inside) || this.htmlVoids && voids.has(name);
          const attr = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
          attr.lastIndex = match[0].length;
          let a;
          while (a = attr.exec(inside))
            attrs[a[1].toLowerCase()] = entities(a[2] ?? a[3] ?? a[4] ?? "");
        } else skip = /^[!?]/.test(inside);
      }
      const raw = s.slice(start, end), offset = this.offset;
      this.offset += this.byteLength(raw);
      cursor = end;
      if (!skip)
        yield {
          kind,
          name,
          attrs,
          value: kind === "text" ? raw.startsWith("<![CDATA[") ? raw.slice(9, -3) : entities(raw) : "",
          rawText: this.captureRawText && kind === "text" ? raw : void 0,
          offset,
          end: this.offset,
          empty
        };
    }
    this.rest = this.rest.slice(cursor);
    limit(this.rest.length <= 256 * 1024, "标记长度超过预算");
  }
};
function xml(text) {
  const root = { name: "", attrs: {}, children: [], value: "" }, stack = [root];
  for (const t of new Lexer(0, void 0, false).write(text, true)) {
    const parent = stack[stack.length - 1];
    if (t.kind === "text") parent.value += t.value;
    else if (t.kind === "start") {
      const node = {
        name: t.name.split(":").pop(),
        attrs: t.attrs,
        children: [],
        value: ""
      };
      parent.children.push(node);
      if (!t.empty) stack.push(node);
      limit(stack.length <= 128, "XML 嵌套过深");
    } else {
      const name = t.name.split(":").pop();
      for (let i2 = stack.length - 1; i2 > 0; i2--)
        if (stack[i2].name === name) {
          stack.length = i2;
          break;
        }
    }
  }
  return root;
}
function nodes(tree, name) {
  const result = [];
  function scan(n) {
    if (n.name === name) result.push(n);
    n.children.forEach(scan);
  }
  scan(tree);
  return result;
}
var label = (n) => n ? (n.value + n.children.map(label).join("")).trim() : "";

// src/markup/printed-pages.ts
function plainParagraph(t) {
  return t?.kind === "start" && t.name === "p" && !t.empty && Object.keys(t.attrs).every((key) => key === "class");
}
function pageContinuation(left, text, following, chapterIds) {
  const i2 = following[0]?.kind === "text" && /^[\t\n\r ]*$/.test(following[0].value) ? 1 : 0;
  const p = following[i2], anchor = following[i2 + 1], close = following[i2 + 2], next = following[i2 + 3];
  if (!plainParagraph(p) || p.attrs.class !== left.attrs.class) return;
  if (anchor?.kind !== "start" || anchor.name !== "a" || anchor.empty || Object.keys(anchor.attrs).length !== 1 || !/^p\d+$/.test(anchor.attrs.id) || chapterIds.has(anchor.attrs.id) || close?.kind !== "end" || close.name !== "a" || next?.kind !== "text")
    return;
  const before = text.trim();
  if (before.length < 40) return;
  if (/[a-zA-Z,-]$/.test(before) && /^[a-z]/.test(next.value) || /\b(?:of|and)$/i.test(before) && /^[A-Z]/.test(next.value))
    return { paragraph: p, skip: i2 + 1, space: !/[-\s]$/.test(text) };
}

// src/markup/content.ts
var blocks2 = new Set(
  "p h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd table thead tbody tfoot tr th td pre figure figcaption hr aside div section".split(
    " "
  )
);
var inline = new Set(
  "a em strong i b u s sub sup small code br ruby rt rp img span col colgroup".split(
    " "
  )
);
var vector = new Set(
  "svg g path rect circle ellipse line polyline polygon text tspan image math mrow mi mn mo mtext msqrt mfrac msup msub msubsup mtable mtr mtd munderover mover munder".split(
    " "
  )
);
var banned = new Set(
  "head script style iframe frame object embed form input button textarea select audio video foreignobject template noscript".split(
    " "
  )
);
var fixedProperties = /^(?:position|(?:min-|max-)?(?:width|height)|top|right|bottom|left|display|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|color|background(?:-color|-image|-size|-position|-repeat)?|font(?:-family|-size|-weight|-style)?|src|line-height|letter-spacing|text-align|text-indent|white-space|writing-mode|direction|vertical-align|transform(?:-origin)?|opacity|overflow|z-index|border(?:-[a-z]+)?)$/;
function cleanCss(css, base, resource, refs) {
  const rules = [];
  for (const match of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim();
    if (selector !== "@font-face" && !/^[\w.#,\s>:+*~-]+$/.test(selector))
      continue;
    const declarations = [];
    for (const decl of match[2].split(";")) {
      const colon = decl.indexOf(":"), key = decl.slice(0, colon).trim().toLowerCase();
      let value = decl.slice(colon + 1).trim();
      if (!fixedProperties.test(key) || // oxlint-disable-next-line no-control-regex
      /[\\@<>{}\u0000-\u001f]|(?:expression|image-set|var|attr|image|paint)\s*\(/i.test(
        value
      ))
        continue;
      let valid = true;
      value = value.replace(
        /url\(\s*(['"]?)([^()'"]+)\1\s*\)/gi,
        (_, _q, url) => {
          const href = hrefPath(base, url.trim()), ref = href && resource(href.href);
          if (!ref) {
            valid = false;
            return "";
          }
          refs.set(ref.id, ref);
          return 'url("hb-res://' + encodeURIComponent(ref.id) + '")';
        }
      );
      if (valid && !/url\s*\(/i.test(value.replace(/url\("hb-res:\/\/[^"]+"\)/g, "")))
        declarations.push(key + ":" + value);
    }
    if (declarations.length)
      rules.push(selector + "{" + declarations.join(";") + "}");
  }
  return rules.join("\n");
}
function windowText(token, start, end, singleByte) {
  const raw = token.rawText;
  const cdata = raw.startsWith("<![CDATA[");
  const content = cdata ? raw.slice(9, -3) : raw;
  let offset = token.offset + (cdata ? 9 : 0), first = -1, last = 0;
  for (let i2 = 0; i2 < content.length && offset < end; ) {
    const code = content.codePointAt(i2);
    const entity = !cdata && code === 38 && /^&(?:#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/i.exec(
      content.slice(i2, i2 + 32)
    );
    const length = entity ? entity[0].length : code > 65535 ? 2 : 1;
    if (offset >= start) {
      if (first === -1) first = i2;
      last = i2 + length;
    }
    offset += entity || singleByte ? length : code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    i2 += length;
  }
  const value = first < 0 ? "" : content.slice(first, last);
  return cdata ? value : entities(value);
}
async function* markupParts(options) {
  const { unit, base, resource, fixed } = options;
  const window2 = options.textWindow;
  const decoder = new TextDecoder(options.encoding || "utf-8", {
    ignoreBOM: true
  });
  const initial = options.start ?? offsetOf(unit.start);
  const lexer = new Lexer(initial, options.byteLength, true, !!window2);
  const point = (offset) => unit.start.kind === "entry" ? { kind: "entry", href: unit.start.href, offset } : { kind: "text", offset };
  const stack = [];
  let suppressed = [], html = "", start = initial, end = initial, count = 0, hasContent = false, yielded = false;
  let text = [], refs = /* @__PURE__ */ new Map(), anchors = /* @__PURE__ */ Object.create(null);
  let diagnostics = [], continued = false, lang = options.lang, dir = options.dir;
  const attr = (key, val) => " " + key + '="' + escaped(val) + '"';
  function flush() {
    const closed = html + stack.slice().reverse().map((n) => "</" + n.name + ">").join("");
    const content = fixed ? {
      kind: "fixed-html",
      html: closed,
      css: fixed.styles.map((s) => cleanCss(s.css, s.base, resource, refs)).join("\n"),
      viewport: { width: fixed.width, height: fixed.height },
      resources: Array.from(refs.values()),
      diagnostics
    } : {
      kind: "flow",
      span: { start: point(start), end: point(end) },
      html: closed,
      lang,
      dir,
      resources: Array.from(refs.values()),
      diagnostics
    };
    const part = {
      start: point(start),
      end: point(end),
      content,
      text: {
        blocks: text.filter((b) => b.text.trim()),
        ...continued && text[0].text.trim() && { continued: true }
      },
      anchors
    };
    const last = text[text.length - 1];
    continued = false;
    text = [];
    refs = /* @__PURE__ */ new Map();
    anchors = /* @__PURE__ */ Object.create(null);
    diagnostics = [];
    for (const el of stack) {
      if (!fixed && el.name === "p" && !el.open.includes(" data-hb-continued")) {
        el.open = el.open.replace("<p", '<p data-hb-continued=""');
      }
      el.open = el.open.replace(/ data-hb-id="[^"]*"/, "");
      if (el.block !== void 0) {
        el.continued ||= el.name === "p" && last?.offset === el.block && !!last.text.trim();
        el.block = end;
        el.open = el.open.replace(/data-hb-o="\d+"/, 'data-hb-o="' + end + '"');
      }
    }
    html = stack.map((n) => n.open).join("");
    count = 0;
    start = end;
    hasContent = false;
    yielded = true;
    return part;
  }
  let chapterIds;
  function* consume(t, inlineContinuation = false) {
    if (suppressed.length) {
      if (options.epubChapters && suppressed.length === 1 && suppressed[0] === "head" && t.name === "meta" && t.attrs.name === "generator" && /^pdftohtml\b/i.test(t.attrs.content) && !chapterIds) {
        chapterIds = /* @__PURE__ */ new Set();
        for (const { start: start2 } of options.epubChapters)
          if (start2.kind === "entry" && start2.href === base && start2.fragment)
            chapterIds.add(start2.fragment);
      }
      if (t.kind === "end" && t.name === suppressed[suppressed.length - 1])
        suppressed.pop();
      else if (t.kind === "start" && banned.has(t.name) && !t.empty)
        suppressed.push(t.name);
      limit(suppressed.length < 128, "HTML 嵌套过深");
      end = t.end;
      return;
    }
    if (t.kind === "start" && banned.has(t.name)) {
      if (!t.empty) suppressed.push(t.name);
      end = t.end;
      return;
    }
    if (!fixed && hasContent && (count >= 12e3 || html.length >= 48e3 || t.name === "mbp:pagebreak")) {
      end = t.offset;
      yield flush();
    }
    end = t.end;
    if (t.kind === "text") {
      if (!t.value) return;
      html += escaped(t.value);
      count += t.value.length;
      hasContent = true;
      const current = stack.slice().reverse().find((n) => n.block !== void 0);
      const offset = current?.block ?? start;
      const previous = text[text.length - 1];
      if (!previous && current?.continued) continued = true;
      if (previous?.offset === offset) previous.text += t.value;
      else
        text.push({
          offset,
          text: t.value,
          headingLevel: current && /^h[1-6]$/.test(current.name) ? Number(current.name[1]) : void 0
        });
      return;
    }
    if (t.kind === "start" && (t.name === "html" || t.name === "body")) {
      lang = t.attrs.lang || t.attrs["xml:lang"] || lang;
      if (/^(rtl|ltr)$/.test(t.attrs.dir)) dir = t.attrs.dir;
    }
    let name = t.name;
    if (name === "mbp:pagebreak") name = "hr";
    if (name === "a" && stack.some((n) => n.name === "svg")) name = "g";
    if (!blocks2.has(name) && !inline.has(name) && !vector.has(name) && !(name === "title" && stack.some((n) => n.name === "svg")))
      return;
    if (t.kind === "end") {
      let i2 = stack.length - 1;
      while (i2 >= 0 && stack[i2].name !== name) i2--;
      if (i2 >= 0) {
        while (stack.length > i2) html += "</" + stack.pop().name + ">";
      }
      return;
    }
    const a = t.attrs, attributes = [], block = blocks2.has(name) || inlineContinuation ? t.offset : void 0;
    if (inlineContinuation)
      text.push({ offset: t.offset, text: "", continued: true });
    if (block !== void 0) attributes.push(attr("data-hb-o", String(block)));
    if (a.id || a.name && name === "a") {
      const id = a.id || a.name;
      anchors[id] = t.offset;
      attributes.push(attr("data-hb-id", id));
    }
    for (const key of ["lang", "dir", "alt", "colspan", "rowspan"])
      if (a[key]) attributes.push(attr(key, a[key]));
    if (name === "img" || name === "image" || name === "svg") {
      for (const key of ["aria-label", "title"])
        if (a[key]) attributes.push(attr(key, a[key]));
    }
    if (a["xml:lang"] && !a.lang) attributes.push(attr("lang", a["xml:lang"]));
    if (/^(center|right)$/.test(a.align || ""))
      attributes.push(attr("data-hb-align", a.align));
    if (/^(footnote|noteref|pagebreak)$/.test(a["epub:type"] || ""))
      attributes.push(attr("data-hb-role", a["epub:type"]));
    if (t.name === "a") {
      const href = a.href || a["xlink:href"];
      const filepos = a.filepos && /^\d+$/.test(a.filepos) && options.link?.("filepos:" + a.filepos);
      if (filepos) attributes.push(attr("data-hb-href", filepos.href));
      else if (href && /^(https?:\/\/|mailto:)/i.test(href) && // oxlint-disable-next-line no-control-regex
      !/[\u0000-\u001f]/.test(href))
        attributes.push(attr("data-hb-ext", href));
      else if (href) {
        const h = options.link?.(href) || hrefPath(base, href);
        if (h)
          attributes.push(
            attr("data-hb-href", h.href + (h.fragment ? "#" + h.fragment : ""))
          );
      }
    }
    if (name === "img" || name === "image") {
      const src = a.src || a["xlink:href"] || a.href || (a.recindex ? "resource-" + Number(a.recindex) : "");
      const h = /^kindle:embed:[\da-v]+/i.exec(src);
      const path = h ? "resource-" + parseInt(h[0].slice(13), 32) : hrefPath(base, src)?.href;
      const ref = path ? resource(path) : void 0;
      if (ref) {
        attributes.push(attr("data-hb-res", ref.id));
        refs.set(ref.id, ref);
      } else
        diagnostics.push({
          severity: "warning",
          code: "missing-image",
          message: "图片缺失或地址不可用",
          target: src
        });
      for (const [key, out] of [
        ["width", "data-hb-w"],
        ["height", "data-hb-h"]
      ])
        if (/^\d+$/.test(a[key])) attributes.push(attr(out, a[key]));
    }
    if (vector.has(name))
      for (const k of [
        "viewbox",
        "d",
        "x",
        "y",
        "x1",
        "x2",
        "y1",
        "y2",
        "cx",
        "cy",
        "r",
        "rx",
        "ry",
        "width",
        "height",
        "points",
        "fill",
        "stroke",
        "stroke-width",
        "transform"
      ]) {
        if (a[k] && /^[\w\s.,#%()+-]+$/.test(a[k]) && !/url/i.test(a[k]))
          attributes.push(attr(k === "viewbox" ? "viewBox" : k, a[k]));
      }
    if (fixed) {
      if (a.class) attributes.push(attr("class", a.class));
      if (a.id) attributes.push(attr("id", a.id));
      if (a.style) {
        const rule = cleanCss("x{" + a.style + "}", base, resource, refs);
        if (rule) attributes.push(attr("style", rule.slice(2, -1)));
      }
    }
    const open = "<" + name + attributes.join("") + ">";
    html += open;
    hasContent = true;
    if (!t.empty) {
      stack.push({ name, open, block, continued: inlineContinuation });
      limit(stack.length <= 128, "HTML 嵌套过深");
    } else if (!["img", "br", "hr", "col"].includes(name))
      html += "</" + name + ">";
  }
  const pending = [];
  let plain;
  function* pdfParagraphs2(token) {
    if (token) pending.push(token);
    while (pending.length && (!token || pending.length >= 6)) {
      const t = pending.shift();
      if (t.kind === "end" && t.name === "p" && plain) {
        const prev = text[text.length - 1];
        const join = prev?.offset === plain.offset && pageContinuation(plain, prev.text, pending, chapterIds);
        if (join) {
          if (join.space) {
            html += " ";
            prev.text += " ";
            count++;
          }
          pending.splice(0, join.skip);
          plain = void 0;
          yield* consume({ ...join.paragraph, name: "span" }, true);
          continue;
        }
      }
      if (t.kind !== "text")
        plain = !stack.length && !suppressed.length && /^(en|eng)(?:[-_]|$)/i.test(lang || "") && plainParagraph(t) ? t : void 0;
      yield* consume(t);
    }
  }
  let inside = !window2;
  function beginWindow() {
    if (inside || !window2) return;
    end = window2.start;
    flush();
    yielded = false;
    inside = true;
  }
  function* accept(token) {
    if (!window2) {
      if (chapterIds) yield* pdfParagraphs2(token);
      else yield* consume(token);
      return;
    }
    if (token.offset < window2.start) {
      const split = token.kind === "text" && token.end > window2.start;
      const previous = split ? {
        ...token,
        end: window2.start,
        value: windowText(
          token,
          token.offset,
          window2.start,
          options.encoding === "windows-1252"
        )
      } : token;
      for (const _ of consume(previous)) {
      }
      if (!split) return;
    }
    beginWindow();
    if (token.offset >= window2.end) return;
    if (token.kind === "text" && (token.offset < window2.start || token.end > window2.end))
      token = {
        ...token,
        value: windowText(
          token,
          window2.start,
          window2.end,
          options.encoding === "windows-1252"
        )
      };
    yield* consume(token);
  }
  let exhausted = true;
  chunks: for await (const chunk of options.input) {
    check(options.signal);
    for (const t of lexer.write(decoder.decode(chunk, { stream: true }))) {
      yield* accept(t);
      if (window2 && t.end >= window2.end) {
        exhausted = false;
        break chunks;
      }
    }
    if (fixed) limit(html.length <= 4 * 1024 * 1024, "固定版式页面超过预算");
  }
  if (exhausted)
    for (const t of lexer.write(decoder.decode(), true)) yield* accept(t);
  if (chapterIds) yield* pdfParagraphs2();
  beginWindow();
  if (window2) end = window2.end;
  if (hasContent || !yielded) yield flush();
}

// src/formats/image.ts
function safeSvg(raw, maxPixels) {
  const tags = new Set(
    "svg g path defs symbol use rect circle ellipse line polyline polygon text tspan title desc lineargradient radialgradient stop clippath".split(
      " "
    )
  );
  const names = {
    lineargradient: "linearGradient",
    radialgradient: "radialGradient",
    clippath: "clipPath",
    viewbox: "viewBox",
    preserveaspectratio: "preserveAspectRatio",
    gradientunits: "gradientUnits",
    gradienttransform: "gradientTransform"
  };
  const attrs = new Set(
    "id viewbox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin opacity transform preserveaspectratio gradientunits gradienttransform offset stop-color stop-opacity clip-path href xlink:href".split(
      " "
    )
  );
  const stack = [];
  let out = "", skip = 0, width = 300, height = 150, root = false;
  for (const t of new Lexer(0, void 0, false).write(
    utf8.decode(raw),
    true
  )) {
    if (skip) {
      if (t.kind === "start" && !t.empty) skip++;
      if (t.kind === "end") skip--;
      continue;
    }
    if (t.kind === "text") {
      if (stack.length) out += escaped(t.value);
      continue;
    }
    if (!tags.has(t.name)) {
      if (t.kind === "start" && !t.empty) skip = 1;
      continue;
    }
    const tag = names[t.name] || t.name;
    if (t.kind === "end") {
      const i2 = stack.lastIndexOf(tag);
      if (i2 >= 0) while (stack.length > i2) out += "</" + stack.pop() + ">";
      continue;
    }
    if (!root) {
      if (tag !== "svg") continue;
      root = true;
      const box = (t.attrs.viewbox || "").split(/[ ,]+/).map(Number);
      width = parseFloat(t.attrs.width) || box[2] || 300;
      height = parseFloat(t.attrs.height) || box[3] || 150;
      limit(
        width > 0 && height > 0 && width * height <= maxPixels,
        "SVG 超过解码像素上限"
      );
    }
    if (!stack.length && tag !== "svg") continue;
    out += "<" + tag + (tag === "svg" ? ' xmlns="http://www.w3.org/2000/svg"' : "");
    for (const [k, v] of Object.entries(t.attrs)) {
      if (!attrs.has(k) || /[\\<>]/.test(v)) continue;
      if ((k === "href" || k === "xlink:href") && !/^#[\w.-]+$/.test(v))
        continue;
      if (/url\s*\(/i.test(v) && !/^url\(#[\w.-]+\)$/.test(v)) continue;
      out += " " + (k === "xlink:href" ? "href" : names[k] || k) + '="' + escaped(v) + '"';
    }
    out += ">";
    if (t.empty) out += "</" + tag + ">";
    else {
      stack.push(tag);
      limit(stack.length < 128, "SVG 嵌套过深");
    }
  }
  while (stack.length) out += "</" + stack.pop() + ">";
  return {
    bytes: bytes.encode(out),
    mediaType: "image/svg+xml",
    width,
    height
  };
}
function imageInfo(data, type, maxPixels) {
  const v = dataView(data);
  let width = 0, height = 0;
  if (type === "image/svg+xml") return safeSvg(data, maxPixels);
  if (data.length >= 26 && v.getUint16(0) === 16973) {
    type = "image/bmp";
    width = v.getInt32(18, true);
    height = Math.abs(v.getInt32(22, true));
  } else if (data.length >= 24 && v.getUint32(0) === 2303741511) {
    type = "image/png";
    width = v.getUint32(16);
    height = v.getUint32(20);
  } else if (data.length >= 10 && v.getUint16(0) === 18249) {
    type = "image/gif";
    width = v.getUint16(6, true);
    height = v.getUint16(8, true);
  } else if (data.length >= 4 && v.getUint16(0) === 65496) {
    type = "image/jpeg";
    let i2 = 2;
    while (i2 + 8 < data.length && data[i2] === 255) {
      const marker2 = data[++i2];
      i2++;
      if (marker2 === 255 || marker2 === 216) {
        i2--;
        continue;
      }
      if (marker2 === 218 || marker2 === 217) break;
      if (marker2 >= 192 && marker2 <= 207 && ![196, 200, 204].includes(marker2)) {
        height = v.getUint16(i2 + 3);
        width = v.getUint16(i2 + 5);
        break;
      }
      const length = v.getUint16(i2);
      if (length < 2) break;
      i2 += length;
    }
  } else if (data.length >= 30 && v.getUint32(8) === 1464156752) {
    type = "image/webp";
    const kind = v.getUint32(12);
    if (kind === 1448097880) {
      width = 1 + (v.getUint32(24, true) & 16777215);
      height = 1 + (data[27] | data[28] << 8 | data[29] << 16);
    }
    if (kind === 1448097824) {
      width = v.getUint16(26, true) & 16383;
      height = v.getUint16(28, true) & 16383;
    }
    if (kind === 1448097868) {
      const n = v.getUint32(21, true);
      width = 1 + (n & 16383);
      height = 1 + (n >>> 14 & 16383);
    }
  }
  if (type.startsWith("image/") && type !== "image/svg+xml")
    limit(
      width > 0 && height > 0 && width * height <= maxPixels,
      "图片尺寸未知或超过解码像素上限"
    );
  return { bytes: data, mediaType: type, ...width ? { width, height } : {} };
}

// src/formats/epub.ts
function navigation(root, base, ncx) {
  let sequence = 0;
  function list(parent) {
    const out = [];
    for (const item of parent.children.filter(
      (n) => n.name === (ncx ? "navpoint" : "li")
    )) {
      const link = ncx ? item.children.find((n) => n.name === "content") : item.children.find((n) => n.name === "a");
      const children = list(
        ncx ? item : item.children.find((n) => n.name === "ol") || {
          ...item,
          children: []
        }
      );
      const target = link && hrefPath(base, ncx ? link.attrs.src || "" : link.attrs.href || "");
      const title = label(
        ncx ? item.children.find((n) => n.name === "navlabel") : link || item.children.find((n) => n.name === "span")
      );
      if (target || children.length)
        out.push({
          id: "nav-" + sequence++,
          label: title,
          target: target || children[0].target,
          children
        });
    }
    return out;
  }
  return list(root);
}
async function openEpub(zip, fileName, signal) {
  const readXml = async (name, s) => xml(utf8.decode(await zip.bytes(name, 4 * MiB, s)));
  const container = await readXml("META-INF/container.xml", signal);
  const opf = nodes(container, "rootfile")[0]?.attrs["full-path"];
  requireData(opf, "EPUB 缺少包描述");
  const tree = await readXml(opf, signal), metadata = nodes(tree, "metadata")[0] || tree, values = (name) => nodes(metadata, name).map(label).filter(Boolean);
  const metas = nodes(metadata, "meta"), property = (name) => label(metas.find((n) => n.attrs.property === name));
  const items = nodes(tree, "manifest")[0]?.children.filter((n) => n.name === "item").map((n) => ({
    id: n.attrs.id,
    path: hrefPath(opf, n.attrs.href)?.href || "",
    type: n.attrs["media-type"] || "",
    properties: (n.attrs.properties || "").split(/\s+/)
  })) || [];
  const byId = new Map(items.map((i2) => [i2.id, i2])), paths = new Map(items.map((i2) => [i2.path, i2]));
  const coverId = metas.find((n) => n.attrs.name === "cover")?.attrs.content;
  const cover2 = items.find((i2) => i2.properties.includes("cover-image")) || byId.get(coverId || "");
  const ids = nodes(metadata, "identifier"), unique = nodes(tree, "package")[0]?.attrs["unique-identifier"];
  const bookId = label(ids.find((i2) => i2.attrs.id === unique) || ids[0]);
  const encryption = /* @__PURE__ */ new Map();
  if (zip.entries.has("META-INF/encryption.xml")) {
    for (const e of nodes(
      await readXml("META-INF/encryption.xml", signal),
      "encrypteddata"
    )) {
      const alg = nodes(e, "encryptionmethod")[0]?.attrs.algorithm, uri = nodes(e, "cipherreference")[0]?.attrs.uri;
      if (!uri || ![
        "http://www.idpf.org/2008/embedding",
        "http://ns.adobe.com/pdf/enc#RC"
      ].includes(alg))
        throw new EbookError("drm", "EPUB 正文已加密");
      encryption.set(hrefPath("", uri)?.href || uri, alg);
    }
  }
  let bookMeta = {
    ...meta(values("title")[0] || fileName),
    authors: values("creator"),
    subjects: values("subject"),
    identifiers: ids.map((n) => ({
      value: label(n),
      scheme: n.attrs["opf:scheme"]
    })),
    language: values("language")[0],
    publisher: values("publisher")[0],
    publishedAt: values("date")[0],
    description: values("description")[0],
    cover: cover2?.path
  };
  const spine = nodes(tree, "spine")[0];
  requireData(spine, "EPUB 缺少阅读顺序");
  const spread = property("rendition:spread"), mode = property("primary-writing-mode") || metas.find((n) => n.attrs.name === "primary-writing-mode")?.attrs.content || "";
  const rendition = {
    ...flow,
    layout: property("rendition:layout") === "pre-paginated" ? "fixed" : "reflowable",
    pageProgression: spine.attrs["page-progression-direction"] === "rtl" ? "rtl" : "ltr",
    writingMode: mode.includes("vertical-lr") ? "vertical-lr" : mode.includes("vertical") ? "vertical-rl" : "horizontal-tb",
    spread: spread === "none" || spread === "landscape" || spread === "both" ? spread : "auto"
  };
  const units = [];
  for (const ref of spine.children) {
    const item = byId.get(ref.attrs.idref);
    if (!item) continue;
    const props = (ref.attrs.properties || "").split(/\s+/);
    units.push({
      id: "e" + units.length + "@0",
      start: { kind: "entry", href: item.path, offset: 0 },
      size: zip.entries.get(item.path)?.size || 0,
      linear: ref.attrs.linear !== "no",
      fixed: props.includes("rendition:layout-pre-paginated") || rendition.layout === "fixed" && !props.includes("rendition:layout-reflowable"),
      spread: props.includes("page-spread-left") ? "left" : props.includes("page-spread-right") ? "right" : void 0
    });
  }
  requireData(units.length, "EPUB 阅读顺序为空");
  let toc = [], printedPages = [];
  const nav = items.find((i2) => i2.properties.includes("nav")), ncx = byId.get(spine.attrs.toc) || items.find((i2) => i2.type === "application/x-dtbncx+xml");
  if (nav || ncx) {
    const item = nav || ncx;
    if (zip.entries.has(item.path)) {
      const doc = await readXml(item.path, signal);
      if (nav) {
        const navs = nodes(doc, "nav"), navType = (n, t) => (n.attrs["epub:type"] || "").split(/\s+/).includes(t);
        const main = navs.find((n) => navType(n, "toc")) || navs[0], ol = main && nodes(main, "ol")[0];
        if (ol) toc = navigation(ol, item.path, false);
        const pages2 = navs.find((n) => navType(n, "page-list"));
        if (pages2)
          for (const a of nodes(pages2, "a")) {
            const target = hrefPath(item.path, a.attrs.href || "");
            if (target) printedPages.push({ label: label(a), target });
          }
      } else {
        const main = nodes(doc, "navmap")[0];
        if (main) toc = navigation(main, item.path, true);
        for (const pt of nodes(doc, "pagetarget")) {
          const target = hrefPath(
            item.path,
            nodes(pt, "content")[0]?.attrs.src || ""
          );
          if (target)
            printedPages.push({
              label: label(nodes(pt, "navlabel")[0]),
              target
            });
        }
      }
    }
  }
  const series = property("belongs-to-collection") || metas.find((n) => n.attrs.name === "calibre:series")?.attrs.content;
  if (series) {
    const raw = property("group-position") || metas.find((n) => n.attrs.name === "calibre:series_index")?.attrs.content;
    bookMeta = {
      ...bookMeta,
      series: {
        name: series,
        position: raw && Number.isFinite(Number(raw)) ? Number(raw) : void 0
      }
    };
  }
  if (!bookMeta.cover && units[0].start.kind === "entry") {
    const path = units[0].start.href;
    let candidate = paths.get(path)?.type.startsWith("image/") ? path : void 0;
    if (!candidate && zip.entries.has(path)) {
      const lex = new Lexer(), dec = new TextDecoder();
      let inspected = 0;
      try {
        peek: for await (const chunk of zip.stream(path, signal)) {
          for (const t of lex.write(dec.decode(chunk, { stream: true }))) {
            if (t.kind === "start" && (t.name === "img" || t.name === "image")) {
              candidate = hrefPath(
                path,
                t.attrs.src || t.attrs.href || t.attrs["xlink:href"] || ""
              )?.href;
              break peek;
            }
          }
          if ((inspected += chunk.length) >= 65536) break;
        }
      } catch (e) {
        if (!(e instanceof EbookError) || e.code !== "corrupted" && e.code !== "budget-exceeded")
          throw e;
      }
    }
    if (candidate && paths.get(candidate)?.type.startsWith("image/"))
      bookMeta = { ...bookMeta, cover: candidate };
  }
  const chapters = [];
  function flatten(list, depth) {
    for (const n of list) {
      chapters.push({ title: n.label, depth, start: n.target });
      flatten(n.children, depth + 1);
    }
  }
  flatten(toc, 1);
  if (!chapters.length) {
    for (const u of units)
      if (u.start.kind === "entry")
        chapters.push({
          title: u.start.href.split("/").pop(),
          depth: 1,
          start: { kind: "entry", href: u.start.href }
        });
  }
  const resource = (path) => {
    const item = paths.get(path);
    if (item && zip.entries.has(path))
      return { id: path, mediaType: item.type };
  };
  async function readResource(path, s) {
    const ref = resource(path);
    requireData(ref, "书内资源不存在");
    const data = await zip.bytes(path, zip.reader.budgets.resourceMaxBytes, s), alg = encryption.get(path);
    if (alg) {
      const idpf = alg.includes("idpf"), compact = bookId.replace(/^urn:uuid:/i, "").replace(/-/g, "");
      const key = idpf ? new Uint8Array(
        await crypto.subtle.digest(
          "SHA-1",
          new TextEncoder().encode(bookId.replace(/\s/g, ""))
        )
      ) : new Uint8Array(
        (compact.match(/../g) || []).map((n) => parseInt(n, 16))
      );
      requireData(key.length, "EPUB 字体混淆缺少标识符");
      for (let i2 = 0; i2 < Math.min(data.length, idpf ? 1040 : 1024); i2++)
        data[i2] ^= key[i2 % key.length];
    }
    return imageInfo(data, ref.mediaType, zip.reader.budgets.resourceMaxPixels);
  }
  return {
    format: "epub",
    metadata: bookMeta,
    rendition,
    toc,
    chapters,
    printedPages,
    units,
    resource: readResource,
    async *parts(unit, s) {
      check(s);
      const start = unit.start;
      requireData(start.kind === "entry", "EPUB 分片无效");
      const base = start.href, item = paths.get(base), end = { ...start, offset: unit.size };
      let input = zip.stream(base, s), fixed;
      if (unit.fixed) {
        if (item.type.startsWith("image/")) {
          const image = await readResource(base, s);
          yield {
            start,
            end,
            content: {
              kind: "fixed-page",
              width: image.width || 800,
              height: image.height || 1e3,
              hasText: false,
              image: { id: base, mediaType: image.mediaType }
            },
            text: { blocks: [] }
          };
          return;
        }
        const raw = await zip.bytes(base, 4 * MiB, s), doc = xml(utf8.decode(raw));
        const viewport = nodes(doc, "meta").find((n) => n.attrs.name === "viewport")?.attrs.content || "";
        const width = Number(/width\s*=\s*(\d+)/i.exec(viewport)?.[1]) || 800, height = Number(/height\s*=\s*(\d+)/i.exec(viewport)?.[1]) || 1e3;
        const styles = nodes(doc, "style").map((n) => ({ css: n.value, base }));
        for (const n of nodes(doc, "link")) {
          const path = hrefPath(base, n.attrs.href || "")?.href;
          if (path && n.attrs.rel === "stylesheet" && zip.entries.has(path))
            styles.push({
              css: utf8.decode(await zip.bytes(path, MiB, s)),
              base: path
            });
        }
        const imgs = [...nodes(doc, "img"), ...nodes(doc, "image")];
        const body = nodes(doc, "body")[0];
        const [svg, otherSvg] = nodes(doc, "svg");
        if (imgs.length === 1 && body && !label(body) && !nodes(body, "a").length && (!svg || !otherSvg && svg.children.length === 1 && svg.children[0] === imgs[0])) {
          const a = imgs[0].attrs, target = hrefPath(
            base,
            a.src || a.href || a["xlink:href"] || ""
          )?.href;
          const ref = target && resource(target);
          if (ref) {
            const alt = ({ attrs }) => attrs.alt || attrs["aria-label"] || attrs.title;
            yield {
              start,
              end,
              content: {
                kind: "fixed-page",
                width,
                height,
                hasText: false,
                image: { ...ref, alt: alt(imgs[0]) || svg && alt(svg) }
              },
              text: { blocks: [] }
            };
            return;
          }
        }
        fixed = { width, height, styles };
        input = (async function* () {
          yield raw;
        })();
      }
      yield* markupParts({
        unit,
        base,
        resource,
        input,
        fixed,
        epubChapters: fixed ? void 0 : chapters,
        lang: bookMeta.language,
        signal: s
      });
    }
  };
}

// src/formats/mobi.ts
async function openMobi(pdb, codecs, name, signal) {
  const read4 = (id, s) => pdb.record(id, 4 * MiB, s);
  function header(raw) {
    const v = dataView(raw);
    requireData(utf8.decode(raw.subarray(16, 20)) === "MOBI", "MOBI 头无效");
    if (v.getUint16(12) !== 0) throw new EbookError("drm", "MOBI 正文已加密");
    const len = v.getUint32(20), get = (at) => at + 4 <= 16 + len ? v.getUint32(at) : 4294967295;
    const encoding = get(28) === 65001 ? "utf-8" : "windows-1252", decode = (a) => new TextDecoder(encoding).decode(a);
    const fields = /* @__PURE__ */ new Map(), exth = 16 + len;
    if (exth + 12 <= raw.length && utf8.decode(raw.subarray(exth, exth + 4)) === "EXTH") {
      let p = exth + 12;
      for (let i2 = 0; i2 < v.getUint32(exth + 8); i2++) {
        requireData(p + 8 <= raw.length, "EXTH 字段缺失");
        const id = v.getUint32(p), n = v.getUint32(p + 4);
        requireData(n >= 8 && p + n <= raw.length, "EXTH 长度无效");
        const list = fields.get(id) || [];
        list.push(raw.subarray(p + 8, p + n));
        fields.set(id, list);
        p += n;
      }
    }
    const text = (id) => (fields.get(id) || []).map(decode), number = (id) => {
      const a = fields.get(id)?.[0];
      return a && a.length >= 4 ? dataView(a).getUint32(0) : void 0;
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
      trailing: len >= 228 ? v.getUint16(242) : 0
    };
  }
  let base = 0, h = header(await read4(0, signal));
  const resources = h.get(108), boundary2 = h.number(121);
  if (h.version < 8 && boundary2 !== void 0 && boundary2 !== 4294967295) {
    base = boundary2;
    h = header(await read4(base, signal));
  }
  const load = (id, s) => read4(id + base, s), kf = h.version >= 8;
  requireData(h.count > 0 && h.recordSize <= 65535, "MOBI 文本记录无效");
  const decoder = h.compression === 17480 ? await (async () => {
    const n = h.get(116);
    limit(n > 1 && n < 128, "HUFF 码表数无效");
    const huff = await load(h.get(112), signal), cdic = [];
    for (let i2 = 1; i2 < n; i2++)
      cdic.push(await load(h.get(112) + i2, signal));
    return codecs.createHuffCdicDecoder({ huff, cdic });
  })() : void 0;
  if (![1, 2, 17480].includes(h.compression))
    throw new EbookError("unsupported", "MOBI 压缩方式未知");
  const lengths = /* @__PURE__ */ new Map(), ends = [0];
  function rememberLength(n, length) {
    lengths.set(n, length);
    while (lengths.has(ends.length - 1))
      ends.push(ends[ends.length - 1] + lengths.get(ends.length - 1));
  }
  const fileHref = (position) => ({
    kind: "entry",
    href: "filepos/" + position
  });
  function hrefPoint(target) {
    if (kf || target.kind !== "entry" || !/^filepos\/\d+$/.test(target.href))
      return;
    const position = Number(target.href.slice(8)), known = ends.length - 1;
    let recordIndex, inRecord;
    if (position >= ends[known]) {
      const remaining = position - ends[known];
      recordIndex = known + Math.floor(remaining / h.recordSize);
      inRecord = remaining % h.recordSize;
      if (recordIndex >= h.count) {
        recordIndex = h.count - 1;
        inRecord = lengths.get(recordIndex) || 0;
      }
    } else {
      let lo = 0, hi = known;
      while (lo + 1 < hi) {
        const m = lo + hi >>> 1;
        if (ends[m] <= position) lo = m;
        else hi = m;
      }
      recordIndex = lo;
      inRecord = position - ends[lo];
    }
    return {
      kind: "text",
      offset: (recordIndex + 1) * 4096 + inRecord
    };
  }
  const records = new Lru(256 * 1024);
  let nextRecord = -1;
  async function record(n, s) {
    const cached = records.get(String(n));
    if (cached) return cached;
    const id = base + n + 1;
    let data = await pdb.record(
      id,
      4 * MiB,
      s,
      n === nextRecord ? base + h.count : void 0
    );
    nextRecord = n + 1;
    for (let flags = h.trailing >>> 1; flags; flags >>>= 1)
      if (flags & 1) {
        let len = 0;
        for (let i2 = Math.max(0, data.length - 4); i2 < data.length; i2++) {
          if (data[i2] & 128) len = 0;
          len = len * 128 + (data[i2] & 127);
        }
        requireData(len > 0 && len <= data.length, "MOBI 尾部数据无效");
        data = data.subarray(0, data.length - len);
      }
    if (h.trailing & 1)
      data = data.subarray(0, data.length - ((data[data.length - 1] & 3) + 1));
    const out = decoder ? decoder.decode(data, h.recordSize) : h.compression === 2 ? codecs.decompressPalmDoc(data, h.recordSize) : data.slice();
    if (!kf) rememberLength(n, out.length);
    records.put(String(n), out, out.length);
    return out;
  }
  const units = [], sections = [], fragById = /* @__PURE__ */ new Map();
  if (kf && h.get(252) !== 4294967295 && h.get(252) > 0) {
    const skel = (await mobiIndex((n) => load(n, signal), h.get(252))).rows, frags = h.get(248) !== 4294967295 ? (await mobiIndex((n) => load(n, signal), h.get(248))).rows : [];
    let f = 0;
    for (const row of skel) {
      const [offset, length] = row.tags[6], num = row.tags[1][0], sectionIndex = sections.length, parts = frags.slice(f, f + num).map((r) => {
        const item = {
          at: Number(r.name) - offset,
          offset: r.tags[6][0],
          length: r.tags[6][1],
          id: r.tags[4][0]
        };
        if (!fragById.has(item.id))
          fragById.set(item.id, {
            sectionIndex,
            at: item.at,
            length: item.length
          });
        return item;
      });
      f += num;
      sections.push({ offset, length, frags: parts });
      units.push({
        id: "k" + units.length + "@0",
        start: { kind: "entry", href: "section-" + units.length, offset: 0 },
        size: length + parts.reduce((n, r) => n + r.length, 0)
      });
    }
  } else
    for (let i2 = 0; i2 < h.count; i2++)
      units.push({
        id: "m@" + (i2 + 1) * 4096,
        start: { kind: "text", offset: (i2 + 1) * 4096 },
        size: h.recordSize
      });
  const resource = (id) => /^resource-\d+$/.test(id) ? { id, mediaType: "image/jpeg" } : void 0;
  const cover2 = h.number(201), coverId = cover2 === void 0 ? void 0 : "resource-" + (cover2 + 1);
  async function readInto(start, target, s) {
    const len = target.length;
    let pos = start;
    while (pos < start + len) {
      const i2 = Math.floor(pos / h.recordSize);
      const data = await record(i2, s), off = pos % h.recordSize, n = Math.min(data.length - off, start + len - pos);
      requireData(n > 0, "KF8 正文范围无效");
      target.set(data.subarray(off, off + n), pos - start);
      pos += n;
    }
  }
  const toc = [], chapters = [];
  const textDecoder = new TextDecoder(h.encoding);
  function entryTarget(fid, off) {
    const hit = fragById.get(fid);
    if (!hit) return;
    return {
      kind: "entry",
      href: "section-" + hit.sectionIndex,
      fragment: "pos-" + fid + "-" + off
    };
  }
  function fragmentOffset(href, fragment) {
    const match = /^pos-(\d+)-(\d+)$/.exec(fragment);
    if (!match) return;
    const sectionIndex = Number(href.slice(8));
    const fid = Number(match[1]);
    const hit = fragById.get(fid);
    if (hit && hit.sectionIndex === sectionIndex)
      return hit.at + Math.min(hit.length, Number(match[2]));
    const section = sections[sectionIndex], frag = section?.frags.find((f) => f.id === fid);
    if (frag) return frag.at + Math.min(frag.length, Number(match[2]));
  }
  if (h.get(244) > 0 && h.get(244) < 4294967295) {
    const { rows, labels } = await mobiIndex(
      (n) => load(n, signal),
      h.get(244)
    ), parents = /* @__PURE__ */ new Map();
    for (const [i2, { tags }] of rows.entries()) {
      const target = kf && tags[6] ? entryTarget(tags[6][0], tags[6][1] || 0) : fileHref(tags[1]?.[0] || 0);
      if (!target) continue;
      const title = labels.get(tags[3]?.[0]) || String(i2 + 1), depth = (tags[4]?.[0] || 0) + 1;
      const node = {
        id: "toc-" + i2,
        label: title,
        target,
        children: []
      };
      parents.set(i2, node);
      const parent = parents.get(tags[21]?.[0]);
      if (parent && parent !== node) parent.children.push(node);
      else toc.push(node);
      chapters.push({ title, depth, start: target });
    }
  }
  return {
    format: kf ? "azw3" : "mobi",
    metadata: {
      ...meta(h.title || name),
      authors: h.text(100),
      publisher: h.text(101)[0],
      description: h.text(103)[0],
      subjects: h.text(105),
      language: h.text(524)[0],
      identifiers: h.text(104).map((value) => ({ scheme: "ISBN", value })),
      cover: coverId
    },
    rendition: flow,
    toc,
    chapters,
    units,
    fragmentOffset,
    hrefPoint,
    restoreUnit(n, info) {
      const length = info[0]?.sourceBytes;
      if (!kf && length !== void 0) rememberLength(n, length);
    },
    async *parts(unit, s) {
      const start = unit.start, baseName = start.kind === "entry" ? start.href : "";
      let window2, inputStart = offsetOf(start);
      const prefix = [];
      const recordIndex = start.kind === "text" ? start.offset / 4096 - 1 : -1;
      if (recordIndex >= 0) {
        const current = await record(recordIndex, s);
        window2 = { start: inputStart, end: inputStart + current.length };
        for (let i2 = recordIndex - 1; i2 >= Math.max(0, recordIndex - 64) && window2.start - inputStart < 256 * 1024; i2--) {
          const previous = await record(i2, s);
          prefix.unshift(previous);
          inputStart -= previous.length;
          if (previous.includes(60) && /<(?:body|p|h[1-6]|mbp:pagebreak)\b/i.test(
            textDecoder.decode(previous)
          ))
            break;
        }
        if (prefix.length && h.encoding === "utf-8") {
          const first = prefix[0];
          let skipped = 0;
          while (skipped < first.length && (first[skipped] & 192) === 128)
            skipped++;
          inputStart += skipped;
          prefix[0] = first.subarray(skipped);
        }
      }
      async function* input() {
        if (start.kind !== "entry") {
          yield* prefix;
          for (let i2 = recordIndex; i2 < h.count; i2++) yield await record(i2, s);
          return;
        }
        const section = sections[Number(start.href.slice(8))];
        limit(unit.size < 32 * MiB, "KF8 章节过大");
        const chapter2 = new Uint8Array(unit.size);
        let gap = unit.size - section.length, cursor = 0;
        await readInto(section.offset, chapter2.subarray(gap), s);
        for (const { at, offset, length } of section.frags) {
          requireData(
            at >= 0 && at <= chapter2.length - gap,
            "KF8 片段位置错误"
          );
          if (at > cursor) chapter2.copyWithin(cursor, cursor + gap, at + gap);
          else if (at < cursor) chapter2.copyWithin(at + gap, at, cursor);
          cursor = at + length;
          await readInto(
            section.offset + section.length + offset,
            chapter2.subarray(at, cursor),
            s
          );
          gap -= length;
        }
        yield chapter2;
      }
      const parts = markupParts({
        unit,
        input: input(),
        start: inputStart,
        textWindow: window2,
        resource,
        base: baseName,
        link: (url) => {
          if (!kf && /^filepos:\d+$/.test(url))
            return { kind: "entry", href: "filepos/" + Number(url.slice(8)) };
          const pos = /^kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/i.exec(url);
          if (pos) {
            const t = entryTarget(parseInt(pos[1], 32), parseInt(pos[2], 32));
            if (t?.kind === "entry") return t;
          }
        },
        encoding: h.encoding,
        byteLength: h.encoding === "windows-1252" ? (s2) => s2.length : void 0,
        signal: s
      });
      for await (const part of parts) {
        if (!kf) part.sourceBytes = lengths.get(offsetOf(start) / 4096 - 1);
        yield part;
      }
    },
    async resource(id, s) {
      requireData(resource(id), "MOBI 资源引用无效");
      const raw = await pdb.record(
        resources + Number(id.slice(9)) - 1,
        pdb.reader.budgets.resourceMaxBytes,
        s
      );
      return imageInfo(raw, "image/jpeg", pdb.reader.budgets.resourceMaxPixels);
    },
    close: () => decoder?.dispose?.()
  };
}

// src/formats/txt.ts
function encodingOf(sample, forced) {
  if (forced) {
    try {
      return new TextDecoder(forced).encoding;
    } catch {
      throw new EbookError("unsupported", "未知文本编码 " + forced);
    }
  }
  if (sample[0] === 255 && sample[1] === 254) return "utf-16le";
  if (sample[0] === 254 && sample[1] === 255) return "utf-16be";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample, { stream: true });
    return "utf-8";
  } catch {
  }
  const scores = ["gb18030", "big5", "shift_jis"].map((encoding) => {
    const decoded = new TextDecoder(encoding).decode(sample, { stream: true });
    let score = 0;
    for (const char of decoded) {
      if (char === "�" || /[\u0080-\u009f\ue000-\uf8ff]/.test(char))
        score -= 12;
      else if (/[的一是在了有人这中大为上个国們這個來說書與後會麼時為國]/.test(char))
        score += 3;
      else if (/[ぁ-んァ-ヶ]/.test(char)) score += 2;
      else if (/[｡-ﾟ]/.test(char)) score--;
    }
    return { encoding, score };
  });
  return scores.sort((a, b) => b.score - a.score)[0].encoding;
}
var chapter = [
  "^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+[章回节節篇部]",
  "^(?:chapter|part)\\s+(?:\\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\\b"
];
var volume = [
  "^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+卷",
  "^(?:volume|book)\\s+(?:\\d+|[ivxlcdm]+)\\b"
];
function patterns(user) {
  try {
    return [
      user?.volumePatterns || volume,
      user?.chapterPatterns || chapter
    ].map((set) => set.map((s) => new RegExp(s, "iu")));
  } catch {
    throw new EbookError("unsupported", "章节正则无效");
  }
}
async function openTxt(reader, options, signal) {
  const encoding = encodingOf(
    await reader.read(0, Math.min(reader.size, 8192), signal),
    options.txt?.encoding
  );
  const wide = encoding.startsWith("utf-16"), step = wide ? 2 : 1, big = encoding === "utf-16be";
  const unitBytes = 32 * KiB, rules = patterns(options.txt);
  const source = (offset) => ({ kind: "text", offset });
  const units = Array.from(
    { length: Math.ceil(reader.size / unitBytes) },
    (_, i2) => ({
      id: "t@" + i2 * unitBytes,
      start: source(i2 * unitBytes),
      size: Math.min(unitBytes, reader.size - i2 * unitBytes)
    })
  );
  const charAt = (data, i2) => wide ? big ? data[i2] * 256 + data[i2 + 1] : data[i2] + 256 * data[i2 + 1] : data[i2];
  async function boundary2(n, look, signal2) {
    if (!n || n >= reader.size) return Math.min(reader.size, n);
    for (let i2 = 0; i2 + step <= look.length; i2 += step) {
      const ch = charAt(look, i2);
      if (ch === 10) return n + i2 + step;
      if (ch === 13)
        return n + i2 + step + (charAt(look, i2 + step) === 10 ? step : 0);
    }
    if (wide) {
      const ch = charAt(look, 0);
      return n + (ch >= 56320 && ch <= 57343 ? 2 : 0);
    }
    if (encoding === "utf-8") {
      let i2 = 0;
      while (i2 < look.length && (look[i2] & 192) === 128) i2++;
      return n + i2;
    }
    let start = n;
    while (start > 0) {
      const p2 = Math.max(0, start - 4096), prev = await reader.read(p2, start - p2, signal2);
      let i2 = prev.length - 1;
      while (i2 >= 0 && prev[i2] >= 64) i2--;
      if (i2 >= 0) {
        start = p2 + i2 + 1;
        break;
      }
      start = p2;
    }
    let p = start;
    while (p < n) {
      const raw = await reader.read(p, Math.min(8192, reader.size - p), signal2);
      let i2 = 0;
      while (i2 < raw.length - 3 && p + i2 < n) {
        const c = raw[i2];
        i2 += encoding === "shift_jis" ? c >= 129 && c <= 159 || c >= 224 && c <= 252 ? 2 : 1 : c < 128 ? 1 : encoding === "gb18030" && raw[i2 + 1] >= 48 && raw[i2 + 1] <= 57 ? 4 : 2;
      }
      if (!i2) return n;
      p += i2;
    }
    return p;
  }
  let nextUnit = -1;
  return {
    format: "txt",
    metadata: meta(options.fileName?.replace(/\.[^.]+$/, "") || "TXT"),
    rendition: flow,
    toc: [],
    chapters: [],
    units,
    async *parts(unit, signal2) {
      const nominal = offsetOf(unit.start);
      const probe = 4 * KiB;
      const data = await reader.read(
        nominal,
        Math.min(unit.size + probe, reader.size - nominal),
        signal2,
        nominal === nextUnit ? 3 * unitBytes + probe : 0
      );
      const nominalEnd = nominal + unit.size;
      nextUnit = nominalEnd;
      const start = await boundary2(nominal, data.subarray(0, probe), signal2);
      const end = await boundary2(nominalEnd, data.subarray(unit.size), signal2);
      const raw = data.subarray(start - nominal, end - nominal), decode = new TextDecoder(encoding);
      const previous = !start ? 10 : start > nominal ? charAt(data, start - nominal - step) : charAt(await reader.read(start - step, step, signal2), 0);
      const continued = previous !== 10 && previous !== 13;
      let rows = [], sectionStart = start, chars = 0;
      const flush = (stop) => {
        const span = { start: source(sectionStart), end: source(stop) };
        const blocks3 = rows.map(({ offset, text, depth }) => ({
          offset,
          text,
          headingLevel: depth || void 0
        }));
        const continuation = continued && blocks3[0]?.offset === start;
        const html = rows.map(
          (r) => "<" + r.tag + (continuation && r.offset === start ? ' data-hb-continued=""' : "") + ' data-hb-o="' + r.offset + '">' + escaped(r.text) + "</" + r.tag + ">"
        ).join("");
        const headings = rows.filter((r) => r.depth).map(({ offset, text, depth }) => ({ offset, title: text, depth }));
        rows = [];
        chars = 0;
        sectionStart = stop;
        return {
          ...span,
          content: { kind: "flow", span, html, resources: [], diagnostics: [] },
          text: {
            blocks: blocks3,
            ...continuation && { continued: true }
          },
          headings
        };
      };
      let previousLength = 0, hard = false;
      for (let i2 = 0; i2 < raw.length; ) {
        check(signal2);
        const lineStart = i2;
        while (i2 + step <= raw.length && ![10, 13].includes(charAt(raw, i2)))
          i2 += step;
        const line = decode.decode(raw.subarray(lineStart, i2));
        const newline = charAt(raw, i2);
        i2 = Math.min(
          raw.length,
          i2 + step + (newline === 13 && charAt(raw, i2 + step) === 10 ? step : 0)
        );
        const title = line.trim(), depth = title.length <= 100 ? rules.findIndex((set) => set.some((r) => r.test(title))) + 1 : 0;
        if ((depth || chars > 1e4) && rows.length)
          yield flush(start + lineStart);
        if (title) {
          const last = rows[rows.length - 1];
          if (!depth && last?.tag === "p" && options.txt?.unwrapHardLines !== false && (hard || options.txt?.unwrapHardLines === true) && previousLength > 20 && !/^[\s　]/.test(line)) {
            last.text += (/[\w,]$/.test(last.text) && /^\w/.test(line) ? " " : "") + line;
          } else
            rows.push({
              offset: start + lineStart,
              text: line,
              tag: depth ? "h" + depth : "p",
              depth
            });
          hard = previousLength >= 28 && Math.abs(title.length - previousLength) <= 4;
          chars += line.length;
        } else hard = false;
        previousLength = title.length;
      }
      yield flush(end);
    }
  };
}

// src/core/open.ts
async function openEngine(source, options = {}, runtime = {}) {
  const budgets = { ...defaults, ...runtime.budgets };
  for (const v of Object.values(budgets))
    limit(Number.isFinite(v) && v >= 0, "无效的内存预算");
  const r = new RangeReader(source, budgets), s = options.signal, head = await r.read(0, Math.min(1024, r.size), s), hint = options.fileName || "", magic = utf8.decode(head), codecs = { ...defaultCodecs, ...runtime.codecs };
  let adapter;
  if (magic.includes("%PDF-")) {
    if (!runtime.pdf)
      throw new EbookError("unsupported", "PDF 需要 PDFium Worker");
    adapter = await runtime.pdf(r, hint || "PDF", s);
  } else if (head[0] === 80 && head[1] === 75) {
    const zip = await new Zip(r, codecs).init(s);
    if (!zip.entries.has("META-INF/container.xml")) {
      if (Array.from(zip.entries.keys()).some((p) => /\.fb2$/i.test(p)) || /\.cbz$/i.test(hint) || Array.from(zip.entries.keys()).some(
        (p) => /\.(png|jpe?g|webp)$/i.test(p)
      ))
        throw new EbookError("unsupported", "当前版本未启用 FB2 / CBZ");
      throw new EbookError("corrupted", "ZIP 中缺少 EPUB 包描述");
    }
    adapter = await openEpub(zip, hint, s);
  } else if (utf8.decode(head.subarray(60, 68)) === "BOOKMOBI")
    adapter = await openMobi(await new Pdb(r).init(s), codecs, hint, s);
  else if (/<FictionBook[\s>]/i.test(magic) || /\.fb2$/i.test(hint))
    throw new EbookError("unsupported", "当前版本未启用 FB2");
  else if (/\.(epub|pdf|mobi|azw3)$/i.test(hint))
    throw new EbookError("corrupted", "文件头与书籍格式不符");
  else if (head[0] === 255 && head[1] === 254 || head[0] === 254 && head[1] === 255 || !head.some((b) => b < 9 || b > 13 && b < 32))
    adapter = await openTxt(r, options, s);
  else throw new EbookError("unknown-format", "无法识别电子书格式");
  return new Engine(
    r,
    adapter,
    new BookCache(runtime.cache, cachePath(options, r.size))
  );
}

// src/client/protocol.ts
function transferBytes(bytes2, list) {
  const copy = new Uint8Array(bytes2);
  list.push(copy.buffer);
  return copy;
}
function transferResource(resource, list) {
  return { ...resource, bytes: transferBytes(resource.bytes, list) };
}
var Rpc = class {
  constructor(port, handler, event) {
    this.port = port;
    this.handler = handler;
    this.event = event;
    this.seq = 0;
    this.pending = /* @__PURE__ */ new Map();
    this.controllers = /* @__PURE__ */ new Map();
    this.ended = false;
    this.receive = (event) => {
      const { type, id, name, args, result, error } = event.data;
      if (type === "event") {
        this.event?.(name, args);
        return;
      }
      if (type === "cancel") {
        this.controllers.get(id)?.abort();
        return;
      }
      if (type === "reply") {
        const task = this.pending.get(id);
        this.pending.delete(id);
        if (error) task?.reject(new EbookError(error.code, error.message));
        else if (task) task.resolve(result);
        else if (typeof ImageBitmap !== "undefined" && result instanceof ImageBitmap)
          result.close();
        return;
      }
      if (type !== "call") return;
      const controller = new AbortController();
      this.controllers.set(id, controller);
      this.handler(name, args, controller.signal).then((value) => {
        if (this.ended) return;
        const transfer = [];
        if (typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap)
          transfer.push(value);
        if (value instanceof Uint8Array) value = transferBytes(value, transfer);
        else if (name === "resource" && value)
          value = transferResource(value, transfer);
        else if (name === "inspect" && typeof value === "object" && value && "cover" in value && value.cover)
          value = {
            ...value,
            cover: transferResource(value.cover, transfer)
          };
        this.port.postMessage({ type: "reply", id, result: value }, transfer);
      }).catch((e) => {
        if (!this.ended)
          this.port.postMessage({
            type: "reply",
            id,
            error: {
              code: e instanceof EbookError ? e.code : "corrupted",
              message: e instanceof Error ? e.message : String(e)
            }
          });
      }).finally(() => this.controllers.delete(id));
    };
    port.addEventListener("message", this.receive);
  }
  call(name, args = [], s) {
    if (s?.aborted)
      return Promise.reject(new EbookError("aborted", "请求已取消"));
    if (this.ended)
      return Promise.reject(
        this.closeError ?? new EbookError("aborted", "请求已取消")
      );
    const id = ++this.seq;
    const abort = () => {
      this.port.postMessage({ type: "cancel", id });
      this.pending.get(id)?.reject(new EbookError("aborted", "请求已取消"));
      this.pending.delete(id);
    };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      s?.addEventListener("abort", abort, { once: true });
      try {
        const transfer = [];
        let payload = args;
        if (name === "cacheSet" && args[1] instanceof Uint8Array)
          payload = [args[0], transferBytes(args[1], transfer)];
        if (name === "cacheSetMany" && Array.isArray(args[0]))
          payload = [
            args[0].map((entry) => ({
              key: entry.key,
              value: transferBytes(entry.value, transfer)
            }))
          ];
        this.port.postMessage(
          { type: "call", id, name, args: payload },
          transfer
        );
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    }).finally(() => s?.removeEventListener("abort", abort));
  }
  emit(name, ...args) {
    if (!this.ended) this.port.postMessage({ type: "event", name, args });
  }
  dispose(error = new EbookError("aborted", "工作线程已关闭")) {
    if (!this.ended) this.closeError = error;
    this.ended = true;
    this.port.removeEventListener("message", this.receive);
    for (const c of this.controllers.values()) c.abort();
    this.controllers.clear();
    for (const p of this.pending.values()) p.reject(error);
    this.pending.clear();
  }
};

// src/worker-service.ts
function workerService(port, pdf, codecs) {
  let book, previous;
  let chinese;
  const searches = /* @__PURE__ */ new Map();
  function sync() {
    if (!book || !previous || book.index.revision === previous.revision) return;
    const next = book.index, { shards, ...fields } = next, old = previous.shards;
    let start = 0, end = 0;
    while (start < old.length && start < shards.length && old[start] === shards[start])
      start++;
    while (end < old.length - start && end < shards.length - start && old[old.length - end - 1] === shards[shards.length - end - 1])
      end++;
    rpc.emit(
      "index",
      fields,
      start,
      old.length - start - end,
      shards.slice(start, shards.length - end)
    );
    previous = next;
  }
  const rpc = new Rpc(port, async (method, args, signal) => {
    const [arg, options] = args;
    if (method === "open" || method === "inspect") {
      const source = arg.blob ? blobSource(arg.blob) : {
        size: arg.size,
        read: (o, n, s) => rpc.call("read", [arg.handle, o, n], s)
      };
      const cfg = { ...options, signal };
      const engine = await openEngine(source, cfg, {
        budgets: arg.budgets,
        codecs,
        pdf,
        cache: arg.cache ? {
          get: (k) => rpc.call("cacheGet", [k]),
          set: (k, v) => rpc.call("cacheSet", [k, v]),
          setMany: (items) => rpc.call("cacheSetMany", [items])
        } : void 0
      });
      try {
        if (method === "inspect") {
          const { metadata, format } = engine.adapter;
          const cover2 = metadata.cover ? await engine.resource(metadata.cover, signal).catch(() => void 0) : void 0;
          return {
            format,
            metadata,
            cover: cover2,
            layout: engine.adapter.rendition.layout
          };
        }
        await engine.restore();
        if (!cfg.headless) {
          const first = cfg.at || engine.adapter.units[0].start;
          const { shardId } = await engine.resolve(
            "v" in first ? first : { v: 1, source: first },
            signal
          );
          const firstPart = await engine.part(shardId, signal);
          if (firstPart.content.kind === "flow" && !firstPart.content.html && firstPart.content.diagnostics.length) {
            let readable = false;
            for (const u of engine.adapter.units) {
              if (u.id === shardId) continue;
              const p = await engine.part(u.id, signal);
              if (p.content.kind !== "flow" || p.content.html) {
                readable = true;
                break;
              }
            }
            if (!readable)
              throw new EbookError(
                "corrupted",
                firstPart.content.diagnostics[0].message
              );
          }
        }
        check(signal);
        book = engine;
        previous = cfg.headless ? void 0 : book.index;
        return { format: book.adapter.format, index: book.index };
      } finally {
        if (book !== engine) engine.close();
      }
    }
    requireData(book, "没有打开的电子书");
    const b = book;
    try {
      switch (method) {
        case "chinese":
          chinese = chineseConverter(arg);
          return;
        case "convertChinese":
          return arg.map(
            (text) => chinese.display(text, options)
          );
        case "contentPage":
          return await contentPage(b, arg, signal);
        case "contentCount":
          return await contentCount(b, signal);
        case "around":
          return await around(b, arg, options, args[2], args[3], signal);
        case "resolve":
          return await b.resolve(arg, signal);
        case "shard":
          return (await b.part(arg, signal)).content;
        case "at": {
          const t = await b.resolve(arg, signal);
          return {
            shardId: t.shardId,
            content: (await b.part(t.shardId, signal)).content
          };
        }
        case "text":
          return await b.text(arg, signal);
        case "resource":
          return await b.resource(arg, signal);
        case "layer":
          return await b.textLayer(arg, signal);
        case "renderBlob":
        case "render": {
          requireData(
            b.adapter.raster && /^p@\d+$/.test(arg),
            "该分片不是 PDF 页面"
          );
          if (method === "renderBlob" && b.adapter.rasterBlob)
            return await b.adapter.rasterBlob(
              Number(arg.slice(2)),
              options,
              signal
            );
          const r = await b.adapter.raster(
            Number(arg.slice(2)),
            options,
            signal
          );
          if (method === "renderBlob") return bitmapBlob(r);
          return await createImageBitmap(
            new ImageData(r.rgba, r.width, r.height)
          );
        }
        case "build":
          await b.build(signal, sync);
          return;
        case "search": {
          const controller = new AbortController();
          searches.set(arg, {
            controller,
            it: search(
              b,
              options.query,
              { ...options, signal: controller.signal },
              options.ignoreChineseScript ? chinese.fold : void 0
            )[Symbol.asyncIterator]()
          });
          return;
        }
        case "next": {
          const job = searches.get(arg);
          requireData(job, "搜索已结束");
          const abort = () => job.controller.abort();
          signal.addEventListener("abort", abort, { once: true });
          try {
            const next = await job.it.next();
            if (next.done) searches.delete(arg);
            return next;
          } finally {
            signal.removeEventListener("abort", abort);
          }
        }
        case "stop": {
          const job = searches.get(arg);
          searches.delete(arg);
          job?.controller.abort();
          await job?.it.return?.();
          return;
        }
        case "metrics":
          return b.metrics();
        case "close":
          for (const job of searches.values()) {
            job.controller.abort();
            await job.it.return?.();
          }
          searches.clear();
          await b.flushCache();
          b.close();
          chinese = void 0;
          book = previous = void 0;
          return;
        default:
          throw new EbookError("unsupported", "未知 SDK 操作");
      }
    } finally {
      sync();
    }
  });
  return rpc;
}

// src/pdfium/ranges.ts
var PdfRanges = class {
  constructor(reader, memory, stack, pdf, reopen) {
    this.reader = reader;
    this.memory = memory;
    this.stack = stack;
    this.rewinding = false;
    this.answer = 0;
    this.closed = false;
    // Called from wasm. Only copy to the current heap after the async read has completed.
    this.read = (_ctx, pos, ptr, length) => {
      if (this.rewinding) {
        this.wasm.asyncify_stop_rewind();
        this.rewinding = false;
        return this.answer;
      }
      if (this.closed || this.failure || pos + length > this.reader.size) return 0;
      const key = this.smallReads && length <= 4096 ? pos + ":" + length : "";
      const hit = key && this.smallReads?.get(key);
      if (hit) {
        this.memory().set(hit, ptr);
        return 1;
      }
      const remember = () => {
        if (key)
          this.smallReads?.put(
            key,
            this.memory().slice(ptr, ptr + length),
            length + 64
          );
      };
      const block = 64 * KiB, end = pos + length;
      let cursor = pos;
      function copy(heap, data, base) {
        const n = Math.min(end - cursor, data.length - (cursor - base));
        heap.set(
          data.subarray(cursor - base, cursor - base + n),
          ptr + cursor - pos
        );
        cursor += n;
      }
      while (cursor < end) {
        const base = Math.floor(cursor / block) * block, cached = this.blocks.get(String(base));
        if (!cached) break;
        copy(this.memory(), cached, base);
      }
      if (cursor === end) {
        remember();
        return 1;
      }
      this.wasm.asyncify_start_unwind(this.stack);
      this.waiting = (async () => {
        const ac = new AbortController();
        this.readAbort = ac;
        const ext = this.signal;
        const onExtAbort = () => ac.abort();
        if (ext?.aborted || this.closed) ac.abort();
        else ext?.addEventListener("abort", onExtAbort, { once: true });
        try {
          limit(length <= this.reader.budgets.pdfEngineBytes, "PDF 单次读取过大");
          while (cursor < end) {
            if (this.closed) throw new EbookError("aborted", "PDF 已关闭");
            const base = Math.floor(cursor / block) * block;
            let data = this.blocks.get(String(base));
            if (!data) {
              let stop = base + block;
              while (stop < end && stop < base + 8 * block && !this.blocks.get(String(stop)))
                stop += block;
              data = await this.reader.read(
                base,
                Math.min(stop, this.reader.size) - base,
                ac.signal
              );
              if (this.closed) throw new EbookError("aborted", "PDF 已关闭");
              for (let i2 = 0; i2 < data.length; i2 += block) {
                const part = data.length <= block ? data : data.slice(i2, i2 + block);
                this.blocks.put(String(base + i2), part, part.length);
              }
            }
            copy(this.memory(), data, base);
          }
          remember();
          this.answer = 1;
        } catch (e) {
          this.answer = 0;
          this.failure = e;
        } finally {
          ext?.removeEventListener("abort", onExtAbort);
          if (this.readAbort === ac) this.readAbort = void 0;
        }
      })();
      return 0;
    };
    const cache = Math.min(
      4 * MiB,
      Math.floor(reader.budgets.pdfEngineBytes / 16)
    );
    this.blocks = new Lru(reopen ? cache / 2 : cache);
    if (reopen) this.smallReads = new Lru(cache / 2);
    this.wasm = pdf.pdfium.wasmExports;
    limit(
      typeof this.wasm.asyncify_start_unwind === "function",
      "需要带有 Asyncify 的 PDFium 构建产物"
    );
    const v = new DataView(memory().buffer);
    v.setUint32(stack, stack + 8, true);
    v.setUint32(stack + 4, stack + 256 * KiB, true);
  }
  close() {
    this.closed = true;
    this.readAbort?.abort();
  }
  async invoke(call) {
    check(this.signal);
    this.failure = void 0;
    for (; ; ) {
      const result = call();
      if (!this.waiting) {
        if (this.failure) throw this.failure;
        return result;
      }
      this.wasm.asyncify_stop_unwind();
      await this.waiting;
      this.waiting = void 0;
      this.rewinding = true;
      this.wasm.asyncify_start_rewind(this.stack);
    }
  }
};

// ../../node_modules/.pnpm/@embedpdf+pdfium@2.15.1/node_modules/@embedpdf/pdfium/dist/index.js
var createPdfium = (() => {
  var _scriptName = import.meta.url;
  return (async function(moduleArg = {}) {
    var moduleRtn;
    var Module = moduleArg;
    var readyPromiseResolve, readyPromiseReject;
    var readyPromise = new Promise((resolve, reject) => {
      readyPromiseResolve = resolve;
      readyPromiseReject = reject;
    });
    ["_EPDF_GetMetaKeyCount", "_EPDF_GetMetaKeyName", "_EPDF_GetMetaTrapped", "_EPDF_GetPageBoxByIndex", "_EPDF_GetPageRotationByIndex", "_EPDF_GetPageSizeByIndexNormalized", "_EPDF_HasMetaText", "_EPDF_IsEncrypted", "_EPDF_IsOwnerUnlocked", "_EPDF_LoadPageNormalized", "_EPDF_PNG_EncodeRGBA", "_EPDF_RemoveEncryption", "_EPDF_RenderAnnotBitmap", "_EPDF_RenderAnnotBitmapUnrotated", "_EPDF_SetEncryption", "_EPDF_SetMetaText", "_EPDF_SetMetaTrapped", "_EPDF_UnlockOwnerPermissions", "_EPDFAction_CreateGoTo", "_EPDFAction_CreateGoToNamed", "_EPDFAction_CreateLaunch", "_EPDFAction_CreateRemoteGoToByName", "_EPDFAction_CreateRemoteGoToDest", "_EPDFAction_CreateURI", "_EPDFAnnot_ApplyRedaction", "_EPDFAnnot_ClearBorderEffect", "_EPDFAnnot_ClearColor", "_EPDFAnnot_ClearMKColor", "_EPDFAnnot_ClearRectangleDifferences", "_EPDFAnnot_ExportAppearanceAsDocument", "_EPDFAnnot_ExportMultipleAppearancesAsDocument", "_EPDFAnnot_Flatten", "_EPDFAnnot_GenerateAppearance", "_EPDFAnnot_GenerateAppearanceWithBlend", "_EPDFAnnot_GenerateFormFieldAP", "_EPDFAnnot_GetAPMatrix", "_EPDFAnnot_GetAvailableAppearanceModes", "_EPDFAnnot_GetBlendMode", "_EPDFAnnot_GetBorderDashPattern", "_EPDFAnnot_GetBorderDashPatternCount", "_EPDFAnnot_GetBorderEffect", "_EPDFAnnot_GetBorderStyle", "_EPDFAnnot_GetButtonExportValue", "_EPDFAnnot_GetCalloutLine", "_EPDFAnnot_GetCalloutLineCount", "_EPDFAnnot_GetColor", "_EPDFAnnot_GetDefaultAppearance", "_EPDFAnnot_GetExtendedRotation", "_EPDFAnnot_GetFormFieldObjectNumber", "_EPDFAnnot_GetFormFieldRawValue", "_EPDFAnnot_GetIntent", "_EPDFAnnot_GetLineEndings", "_EPDFAnnot_GetMKColor", "_EPDFAnnot_GetName", "_EPDFAnnot_GetObjectNumber", "_EPDFAnnot_GetOpacity", "_EPDFAnnot_GetOverlayText", "_EPDFAnnot_GetOverlayTextRepeat", "_EPDFAnnot_GetRect", "_EPDFAnnot_GetRectangleDifferences", "_EPDFAnnot_GetReplyType", "_EPDFAnnot_GetRichContent", "_EPDFAnnot_GetRotate", "_EPDFAnnot_GetTextAlignment", "_EPDFAnnot_GetUnrotatedRect", "_EPDFAnnot_GetVerticalAlignment", "_EPDFAnnot_HasAppearanceStream", "_EPDFAnnot_SetAction", "_EPDFAnnot_SetAPMatrix", "_EPDFAnnot_SetAppearanceFromPage", "_EPDFAnnot_SetBorderDashPattern", "_EPDFAnnot_SetBorderEffect", "_EPDFAnnot_SetBorderStyle", "_EPDFAnnot_SetCalloutLine", "_EPDFAnnot_SetColor", "_EPDFAnnot_SetDefaultAppearance", "_EPDFAnnot_SetExtendedRotation", "_EPDFAnnot_SetFormFieldName", "_EPDFAnnot_SetFormFieldOptions", "_EPDFAnnot_SetFormFieldValue", "_EPDFAnnot_SetIntent", "_EPDFAnnot_SetLine", "_EPDFAnnot_SetLineEndings", "_EPDFAnnot_SetLinkedAnnot", "_EPDFAnnot_SetMKColor", "_EPDFAnnot_SetName", "_EPDFAnnot_SetNumberValue", "_EPDFAnnot_SetOpacity", "_EPDFAnnot_SetOverlayText", "_EPDFAnnot_SetOverlayTextRepeat", "_EPDFAnnot_SetRectangleDifferences", "_EPDFAnnot_SetReplyType", "_EPDFAnnot_SetRotate", "_EPDFAnnot_SetTextAlignment", "_EPDFAnnot_SetUnrotatedRect", "_EPDFAnnot_SetVerticalAlignment", "_EPDFAnnot_SetVertices", "_EPDFAnnot_ShareFormField", "_EPDFAnnot_UpdateAppearanceToRect", "_EPDFAttachment_GetDescription", "_EPDFAttachment_GetIntegerValue", "_EPDFAttachment_SetDescription", "_EPDFAttachment_SetSubtype", "_EPDFBookmark_AppendChild", "_EPDFBookmark_Clear", "_EPDFBookmark_ClearTarget", "_EPDFBookmark_Create", "_EPDFBookmark_Delete", "_EPDFBookmark_InsertAfter", "_EPDFBookmark_SetAction", "_EPDFBookmark_SetDest", "_EPDFBookmark_SetTitle", "_EPDFCatalog_GetLanguage", "_EPDFDest_CreateRemoteView", "_EPDFDest_CreateRemoteXYZ", "_EPDFDest_CreateView", "_EPDFDest_CreateXYZ", "_EPDFDoc_GetPageObjectNumberByIndex", "_EPDFDoc_LoadPageByObjectNumber", "_EPDFImageObj_SetJpeg", "_EPDFImageObj_SetPng", "_EPDFNamedDest_Remove", "_EPDFNamedDest_SetDest", "_EPDFPage_ApplyRedactions", "_EPDFPage_CreateAnnot", "_EPDFPage_CreateFormField", "_EPDFPage_GetAnnotByName", "_EPDFPage_GetAnnotByObjectNumber", "_EPDFPage_GetAnnotCountRaw", "_EPDFPage_GetAnnotRaw", "_EPDFPage_GetObjectNumber", "_EPDFPage_MoveAnnots", "_EPDFPage_RemoveAnnot", "_EPDFPage_RemoveAnnotByName", "_EPDFPage_RemoveAnnotByObjectNumber", "_EPDFPage_RemoveAnnotRaw", "_EPDFText_RedactInQuads", "_EPDFText_RedactInRect", "_FORM_CanRedo", "_FORM_CanUndo", "_FORM_DoDocumentAAction", "_FORM_DoDocumentJSAction", "_FORM_DoDocumentOpenAction", "_FORM_DoPageAAction", "_FORM_ForceToKillFocus", "_FORM_GetFocusedAnnot", "_FORM_GetFocusedText", "_FORM_GetSelectedText", "_FORM_IsIndexSelected", "_FORM_OnAfterLoadPage", "_FORM_OnBeforeClosePage", "_FORM_OnChar", "_FORM_OnFocus", "_FORM_OnKeyDown", "_FORM_OnKeyUp", "_FORM_OnLButtonDoubleClick", "_FORM_OnLButtonDown", "_FORM_OnLButtonUp", "_FORM_OnMouseMove", "_FORM_OnMouseWheel", "_FORM_OnRButtonDown", "_FORM_OnRButtonUp", "_FORM_Redo", "_FORM_ReplaceAndKeepSelection", "_FORM_ReplaceSelection", "_FORM_SelectAllText", "_FORM_SetFocusedAnnot", "_FORM_SetIndexSelected", "_FORM_Undo", "_FPDF_AddInstalledFont", "_FPDF_CloseDocument", "_FPDF_ClosePage", "_FPDF_CloseXObject", "_FPDF_CopyViewerPreferences", "_FPDF_CountNamedDests", "_FPDF_CreateClipPath", "_FPDF_CreateNewDocument", "_FPDF_DestroyClipPath", "_FPDF_DestroyLibrary", "_FPDF_DeviceToPage", "_FPDF_DocumentHasValidCrossReferenceTable", "_FPDF_FFLDraw", "_FPDF_FreeDefaultSystemFontInfo", "_FPDF_GetDefaultSystemFontInfo", "_FPDF_GetDefaultTTFMap", "_FPDF_GetDefaultTTFMapCount", "_FPDF_GetDefaultTTFMapEntry", "_FPDF_GetDocPermissions", "_FPDF_GetDocUserPermissions", "_FPDF_GetFileIdentifier", "_FPDF_GetFileVersion", "_FPDF_GetFormType", "_FPDF_GetLastError", "_FPDF_GetMetaText", "_FPDF_GetNamedDest", "_FPDF_GetNamedDestByName", "_FPDF_GetPageAAction", "_FPDF_GetPageBoundingBox", "_FPDF_GetPageCount", "_FPDF_GetPageHeight", "_FPDF_GetPageHeightF", "_FPDF_GetPageLabel", "_FPDF_GetPageSizeByIndex", "_FPDF_GetPageSizeByIndexF", "_FPDF_GetPageWidth", "_FPDF_GetPageWidthF", "_FPDF_GetSecurityHandlerRevision", "_FPDF_GetSignatureCount", "_FPDF_GetSignatureObject", "_FPDF_GetTrailerEnds", "_FPDF_GetXFAPacketContent", "_FPDF_GetXFAPacketCount", "_FPDF_GetXFAPacketName", "_FPDF_ImportNPagesToOne", "_FPDF_ImportPages", "_FPDF_ImportPagesByIndex", "_FPDF_InitLibrary", "_FPDF_InitLibraryWithConfig", "_FPDF_LoadCustomDocument", "_FPDF_LoadDocument", "_FPDF_LoadMemDocument", "_FPDF_LoadMemDocument64", "_FPDF_LoadPage", "_FPDF_LoadXFA", "_FPDF_MovePages", "_FPDF_NewFormObjectFromXObject", "_FPDF_NewXObjectFromPage", "_FPDF_PageToDevice", "_FPDF_RemoveFormFieldHighlight", "_FPDF_RenderPage_Close", "_FPDF_RenderPage_Continue", "_FPDF_RenderPageBitmap", "_FPDF_RenderPageBitmap_Start", "_FPDF_RenderPageBitmapWithColorScheme_Start", "_FPDF_RenderPageBitmapWithMatrix", "_FPDF_SaveAsCopy", "_FPDF_SaveWithVersion", "_FPDF_SetFormFieldHighlightAlpha", "_FPDF_SetFormFieldHighlightColor", "_FPDF_SetSandBoxPolicy", "_FPDF_SetSystemFontInfo", "_FPDF_StructElement_Attr_CountChildren", "_FPDF_StructElement_Attr_GetBlobValue", "_FPDF_StructElement_Attr_GetBooleanValue", "_FPDF_StructElement_Attr_GetChildAtIndex", "_FPDF_StructElement_Attr_GetCount", "_FPDF_StructElement_Attr_GetName", "_FPDF_StructElement_Attr_GetNumberValue", "_FPDF_StructElement_Attr_GetStringValue", "_FPDF_StructElement_Attr_GetType", "_FPDF_StructElement_Attr_GetValue", "_FPDF_StructElement_CountChildren", "_FPDF_StructElement_GetActualText", "_FPDF_StructElement_GetAltText", "_FPDF_StructElement_GetAttributeAtIndex", "_FPDF_StructElement_GetAttributeCount", "_FPDF_StructElement_GetChildAtIndex", "_FPDF_StructElement_GetChildMarkedContentID", "_FPDF_StructElement_GetID", "_FPDF_StructElement_GetLang", "_FPDF_StructElement_GetMarkedContentID", "_FPDF_StructElement_GetMarkedContentIdAtIndex", "_FPDF_StructElement_GetMarkedContentIdCount", "_FPDF_StructElement_GetObjType", "_FPDF_StructElement_GetParent", "_FPDF_StructElement_GetStringAttribute", "_FPDF_StructElement_GetTitle", "_FPDF_StructElement_GetType", "_FPDF_StructTree_Close", "_FPDF_StructTree_CountChildren", "_FPDF_StructTree_GetChildAtIndex", "_FPDF_StructTree_GetForPage", "_FPDF_VIEWERREF_GetDuplex", "_FPDF_VIEWERREF_GetName", "_FPDF_VIEWERREF_GetNumCopies", "_FPDF_VIEWERREF_GetPrintPageRange", "_FPDF_VIEWERREF_GetPrintPageRangeCount", "_FPDF_VIEWERREF_GetPrintPageRangeElement", "_FPDF_VIEWERREF_GetPrintScaling", "_FPDFAction_GetDest", "_FPDFAction_GetFilePath", "_FPDFAction_GetType", "_FPDFAction_GetURIPath", "_FPDFAnnot_AddFileAttachment", "_FPDFAnnot_AddInkStroke", "_FPDFAnnot_AppendAttachmentPoints", "_FPDFAnnot_AppendObject", "_FPDFAnnot_CountAttachmentPoints", "_FPDFAnnot_GetAP", "_FPDFAnnot_GetAttachmentPoints", "_FPDFAnnot_GetBorder", "_FPDFAnnot_GetColor", "_FPDFAnnot_GetFileAttachment", "_FPDFAnnot_GetFlags", "_FPDFAnnot_GetFocusableSubtypes", "_FPDFAnnot_GetFocusableSubtypesCount", "_FPDFAnnot_GetFontColor", "_FPDFAnnot_GetFontSize", "_FPDFAnnot_GetFormAdditionalActionJavaScript", "_FPDFAnnot_GetFormControlCount", "_FPDFAnnot_GetFormControlIndex", "_FPDFAnnot_GetFormFieldAlternateName", "_FPDFAnnot_GetFormFieldAtPoint", "_FPDFAnnot_GetFormFieldExportValue", "_FPDFAnnot_GetFormFieldFlags", "_FPDFAnnot_GetFormFieldName", "_FPDFAnnot_GetFormFieldType", "_FPDFAnnot_GetFormFieldValue", "_FPDFAnnot_GetInkListCount", "_FPDFAnnot_GetInkListPath", "_FPDFAnnot_GetLine", "_FPDFAnnot_GetLink", "_FPDFAnnot_GetLinkedAnnot", "_FPDFAnnot_GetNumberValue", "_FPDFAnnot_GetObject", "_FPDFAnnot_GetObjectCount", "_FPDFAnnot_GetOptionCount", "_FPDFAnnot_GetOptionLabel", "_FPDFAnnot_GetRect", "_FPDFAnnot_GetStringValue", "_FPDFAnnot_GetSubtype", "_FPDFAnnot_GetValueType", "_FPDFAnnot_GetVertices", "_FPDFAnnot_HasAttachmentPoints", "_FPDFAnnot_HasKey", "_FPDFAnnot_IsChecked", "_FPDFAnnot_IsObjectSupportedSubtype", "_FPDFAnnot_IsOptionSelected", "_FPDFAnnot_IsSupportedSubtype", "_FPDFAnnot_RemoveInkList", "_FPDFAnnot_RemoveObject", "_FPDFAnnot_SetAP", "_FPDFAnnot_SetAttachmentPoints", "_FPDFAnnot_SetBorder", "_FPDFAnnot_SetColor", "_FPDFAnnot_SetFlags", "_FPDFAnnot_SetFocusableSubtypes", "_FPDFAnnot_SetFontColor", "_FPDFAnnot_SetFormFieldFlags", "_FPDFAnnot_SetRect", "_FPDFAnnot_SetStringValue", "_FPDFAnnot_SetURI", "_FPDFAnnot_UpdateObject", "_FPDFAttachment_GetFile", "_FPDFAttachment_GetName", "_FPDFAttachment_GetStringValue", "_FPDFAttachment_GetSubtype", "_FPDFAttachment_GetValueType", "_FPDFAttachment_HasKey", "_FPDFAttachment_SetFile", "_FPDFAttachment_SetStringValue", "_FPDFAvail_Create", "_FPDFAvail_Destroy", "_FPDFAvail_GetDocument", "_FPDFAvail_GetFirstPageNum", "_FPDFAvail_IsDocAvail", "_FPDFAvail_IsFormAvail", "_FPDFAvail_IsLinearized", "_FPDFAvail_IsPageAvail", "_FPDFBitmap_Create", "_FPDFBitmap_CreateEx", "_FPDFBitmap_Destroy", "_FPDFBitmap_FillRect", "_FPDFBitmap_GetBuffer", "_FPDFBitmap_GetFormat", "_FPDFBitmap_GetHeight", "_FPDFBitmap_GetStride", "_FPDFBitmap_GetWidth", "_FPDFBookmark_Find", "_FPDFBookmark_GetAction", "_FPDFBookmark_GetCount", "_FPDFBookmark_GetDest", "_FPDFBookmark_GetFirstChild", "_FPDFBookmark_GetNextSibling", "_FPDFBookmark_GetTitle", "_FPDFCatalog_GetLanguage", "_FPDFCatalog_IsTagged", "_FPDFCatalog_SetLanguage", "_FPDFClipPath_CountPaths", "_FPDFClipPath_CountPathSegments", "_FPDFClipPath_GetPathSegment", "_FPDFDest_GetDestPageIndex", "_FPDFDest_GetLocationInPage", "_FPDFDest_GetView", "_FPDFDoc_AddAttachment", "_FPDFDoc_CloseJavaScriptAction", "_FPDFDoc_DeleteAttachment", "_FPDFDOC_ExitFormFillEnvironment", "_FPDFDoc_GetAttachment", "_FPDFDoc_GetAttachmentCount", "_FPDFDoc_GetJavaScriptAction", "_FPDFDoc_GetJavaScriptActionCount", "_FPDFDoc_GetPageMode", "_FPDFDOC_InitFormFillEnvironment", "_FPDFFont_Close", "_FPDFFont_GetAscent", "_FPDFFont_GetBaseFontName", "_FPDFFont_GetDescent", "_FPDFFont_GetFamilyName", "_FPDFFont_GetFlags", "_FPDFFont_GetFontData", "_FPDFFont_GetGlyphPath", "_FPDFFont_GetGlyphWidth", "_FPDFFont_GetIsEmbedded", "_FPDFFont_GetItalicAngle", "_FPDFFont_GetWeight", "_FPDFFormObj_CountObjects", "_FPDFFormObj_GetObject", "_FPDFFormObj_RemoveObject", "_FPDFGlyphPath_CountGlyphSegments", "_FPDFGlyphPath_GetGlyphPathSegment", "_FPDFImageObj_GetBitmap", "_FPDFImageObj_GetIccProfileDataDecoded", "_FPDFImageObj_GetImageDataDecoded", "_FPDFImageObj_GetImageDataRaw", "_FPDFImageObj_GetImageFilter", "_FPDFImageObj_GetImageFilterCount", "_FPDFImageObj_GetImageMetadata", "_FPDFImageObj_GetImagePixelSize", "_FPDFImageObj_GetRenderedBitmap", "_FPDFImageObj_LoadJpegFile", "_FPDFImageObj_LoadJpegFileInline", "_FPDFImageObj_SetBitmap", "_FPDFImageObj_SetMatrix", "_FPDFJavaScriptAction_GetName", "_FPDFJavaScriptAction_GetScript", "_FPDFLink_CloseWebLinks", "_FPDFLink_CountQuadPoints", "_FPDFLink_CountRects", "_FPDFLink_CountWebLinks", "_FPDFLink_Enumerate", "_FPDFLink_GetAction", "_FPDFLink_GetAnnot", "_FPDFLink_GetAnnotRect", "_FPDFLink_GetDest", "_FPDFLink_GetLinkAtPoint", "_FPDFLink_GetLinkZOrderAtPoint", "_FPDFLink_GetQuadPoints", "_FPDFLink_GetRect", "_FPDFLink_GetTextRange", "_FPDFLink_GetURL", "_FPDFLink_LoadWebLinks", "_FPDFPage_CloseAnnot", "_FPDFPage_CountObjects", "_FPDFPage_CreateAnnot", "_FPDFPage_Delete", "_FPDFPage_Flatten", "_FPDFPage_FormFieldZOrderAtPoint", "_FPDFPage_GenerateContent", "_FPDFPage_GetAnnot", "_FPDFPage_GetAnnotCount", "_FPDFPage_GetAnnotIndex", "_FPDFPage_GetArtBox", "_FPDFPage_GetBleedBox", "_FPDFPage_GetCropBox", "_FPDFPage_GetDecodedThumbnailData", "_FPDFPage_GetMediaBox", "_FPDFPage_GetObject", "_FPDFPage_GetRawThumbnailData", "_FPDFPage_GetRotation", "_FPDFPage_GetThumbnailAsBitmap", "_FPDFPage_GetTrimBox", "_FPDFPage_HasFormFieldAtPoint", "_FPDFPage_HasTransparency", "_FPDFPage_InsertClipPath", "_FPDFPage_InsertObject", "_FPDFPage_InsertObjectAtIndex", "_FPDFPage_New", "_FPDFPage_RemoveAnnot", "_FPDFPage_RemoveObject", "_FPDFPage_SetArtBox", "_FPDFPage_SetBleedBox", "_FPDFPage_SetCropBox", "_FPDFPage_SetMediaBox", "_FPDFPage_SetRotation", "_FPDFPage_SetTrimBox", "_FPDFPage_TransformAnnots", "_FPDFPage_TransFormWithClip", "_FPDFPageObj_AddMark", "_FPDFPageObj_CountMarks", "_FPDFPageObj_CreateNewPath", "_FPDFPageObj_CreateNewRect", "_FPDFPageObj_CreateTextObj", "_FPDFPageObj_Destroy", "_FPDFPageObj_GetBounds", "_FPDFPageObj_GetClipPath", "_FPDFPageObj_GetDashArray", "_FPDFPageObj_GetDashCount", "_FPDFPageObj_GetDashPhase", "_FPDFPageObj_GetFillColor", "_FPDFPageObj_GetIsActive", "_FPDFPageObj_GetLineCap", "_FPDFPageObj_GetLineJoin", "_FPDFPageObj_GetMark", "_FPDFPageObj_GetMarkedContentID", "_FPDFPageObj_GetMatrix", "_FPDFPageObj_GetRotatedBounds", "_FPDFPageObj_GetStrokeColor", "_FPDFPageObj_GetStrokeWidth", "_FPDFPageObj_GetType", "_FPDFPageObj_HasTransparency", "_FPDFPageObj_NewImageObj", "_FPDFPageObj_NewTextObj", "_FPDFPageObj_RemoveMark", "_FPDFPageObj_SetBlendMode", "_FPDFPageObj_SetDashArray", "_FPDFPageObj_SetDashPhase", "_FPDFPageObj_SetFillColor", "_FPDFPageObj_SetIsActive", "_FPDFPageObj_SetLineCap", "_FPDFPageObj_SetLineJoin", "_FPDFPageObj_SetMatrix", "_FPDFPageObj_SetStrokeColor", "_FPDFPageObj_SetStrokeWidth", "_FPDFPageObj_Transform", "_FPDFPageObj_TransformClipPath", "_FPDFPageObj_TransformF", "_FPDFPageObjMark_CountParams", "_FPDFPageObjMark_GetName", "_FPDFPageObjMark_GetParamBlobValue", "_FPDFPageObjMark_GetParamFloatValue", "_FPDFPageObjMark_GetParamIntValue", "_FPDFPageObjMark_GetParamKey", "_FPDFPageObjMark_GetParamStringValue", "_FPDFPageObjMark_GetParamValueType", "_FPDFPageObjMark_RemoveParam", "_FPDFPageObjMark_SetBlobParam", "_FPDFPageObjMark_SetFloatParam", "_FPDFPageObjMark_SetIntParam", "_FPDFPageObjMark_SetStringParam", "_FPDFPath_BezierTo", "_FPDFPath_Close", "_FPDFPath_CountSegments", "_FPDFPath_GetDrawMode", "_FPDFPath_GetPathSegment", "_FPDFPath_LineTo", "_FPDFPath_MoveTo", "_FPDFPath_SetDrawMode", "_FPDFPathSegment_GetClose", "_FPDFPathSegment_GetPoint", "_FPDFPathSegment_GetType", "_FPDFSignatureObj_GetByteRange", "_FPDFSignatureObj_GetContents", "_FPDFSignatureObj_GetDocMDPPermission", "_FPDFSignatureObj_GetReason", "_FPDFSignatureObj_GetSubFilter", "_FPDFSignatureObj_GetTime", "_FPDFText_ClosePage", "_FPDFText_CountChars", "_FPDFText_CountRects", "_FPDFText_FindClose", "_FPDFText_FindNext", "_FPDFText_FindPrev", "_FPDFText_FindStart", "_FPDFText_GetBoundedText", "_FPDFText_GetCharAngle", "_FPDFText_GetCharBox", "_FPDFText_GetCharIndexAtPos", "_FPDFText_GetCharIndexFromTextIndex", "_FPDFText_GetCharOrigin", "_FPDFText_GetFillColor", "_FPDFText_GetFontInfo", "_FPDFText_GetFontSize", "_FPDFText_GetFontWeight", "_FPDFText_GetLooseCharBox", "_FPDFText_GetMatrix", "_FPDFText_GetRect", "_FPDFText_GetSchCount", "_FPDFText_GetSchResultIndex", "_FPDFText_GetStrokeColor", "_FPDFText_GetText", "_FPDFText_GetTextIndexFromCharIndex", "_FPDFText_GetTextObject", "_FPDFText_GetUnicode", "_FPDFText_HasUnicodeMapError", "_FPDFText_IsGenerated", "_FPDFText_IsHyphen", "_FPDFText_LoadCidType2Font", "_FPDFText_LoadFont", "_FPDFText_LoadPage", "_FPDFText_LoadStandardFont", "_FPDFText_SetCharcodes", "_FPDFText_SetText", "_FPDFTextObj_GetFont", "_FPDFTextObj_GetFontSize", "_FPDFTextObj_GetRenderedBitmap", "_FPDFTextObj_GetText", "_FPDFTextObj_GetTextRenderMode", "_FPDFTextObj_SetTextRenderMode", "_PDFiumExt_CloseFileWriter", "_PDFiumExt_CloseFormFillInfo", "_PDFiumExt_ExitFormFillEnvironment", "_PDFiumExt_GetFileWriterData", "_PDFiumExt_GetFileWriterSize", "_PDFiumExt_Init", "_PDFiumExt_InitFormFillEnvironment", "_PDFiumExt_OpenFileWriter", "_PDFiumExt_OpenFormFillInfo", "_PDFiumExt_SaveAsCopy", "_malloc", "_free", "_memory", "___indirect_function_table", "onRuntimeInitialized"].forEach((prop) => {
      if (!Object.getOwnPropertyDescriptor(readyPromise, prop)) {
        Object.defineProperty(readyPromise, prop, {
          get: () => abort("You are getting " + prop + " on the Promise object, instead of the instance. Use .then() to get called back with the instance, see the MODULARIZE docs in src/settings.js"),
          set: () => abort("You are setting " + prop + " on the Promise object, instead of the instance. Use .then() to get called back with the instance, see the MODULARIZE docs in src/settings.js")
        });
      }
    });
    var ENVIRONMENT_IS_WEB = typeof window == "object";
    var ENVIRONMENT_IS_WORKER = typeof importScripts == "function";
    var ENVIRONMENT_IS_NODE = typeof process == "object" && typeof process.versions == "object" && typeof process.versions.node == "string" && process.type != "renderer";
    var ENVIRONMENT_IS_SHELL = !ENVIRONMENT_IS_WEB && !ENVIRONMENT_IS_NODE && !ENVIRONMENT_IS_WORKER;
    if (ENVIRONMENT_IS_NODE) {
      const { createRequire: createRequire2 } = await import("module");
      let dirname = import.meta.url;
      if (dirname.startsWith("data:")) {
        dirname = "/";
      }
      var require3 = createRequire2(dirname);
    }
    var moduleOverrides = Object.assign({}, Module);
    var thisProgram = "./this.program";
    var scriptDirectory = "";
    function locateFile(path) {
      if (Module["locateFile"]) {
        return Module["locateFile"](path, scriptDirectory);
      }
      return scriptDirectory + path;
    }
    var readAsync, readBinary;
    if (ENVIRONMENT_IS_NODE) {
      if (typeof process == "undefined" || !process.release || process.release.name !== "node") throw new Error("not compiled for this environment (did you build to HTML and try to run it not on the web, or set ENVIRONMENT to something - like node - and run it someplace else - like on the web?)");
      var nodeVersion = process.versions.node;
      var numericVersion = nodeVersion.split(".").slice(0, 3);
      numericVersion = numericVersion[0] * 1e4 + numericVersion[1] * 100 + numericVersion[2].split("-")[0] * 1;
      if (numericVersion < 16e4) {
        throw new Error("This emscripten-generated code requires node v16.0.0 (detected v" + nodeVersion + ")");
      }
      var fs = require3("fs");
      var nodePath = require3("path");
      if (!import.meta.url.startsWith("data:")) {
        scriptDirectory = nodePath.dirname(require3("url").fileURLToPath(import.meta.url)) + "/";
      }
      readBinary = (filename) => {
        filename = isFileURI(filename) ? new URL(filename) : nodePath.normalize(filename);
        var ret = fs.readFileSync(filename);
        assert(ret.buffer);
        return ret;
      };
      readAsync = (filename, binary = true) => {
        filename = isFileURI(filename) ? new URL(filename) : nodePath.normalize(filename);
        return new Promise((resolve, reject) => {
          fs.readFile(filename, binary ? void 0 : "utf8", (err3, data) => {
            if (err3) reject(err3);
            else resolve(binary ? data.buffer : data);
          });
        });
      };
      if (!Module["thisProgram"] && process.argv.length > 1) {
        thisProgram = process.argv[1].replace(/\\/g, "/");
      }
      process.argv.slice(2);
    } else if (ENVIRONMENT_IS_SHELL) {
      if (typeof process == "object" && typeof require3 === "function" || typeof window == "object" || typeof importScripts == "function") throw new Error("not compiled for this environment (did you build to HTML and try to run it not on the web, or set ENVIRONMENT to something - like node - and run it someplace else - like on the web?)");
      readBinary = (f) => {
        if (typeof readbuffer == "function") {
          return new Uint8Array(readbuffer(f));
        }
        let data = read(f, "binary");
        assert(typeof data == "object");
        return data;
      };
      readAsync = (f) => {
        return new Promise((resolve, reject) => {
          setTimeout(() => resolve(readBinary(f)));
        });
      };
      globalThis.clearTimeout ??= (id) => {
      };
      globalThis.setTimeout ??= (f) => typeof f == "function" ? f() : abort();
      if (typeof print != "undefined") {
        globalThis.console ??= /** @type{!Console} */
        {};
        console.log = /** @type{!function(this:Console, ...*): undefined} */
        print;
        console.warn = console.error = /** @type{!function(this:Console, ...*): undefined} */
        globalThis.printErr ?? print;
      }
    } else if (ENVIRONMENT_IS_WEB || ENVIRONMENT_IS_WORKER) {
      if (ENVIRONMENT_IS_WORKER) {
        scriptDirectory = self.location.href;
      } else if (typeof document != "undefined" && document.currentScript) {
        scriptDirectory = document.currentScript.src;
      }
      if (_scriptName) {
        scriptDirectory = _scriptName;
      }
      if (scriptDirectory.startsWith("blob:")) {
        scriptDirectory = "";
      } else {
        scriptDirectory = scriptDirectory.substr(0, scriptDirectory.replace(/[?#].*/, "").lastIndexOf("/") + 1);
      }
      if (!(typeof window == "object" || typeof importScripts == "function")) throw new Error("not compiled for this environment (did you build to HTML and try to run it not on the web, or set ENVIRONMENT to something - like node - and run it someplace else - like on the web?)");
      {
        if (ENVIRONMENT_IS_WORKER) {
          readBinary = (url) => {
            var xhr = new XMLHttpRequest();
            xhr.open("GET", url, false);
            xhr.responseType = "arraybuffer";
            xhr.send(null);
            return new Uint8Array(
              /** @type{!ArrayBuffer} */
              xhr.response
            );
          };
        }
        readAsync = (url) => {
          assert(!isFileURI(url), "readAsync does not work with file:// URLs");
          return fetch(url, { credentials: "same-origin" }).then((response) => {
            if (response.ok) {
              return response.arrayBuffer();
            }
            return Promise.reject(new Error(response.status + " : " + response.url));
          });
        };
      }
    } else {
      throw new Error("environment detection error");
    }
    var out = Module["print"] || console.log.bind(console);
    var err2 = Module["printErr"] || console.error.bind(console);
    Object.assign(Module, moduleOverrides);
    moduleOverrides = null;
    checkIncomingModuleAPI();
    if (Module["arguments"]) Module["arguments"];
    legacyModuleProp("arguments", "arguments_");
    if (Module["thisProgram"]) thisProgram = Module["thisProgram"];
    legacyModuleProp("thisProgram", "thisProgram");
    assert(typeof Module["memoryInitializerPrefixURL"] == "undefined", "Module.memoryInitializerPrefixURL option was removed, use Module.locateFile instead");
    assert(typeof Module["pthreadMainPrefixURL"] == "undefined", "Module.pthreadMainPrefixURL option was removed, use Module.locateFile instead");
    assert(typeof Module["cdInitializerPrefixURL"] == "undefined", "Module.cdInitializerPrefixURL option was removed, use Module.locateFile instead");
    assert(typeof Module["filePackagePrefixURL"] == "undefined", "Module.filePackagePrefixURL option was removed, use Module.locateFile instead");
    assert(typeof Module["read"] == "undefined", "Module.read option was removed");
    assert(typeof Module["readAsync"] == "undefined", "Module.readAsync option was removed (modify readAsync in JS)");
    assert(typeof Module["readBinary"] == "undefined", "Module.readBinary option was removed (modify readBinary in JS)");
    assert(typeof Module["setWindowTitle"] == "undefined", "Module.setWindowTitle option was removed (modify emscripten_set_window_title in JS)");
    assert(typeof Module["TOTAL_MEMORY"] == "undefined", "Module.TOTAL_MEMORY has been renamed Module.INITIAL_MEMORY");
    legacyModuleProp("asm", "wasmExports");
    legacyModuleProp("readAsync", "readAsync");
    legacyModuleProp("readBinary", "readBinary");
    legacyModuleProp("setWindowTitle", "setWindowTitle");
    var wasmBinary = Module["wasmBinary"];
    legacyModuleProp("wasmBinary", "wasmBinary");
    if (typeof WebAssembly != "object") {
      err2("no native wasm support detected");
    }
    var wasmMemory;
    var ABORT = false;
    function assert(condition, text) {
      if (!condition) {
        abort("Assertion failed" + (text ? ": " + text : ""));
      }
    }
    var HEAP8, HEAPU8, HEAP16, HEAPU16, HEAP32, HEAPU32, HEAPF32, HEAPF64;
    function updateMemoryViews() {
      var b = wasmMemory.buffer;
      Module["HEAP8"] = HEAP8 = new Int8Array(b);
      Module["HEAP16"] = HEAP16 = new Int16Array(b);
      Module["HEAPU8"] = HEAPU8 = new Uint8Array(b);
      Module["HEAPU16"] = HEAPU16 = new Uint16Array(b);
      Module["HEAP32"] = HEAP32 = new Int32Array(b);
      Module["HEAPU32"] = HEAPU32 = new Uint32Array(b);
      Module["HEAPF32"] = HEAPF32 = new Float32Array(b);
      Module["HEAPF64"] = HEAPF64 = new Float64Array(b);
    }
    assert(!Module["STACK_SIZE"], "STACK_SIZE can no longer be set at runtime.  Use -sSTACK_SIZE at link time");
    assert(
      typeof Int32Array != "undefined" && typeof Float64Array !== "undefined" && Int32Array.prototype.subarray != void 0 && Int32Array.prototype.set != void 0,
      "JS engine does not provide full typed array support"
    );
    assert(!Module["wasmMemory"], "Use of `wasmMemory` detected.  Use -sIMPORTED_MEMORY to define wasmMemory externally");
    assert(!Module["INITIAL_MEMORY"], "Detected runtime INITIAL_MEMORY setting.  Use -sIMPORTED_MEMORY to define wasmMemory dynamically");
    function writeStackCookie() {
      var max2 = _emscripten_stack_get_end();
      assert((max2 & 3) == 0);
      if (max2 == 0) {
        max2 += 4;
      }
      HEAPU32[max2 >> 2] = 34821223;
      HEAPU32[max2 + 4 >> 2] = 2310721022;
      HEAPU32[0 >> 2] = 1668509029;
    }
    function checkStackCookie() {
      if (ABORT) return;
      var max2 = _emscripten_stack_get_end();
      if (max2 == 0) {
        max2 += 4;
      }
      var cookie1 = HEAPU32[max2 >> 2];
      var cookie2 = HEAPU32[max2 + 4 >> 2];
      if (cookie1 != 34821223 || cookie2 != 2310721022) {
        abort(`Stack overflow! Stack cookie has been overwritten at ${ptrToString(max2)}, expected hex dwords 0x89BACDFE and 0x2135467, but received ${ptrToString(cookie2)} ${ptrToString(cookie1)}`);
      }
      if (HEAPU32[0 >> 2] != 1668509029) {
        abort("Runtime error: The application has corrupted its heap memory area (address zero)!");
      }
    }
    var __ATPRERUN__ = [];
    var __ATINIT__ = [];
    var __ATPOSTRUN__ = [];
    var runtimeInitialized = false;
    function preRun() {
      var preRuns = Module["preRun"];
      if (preRuns) {
        if (typeof preRuns == "function") preRuns = [preRuns];
        preRuns.forEach(addOnPreRun);
      }
      callRuntimeCallbacks(__ATPRERUN__);
    }
    function initRuntime() {
      assert(!runtimeInitialized);
      runtimeInitialized = true;
      checkStackCookie();
      if (!Module["noFSInit"] && !FS.initialized)
        FS.init();
      FS.ignorePermissions = false;
      callRuntimeCallbacks(__ATINIT__);
    }
    function postRun() {
      checkStackCookie();
      var postRuns = Module["postRun"];
      if (postRuns) {
        if (typeof postRuns == "function") postRuns = [postRuns];
        postRuns.forEach(addOnPostRun);
      }
      callRuntimeCallbacks(__ATPOSTRUN__);
    }
    function addOnPreRun(cb) {
      __ATPRERUN__.unshift(cb);
    }
    function addOnInit(cb) {
      __ATINIT__.unshift(cb);
    }
    function addOnPostRun(cb) {
      __ATPOSTRUN__.unshift(cb);
    }
    assert(Math.imul, "This browser does not support Math.imul(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill");
    assert(Math.fround, "This browser does not support Math.fround(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill");
    assert(Math.clz32, "This browser does not support Math.clz32(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill");
    assert(Math.trunc, "This browser does not support Math.trunc(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill");
    var runDependencies = 0;
    var runDependencyWatcher = null;
    var dependenciesFulfilled = null;
    var runDependencyTracking = {};
    function getUniqueRunDependency(id) {
      var orig = id;
      while (1) {
        if (!runDependencyTracking[id]) return id;
        id = orig + Math.random();
      }
    }
    function addRunDependency(id) {
      runDependencies++;
      Module["monitorRunDependencies"]?.(runDependencies);
      if (id) {
        assert(!runDependencyTracking[id]);
        runDependencyTracking[id] = 1;
        if (runDependencyWatcher === null && typeof setInterval != "undefined") {
          runDependencyWatcher = setInterval(() => {
            if (ABORT) {
              clearInterval(runDependencyWatcher);
              runDependencyWatcher = null;
              return;
            }
            var shown = false;
            for (var dep in runDependencyTracking) {
              if (!shown) {
                shown = true;
                err2("still waiting on run dependencies:");
              }
              err2(`dependency: ${dep}`);
            }
            if (shown) {
              err2("(end of list)");
            }
          }, 1e4);
        }
      } else {
        err2("warning: run dependency added without ID");
      }
    }
    function removeRunDependency(id) {
      runDependencies--;
      Module["monitorRunDependencies"]?.(runDependencies);
      if (id) {
        assert(runDependencyTracking[id]);
        delete runDependencyTracking[id];
      } else {
        err2("warning: run dependency removed without ID");
      }
      if (runDependencies == 0) {
        if (runDependencyWatcher !== null) {
          clearInterval(runDependencyWatcher);
          runDependencyWatcher = null;
        }
        if (dependenciesFulfilled) {
          var callback = dependenciesFulfilled;
          dependenciesFulfilled = null;
          callback();
        }
      }
    }
    function abort(what) {
      Module["onAbort"]?.(what);
      what = "Aborted(" + what + ")";
      err2(what);
      ABORT = true;
      var e = new WebAssembly.RuntimeError(what);
      readyPromiseReject(e);
      throw e;
    }
    var dataURIPrefix = "data:application/octet-stream;base64,";
    var isDataURI = (filename) => filename.startsWith(dataURIPrefix);
    var isFileURI = (filename) => filename.startsWith("file://");
    function createExportWrapper(name, nargs) {
      return (...args) => {
        assert(runtimeInitialized, `native function \`${name}\` called before runtime initialization`);
        var f = wasmExports[name];
        assert(f, `exported native function \`${name}\` not found`);
        assert(args.length <= nargs, `native function \`${name}\` called with ${args.length} args but expects ${nargs}`);
        return f(...args);
      };
    }
    function findWasmBinary() {
      if (Module["locateFile"]) {
        var f = "pdfium.wasm";
        if (!isDataURI(f)) {
          return locateFile(f);
        }
        return f;
      }
      if (ENVIRONMENT_IS_SHELL)
        return "pdfium.wasm";
      return new URL("pdfium.wasm", import.meta.url).href;
    }
    var wasmBinaryFile;
    function getBinarySync(file) {
      if (file == wasmBinaryFile && wasmBinary) {
        return new Uint8Array(wasmBinary);
      }
      if (readBinary) {
        return readBinary(file);
      }
      throw "both async and sync fetching of the wasm failed";
    }
    function getBinaryPromise(binaryFile) {
      if (!wasmBinary) {
        return readAsync(binaryFile).then(
          (response) => new Uint8Array(
            /** @type{!ArrayBuffer} */
            response
          ),
          // Fall back to getBinarySync if readAsync fails
          () => getBinarySync(binaryFile)
        );
      }
      return Promise.resolve().then(() => getBinarySync(binaryFile));
    }
    function instantiateArrayBuffer(binaryFile, imports, receiver) {
      return getBinaryPromise(binaryFile).then((binary) => {
        return WebAssembly.instantiate(binary, imports);
      }).then(receiver, (reason) => {
        err2(`failed to asynchronously prepare wasm: ${reason}`);
        if (isFileURI(wasmBinaryFile)) {
          err2(`warning: Loading from a file URI (${wasmBinaryFile}) is not supported in most browsers. See https://emscripten.org/docs/getting_started/FAQ.html#how-do-i-run-a-local-webserver-for-testing-why-does-my-program-stall-in-downloading-or-preparing`);
        }
        abort(reason);
      });
    }
    function instantiateAsync(binary, binaryFile, imports, callback) {
      if (!binary && typeof WebAssembly.instantiateStreaming == "function" && !isDataURI(binaryFile) && // Avoid instantiateStreaming() on Node.js environment for now, as while
      // Node.js v18.1.0 implements it, it does not have a full fetch()
      // implementation yet.
      //
      // Reference:
      //   https://github.com/emscripten-core/emscripten/pull/16917
      !ENVIRONMENT_IS_NODE && typeof fetch == "function") {
        return fetch(binaryFile, { credentials: "same-origin" }).then((response) => {
          var result = WebAssembly.instantiateStreaming(response, imports);
          return result.then(
            callback,
            function(reason) {
              err2(`wasm streaming compile failed: ${reason}`);
              err2("falling back to ArrayBuffer instantiation");
              return instantiateArrayBuffer(binaryFile, imports, callback);
            }
          );
        });
      }
      return instantiateArrayBuffer(binaryFile, imports, callback);
    }
    function getWasmImports() {
      return {
        "env": wasmImports,
        "wasi_snapshot_preview1": wasmImports
      };
    }
    function createWasm() {
      var info = getWasmImports();
      function receiveInstance(instance, module) {
        wasmExports = instance.exports;
        Module["wasmExports"] = wasmExports;
        wasmMemory = wasmExports["memory"];
        assert(wasmMemory, "memory not found in wasm exports");
        updateMemoryViews();
        wasmTable = wasmExports["__indirect_function_table"];
        assert(wasmTable, "table not found in wasm exports");
        addOnInit(wasmExports["__wasm_call_ctors"]);
        removeRunDependency("wasm-instantiate");
        return wasmExports;
      }
      addRunDependency("wasm-instantiate");
      var trueModule = Module;
      function receiveInstantiationResult(result) {
        assert(Module === trueModule, "the Module object should not be replaced during async compilation - perhaps the order of HTML elements is wrong?");
        trueModule = null;
        receiveInstance(result["instance"]);
      }
      if (Module["instantiateWasm"]) {
        try {
          return Module["instantiateWasm"](info, receiveInstance);
        } catch (e) {
          err2(`Module.instantiateWasm callback failed with error: ${e}`);
          readyPromiseReject(e);
        }
      }
      wasmBinaryFile ??= findWasmBinary();
      instantiateAsync(wasmBinary, wasmBinaryFile, info, receiveInstantiationResult).catch(readyPromiseReject);
      return {};
    }
    var tempDouble;
    var tempI64;
    (() => {
      var h16 = new Int16Array(1);
      var h8 = new Int8Array(h16.buffer);
      h16[0] = 25459;
      if (h8[0] !== 115 || h8[1] !== 99) throw "Runtime error: expected the system to be little-endian! (Run with -sSUPPORT_BIG_ENDIAN to bypass)";
    })();
    if (Module["ENVIRONMENT"]) {
      throw new Error("Module.ENVIRONMENT has been deprecated. To force the environment, use the ENVIRONMENT compile-time option (for example, -sENVIRONMENT=web or -sENVIRONMENT=node)");
    }
    function legacyModuleProp(prop, newName, incoming = true) {
      if (!Object.getOwnPropertyDescriptor(Module, prop)) {
        Object.defineProperty(Module, prop, {
          configurable: true,
          get() {
            let extra = incoming ? " (the initial value can be provided on Module, but after startup the value is only looked for on a local variable of that name)" : "";
            abort(`\`Module.${prop}\` has been replaced by \`${newName}\`` + extra);
          }
        });
      }
    }
    function ignoredModuleProp(prop) {
      if (Object.getOwnPropertyDescriptor(Module, prop)) {
        abort(`\`Module.${prop}\` was supplied but \`${prop}\` not included in INCOMING_MODULE_JS_API`);
      }
    }
    function isExportedByForceFilesystem(name) {
      return name === "FS_createPath" || name === "FS_createDataFile" || name === "FS_createPreloadedFile" || name === "FS_unlink" || name === "addRunDependency" || // The old FS has some functionality that WasmFS lacks.
      name === "FS_createLazyFile" || name === "FS_createDevice" || name === "removeRunDependency";
    }
    function hookGlobalSymbolAccess(sym, func) {
      if (typeof globalThis != "undefined" && !Object.getOwnPropertyDescriptor(globalThis, sym)) {
        Object.defineProperty(globalThis, sym, {
          configurable: true,
          get() {
            func();
            return void 0;
          }
        });
      }
    }
    function missingGlobal(sym, msg) {
      hookGlobalSymbolAccess(sym, () => {
        warnOnce(`\`${sym}\` is not longer defined by emscripten. ${msg}`);
      });
    }
    missingGlobal("buffer", "Please use HEAP8.buffer or wasmMemory.buffer");
    missingGlobal("asm", "Please use wasmExports instead");
    function missingLibrarySymbol(sym) {
      hookGlobalSymbolAccess(sym, () => {
        var msg = `\`${sym}\` is a library symbol and not included by default; add it to your library.js __deps or to DEFAULT_LIBRARY_FUNCS_TO_INCLUDE on the command line`;
        var librarySymbol = sym;
        if (!librarySymbol.startsWith("_")) {
          librarySymbol = "$" + sym;
        }
        msg += ` (e.g. -sDEFAULT_LIBRARY_FUNCS_TO_INCLUDE='${librarySymbol}')`;
        if (isExportedByForceFilesystem(sym)) {
          msg += ". Alternatively, forcing filesystem support (-sFORCE_FILESYSTEM) can export this for you";
        }
        warnOnce(msg);
      });
      unexportedRuntimeSymbol(sym);
    }
    function unexportedRuntimeSymbol(sym) {
      if (!Object.getOwnPropertyDescriptor(Module, sym)) {
        Object.defineProperty(Module, sym, {
          configurable: true,
          get() {
            var msg = `'${sym}' was not exported. add it to EXPORTED_RUNTIME_METHODS (see the Emscripten FAQ)`;
            if (isExportedByForceFilesystem(sym)) {
              msg += ". Alternatively, forcing filesystem support (-sFORCE_FILESYSTEM) can export this for you";
            }
            abort(msg);
          }
        });
      }
    }
    var callRuntimeCallbacks = (callbacks) => {
      callbacks.forEach((f) => f(Module));
    };
    function getValue(ptr, type = "i8") {
      if (type.endsWith("*")) type = "*";
      switch (type) {
        case "i1":
          return HEAP8[ptr];
        case "i8":
          return HEAP8[ptr];
        case "i16":
          return HEAP16[ptr >> 1];
        case "i32":
          return HEAP32[ptr >> 2];
        case "i64":
          abort("to do getValue(i64) use WASM_BIGINT");
        case "float":
          return HEAPF32[ptr >> 2];
        case "double":
          return HEAPF64[ptr >> 3];
        case "*":
          return HEAPU32[ptr >> 2];
        default:
          abort(`invalid type for getValue: ${type}`);
      }
    }
    Module["noExitRuntime"] || true;
    var ptrToString = (ptr) => {
      assert(typeof ptr === "number");
      ptr >>>= 0;
      return "0x" + ptr.toString(16).padStart(8, "0");
    };
    function setValue(ptr, value, type = "i8") {
      if (type.endsWith("*")) type = "*";
      switch (type) {
        case "i1":
          HEAP8[ptr] = value;
          break;
        case "i8":
          HEAP8[ptr] = value;
          break;
        case "i16":
          HEAP16[ptr >> 1] = value;
          break;
        case "i32":
          HEAP32[ptr >> 2] = value;
          break;
        case "i64":
          abort("to do setValue(i64) use WASM_BIGINT");
        case "float":
          HEAPF32[ptr >> 2] = value;
          break;
        case "double":
          HEAPF64[ptr >> 3] = value;
          break;
        case "*":
          HEAPU32[ptr >> 2] = value;
          break;
        default:
          abort(`invalid type for setValue: ${type}`);
      }
    }
    var stackRestore = (val) => __emscripten_stack_restore(val);
    var stackSave = () => _emscripten_stack_get_current();
    var warnOnce = (text) => {
      warnOnce.shown ||= {};
      if (!warnOnce.shown[text]) {
        warnOnce.shown[text] = 1;
        if (ENVIRONMENT_IS_NODE) text = "warning: " + text;
        err2(text);
      }
    };
    var UTF8Decoder = typeof TextDecoder != "undefined" ? new TextDecoder() : void 0;
    var UTF8ArrayToString = (heapOrArray, idx = 0, maxBytesToRead = NaN) => {
      var endIdx = idx + maxBytesToRead;
      var endPtr = idx;
      while (heapOrArray[endPtr] && !(endPtr >= endIdx)) ++endPtr;
      if (endPtr - idx > 16 && heapOrArray.buffer && UTF8Decoder) {
        return UTF8Decoder.decode(heapOrArray.subarray(idx, endPtr));
      }
      var str = "";
      while (idx < endPtr) {
        var u0 = heapOrArray[idx++];
        if (!(u0 & 128)) {
          str += String.fromCharCode(u0);
          continue;
        }
        var u1 = heapOrArray[idx++] & 63;
        if ((u0 & 224) == 192) {
          str += String.fromCharCode((u0 & 31) << 6 | u1);
          continue;
        }
        var u2 = heapOrArray[idx++] & 63;
        if ((u0 & 240) == 224) {
          u0 = (u0 & 15) << 12 | u1 << 6 | u2;
        } else {
          if ((u0 & 248) != 240) warnOnce("Invalid UTF-8 leading byte " + ptrToString(u0) + " encountered when deserializing a UTF-8 string in wasm memory to a JS string!");
          u0 = (u0 & 7) << 18 | u1 << 12 | u2 << 6 | heapOrArray[idx++] & 63;
        }
        if (u0 < 65536) {
          str += String.fromCharCode(u0);
        } else {
          var ch = u0 - 65536;
          str += String.fromCharCode(55296 | ch >> 10, 56320 | ch & 1023);
        }
      }
      return str;
    };
    var UTF8ToString = (ptr, maxBytesToRead) => {
      assert(typeof ptr == "number", `UTF8ToString expects a number (got ${typeof ptr})`);
      return ptr ? UTF8ArrayToString(HEAPU8, ptr, maxBytesToRead) : "";
    };
    var ___assert_fail = (condition, filename, line, func) => {
      abort(`Assertion failed: ${UTF8ToString(condition)}, at: ` + [filename ? UTF8ToString(filename) : "unknown filename", line, func ? UTF8ToString(func) : "unknown function"]);
    };
    function syscallGetVarargI() {
      assert(SYSCALLS.varargs != void 0);
      var ret = HEAP32[+SYSCALLS.varargs >> 2];
      SYSCALLS.varargs += 4;
      return ret;
    }
    var syscallGetVarargP = syscallGetVarargI;
    var PATH = {
      isAbs: (path) => path.charAt(0) === "/",
      splitPath: (filename) => {
        var splitPathRe = /^(\/?|)([\s\S]*?)((?:\.{1,2}|[^\/]+?|)(\.[^.\/]*|))(?:[\/]*)$/;
        return splitPathRe.exec(filename).slice(1);
      },
      normalizeArray: (parts, allowAboveRoot) => {
        var up = 0;
        for (var i2 = parts.length - 1; i2 >= 0; i2--) {
          var last = parts[i2];
          if (last === ".") {
            parts.splice(i2, 1);
          } else if (last === "..") {
            parts.splice(i2, 1);
            up++;
          } else if (up) {
            parts.splice(i2, 1);
            up--;
          }
        }
        if (allowAboveRoot) {
          for (; up; up--) {
            parts.unshift("..");
          }
        }
        return parts;
      },
      normalize: (path) => {
        var isAbsolute = PATH.isAbs(path), trailingSlash = path.substr(-1) === "/";
        path = PATH.normalizeArray(path.split("/").filter((p) => !!p), !isAbsolute).join("/");
        if (!path && !isAbsolute) {
          path = ".";
        }
        if (path && trailingSlash) {
          path += "/";
        }
        return (isAbsolute ? "/" : "") + path;
      },
      dirname: (path) => {
        var result = PATH.splitPath(path), root = result[0], dir = result[1];
        if (!root && !dir) {
          return ".";
        }
        if (dir) {
          dir = dir.substr(0, dir.length - 1);
        }
        return root + dir;
      },
      basename: (path) => {
        if (path === "/") return "/";
        path = PATH.normalize(path);
        path = path.replace(/\/$/, "");
        var lastSlash = path.lastIndexOf("/");
        if (lastSlash === -1) return path;
        return path.substr(lastSlash + 1);
      },
      join: (...paths) => PATH.normalize(paths.join("/")),
      join2: (l, r) => PATH.normalize(l + "/" + r)
    };
    var initRandomFill = () => {
      if (typeof crypto == "object" && typeof crypto["getRandomValues"] == "function") {
        return (view) => crypto.getRandomValues(view);
      } else if (ENVIRONMENT_IS_NODE) {
        try {
          var crypto_module = require3("crypto");
          var randomFillSync = crypto_module["randomFillSync"];
          if (randomFillSync) {
            return (view) => crypto_module["randomFillSync"](view);
          }
          var randomBytes = crypto_module["randomBytes"];
          return (view) => (view.set(randomBytes(view.byteLength)), // Return the original view to match modern native implementations.
          view);
        } catch (e) {
        }
      }
      abort("no cryptographic support found for randomDevice. consider polyfilling it if you want to use something insecure like Math.random(), e.g. put this in a --pre-js: var crypto = { getRandomValues: (array) => { for (var i = 0; i < array.length; i++) array[i] = (Math.random()*256)|0 } };");
    };
    var randomFill = (view) => {
      return (randomFill = initRandomFill())(view);
    };
    var PATH_FS = {
      resolve: (...args) => {
        var resolvedPath = "", resolvedAbsolute = false;
        for (var i2 = args.length - 1; i2 >= -1 && !resolvedAbsolute; i2--) {
          var path = i2 >= 0 ? args[i2] : FS.cwd();
          if (typeof path != "string") {
            throw new TypeError("Arguments to path.resolve must be strings");
          } else if (!path) {
            return "";
          }
          resolvedPath = path + "/" + resolvedPath;
          resolvedAbsolute = PATH.isAbs(path);
        }
        resolvedPath = PATH.normalizeArray(resolvedPath.split("/").filter((p) => !!p), !resolvedAbsolute).join("/");
        return (resolvedAbsolute ? "/" : "") + resolvedPath || ".";
      },
      relative: (from, to) => {
        from = PATH_FS.resolve(from).substr(1);
        to = PATH_FS.resolve(to).substr(1);
        function trim(arr) {
          var start = 0;
          for (; start < arr.length; start++) {
            if (arr[start] !== "") break;
          }
          var end = arr.length - 1;
          for (; end >= 0; end--) {
            if (arr[end] !== "") break;
          }
          if (start > end) return [];
          return arr.slice(start, end - start + 1);
        }
        var fromParts = trim(from.split("/"));
        var toParts = trim(to.split("/"));
        var length = Math.min(fromParts.length, toParts.length);
        var samePartsLength = length;
        for (var i2 = 0; i2 < length; i2++) {
          if (fromParts[i2] !== toParts[i2]) {
            samePartsLength = i2;
            break;
          }
        }
        var outputParts = [];
        for (var i2 = samePartsLength; i2 < fromParts.length; i2++) {
          outputParts.push("..");
        }
        outputParts = outputParts.concat(toParts.slice(samePartsLength));
        return outputParts.join("/");
      }
    };
    var FS_stdin_getChar_buffer = [];
    var lengthBytesUTF8 = (str) => {
      var len = 0;
      for (var i2 = 0; i2 < str.length; ++i2) {
        var c = str.charCodeAt(i2);
        if (c <= 127) {
          len++;
        } else if (c <= 2047) {
          len += 2;
        } else if (c >= 55296 && c <= 57343) {
          len += 4;
          ++i2;
        } else {
          len += 3;
        }
      }
      return len;
    };
    var stringToUTF8Array = (str, heap, outIdx, maxBytesToWrite) => {
      assert(typeof str === "string", `stringToUTF8Array expects a string (got ${typeof str})`);
      if (!(maxBytesToWrite > 0))
        return 0;
      var startIdx = outIdx;
      var endIdx = outIdx + maxBytesToWrite - 1;
      for (var i2 = 0; i2 < str.length; ++i2) {
        var u = str.charCodeAt(i2);
        if (u >= 55296 && u <= 57343) {
          var u1 = str.charCodeAt(++i2);
          u = 65536 + ((u & 1023) << 10) | u1 & 1023;
        }
        if (u <= 127) {
          if (outIdx >= endIdx) break;
          heap[outIdx++] = u;
        } else if (u <= 2047) {
          if (outIdx + 1 >= endIdx) break;
          heap[outIdx++] = 192 | u >> 6;
          heap[outIdx++] = 128 | u & 63;
        } else if (u <= 65535) {
          if (outIdx + 2 >= endIdx) break;
          heap[outIdx++] = 224 | u >> 12;
          heap[outIdx++] = 128 | u >> 6 & 63;
          heap[outIdx++] = 128 | u & 63;
        } else {
          if (outIdx + 3 >= endIdx) break;
          if (u > 1114111) warnOnce("Invalid Unicode code point " + ptrToString(u) + " encountered when serializing a JS string to a UTF-8 string in wasm memory! (Valid unicode code points should be in range 0-0x10FFFF).");
          heap[outIdx++] = 240 | u >> 18;
          heap[outIdx++] = 128 | u >> 12 & 63;
          heap[outIdx++] = 128 | u >> 6 & 63;
          heap[outIdx++] = 128 | u & 63;
        }
      }
      heap[outIdx] = 0;
      return outIdx - startIdx;
    };
    function intArrayFromString(stringy, dontAddNull, length) {
      var len = lengthBytesUTF8(stringy) + 1;
      var u8array = new Array(len);
      var numBytesWritten = stringToUTF8Array(stringy, u8array, 0, u8array.length);
      u8array.length = numBytesWritten;
      return u8array;
    }
    var FS_stdin_getChar = () => {
      if (!FS_stdin_getChar_buffer.length) {
        var result = null;
        if (ENVIRONMENT_IS_NODE) {
          var BUFSIZE = 256;
          var buf = Buffer.alloc(BUFSIZE);
          var bytesRead = 0;
          var fd2 = process.stdin.fd;
          try {
            bytesRead = fs.readSync(fd2, buf, 0, BUFSIZE);
          } catch (e) {
            if (e.toString().includes("EOF")) bytesRead = 0;
            else throw e;
          }
          if (bytesRead > 0) {
            result = buf.slice(0, bytesRead).toString("utf-8");
          }
        } else if (typeof window != "undefined" && typeof window.prompt == "function") {
          result = window.prompt("Input: ");
          if (result !== null) {
            result += "\n";
          }
        } else if (typeof readline == "function") {
          result = readline();
          if (result) {
            result += "\n";
          }
        } else
          ;
        if (!result) {
          return null;
        }
        FS_stdin_getChar_buffer = intArrayFromString(result);
      }
      return FS_stdin_getChar_buffer.shift();
    };
    var TTY = {
      ttys: [],
      init() {
      },
      shutdown() {
      },
      register(dev, ops) {
        TTY.ttys[dev] = { input: [], output: [], ops };
        FS.registerDevice(dev, TTY.stream_ops);
      },
      stream_ops: {
        open(stream) {
          var tty = TTY.ttys[stream.node.rdev];
          if (!tty) {
            throw new FS.ErrnoError(43);
          }
          stream.tty = tty;
          stream.seekable = false;
        },
        close(stream) {
          stream.tty.ops.fsync(stream.tty);
        },
        fsync(stream) {
          stream.tty.ops.fsync(stream.tty);
        },
        read(stream, buffer, offset, length, pos) {
          if (!stream.tty || !stream.tty.ops.get_char) {
            throw new FS.ErrnoError(60);
          }
          var bytesRead = 0;
          for (var i2 = 0; i2 < length; i2++) {
            var result;
            try {
              result = stream.tty.ops.get_char(stream.tty);
            } catch (e) {
              throw new FS.ErrnoError(29);
            }
            if (result === void 0 && bytesRead === 0) {
              throw new FS.ErrnoError(6);
            }
            if (result === null || result === void 0) break;
            bytesRead++;
            buffer[offset + i2] = result;
          }
          if (bytesRead) {
            stream.node.timestamp = Date.now();
          }
          return bytesRead;
        },
        write(stream, buffer, offset, length, pos) {
          if (!stream.tty || !stream.tty.ops.put_char) {
            throw new FS.ErrnoError(60);
          }
          try {
            for (var i2 = 0; i2 < length; i2++) {
              stream.tty.ops.put_char(stream.tty, buffer[offset + i2]);
            }
          } catch (e) {
            throw new FS.ErrnoError(29);
          }
          if (length) {
            stream.node.timestamp = Date.now();
          }
          return i2;
        }
      },
      default_tty_ops: {
        get_char(tty) {
          return FS_stdin_getChar();
        },
        put_char(tty, val) {
          if (val === null || val === 10) {
            out(UTF8ArrayToString(tty.output));
            tty.output = [];
          } else {
            if (val != 0) tty.output.push(val);
          }
        },
        fsync(tty) {
          if (tty.output && tty.output.length > 0) {
            out(UTF8ArrayToString(tty.output));
            tty.output = [];
          }
        },
        ioctl_tcgets(tty) {
          return {
            c_iflag: 25856,
            c_oflag: 5,
            c_cflag: 191,
            c_lflag: 35387,
            c_cc: [
              3,
              28,
              127,
              21,
              4,
              0,
              1,
              0,
              17,
              19,
              26,
              0,
              18,
              15,
              23,
              22,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0,
              0
            ]
          };
        },
        ioctl_tcsets(tty, optional_actions, data) {
          return 0;
        },
        ioctl_tiocgwinsz(tty) {
          return [24, 80];
        }
      },
      default_tty1_ops: {
        put_char(tty, val) {
          if (val === null || val === 10) {
            err2(UTF8ArrayToString(tty.output));
            tty.output = [];
          } else {
            if (val != 0) tty.output.push(val);
          }
        },
        fsync(tty) {
          if (tty.output && tty.output.length > 0) {
            err2(UTF8ArrayToString(tty.output));
            tty.output = [];
          }
        }
      }
    };
    var zeroMemory = (address, size) => {
      HEAPU8.fill(0, address, address + size);
    };
    var alignMemory = (size, alignment) => {
      assert(alignment, "alignment argument is required");
      return Math.ceil(size / alignment) * alignment;
    };
    var mmapAlloc = (size) => {
      size = alignMemory(size, 65536);
      var ptr = _emscripten_builtin_memalign(65536, size);
      if (ptr) zeroMemory(ptr, size);
      return ptr;
    };
    var MEMFS = {
      ops_table: null,
      mount(mount) {
        return MEMFS.createNode(null, "/", 16384 | 511, 0);
      },
      createNode(parent, name, mode, dev) {
        if (FS.isBlkdev(mode) || FS.isFIFO(mode)) {
          throw new FS.ErrnoError(63);
        }
        MEMFS.ops_table ||= {
          dir: {
            node: {
              getattr: MEMFS.node_ops.getattr,
              setattr: MEMFS.node_ops.setattr,
              lookup: MEMFS.node_ops.lookup,
              mknod: MEMFS.node_ops.mknod,
              rename: MEMFS.node_ops.rename,
              unlink: MEMFS.node_ops.unlink,
              rmdir: MEMFS.node_ops.rmdir,
              readdir: MEMFS.node_ops.readdir,
              symlink: MEMFS.node_ops.symlink
            },
            stream: {
              llseek: MEMFS.stream_ops.llseek
            }
          },
          file: {
            node: {
              getattr: MEMFS.node_ops.getattr,
              setattr: MEMFS.node_ops.setattr
            },
            stream: {
              llseek: MEMFS.stream_ops.llseek,
              read: MEMFS.stream_ops.read,
              write: MEMFS.stream_ops.write,
              allocate: MEMFS.stream_ops.allocate,
              mmap: MEMFS.stream_ops.mmap,
              msync: MEMFS.stream_ops.msync
            }
          },
          link: {
            node: {
              getattr: MEMFS.node_ops.getattr,
              setattr: MEMFS.node_ops.setattr,
              readlink: MEMFS.node_ops.readlink
            },
            stream: {}
          },
          chrdev: {
            node: {
              getattr: MEMFS.node_ops.getattr,
              setattr: MEMFS.node_ops.setattr
            },
            stream: FS.chrdev_stream_ops
          }
        };
        var node = FS.createNode(parent, name, mode, dev);
        if (FS.isDir(node.mode)) {
          node.node_ops = MEMFS.ops_table.dir.node;
          node.stream_ops = MEMFS.ops_table.dir.stream;
          node.contents = {};
        } else if (FS.isFile(node.mode)) {
          node.node_ops = MEMFS.ops_table.file.node;
          node.stream_ops = MEMFS.ops_table.file.stream;
          node.usedBytes = 0;
          node.contents = null;
        } else if (FS.isLink(node.mode)) {
          node.node_ops = MEMFS.ops_table.link.node;
          node.stream_ops = MEMFS.ops_table.link.stream;
        } else if (FS.isChrdev(node.mode)) {
          node.node_ops = MEMFS.ops_table.chrdev.node;
          node.stream_ops = MEMFS.ops_table.chrdev.stream;
        }
        node.timestamp = Date.now();
        if (parent) {
          parent.contents[name] = node;
          parent.timestamp = node.timestamp;
        }
        return node;
      },
      getFileDataAsTypedArray(node) {
        if (!node.contents) return new Uint8Array(0);
        if (node.contents.subarray) return node.contents.subarray(0, node.usedBytes);
        return new Uint8Array(node.contents);
      },
      expandFileStorage(node, newCapacity) {
        var prevCapacity = node.contents ? node.contents.length : 0;
        if (prevCapacity >= newCapacity) return;
        var CAPACITY_DOUBLING_MAX = 1024 * 1024;
        newCapacity = Math.max(newCapacity, prevCapacity * (prevCapacity < CAPACITY_DOUBLING_MAX ? 2 : 1.125) >>> 0);
        if (prevCapacity != 0) newCapacity = Math.max(newCapacity, 256);
        var oldContents = node.contents;
        node.contents = new Uint8Array(newCapacity);
        if (node.usedBytes > 0) node.contents.set(oldContents.subarray(0, node.usedBytes), 0);
      },
      resizeFileStorage(node, newSize) {
        if (node.usedBytes == newSize) return;
        if (newSize == 0) {
          node.contents = null;
          node.usedBytes = 0;
        } else {
          var oldContents = node.contents;
          node.contents = new Uint8Array(newSize);
          if (oldContents) {
            node.contents.set(oldContents.subarray(0, Math.min(newSize, node.usedBytes)));
          }
          node.usedBytes = newSize;
        }
      },
      node_ops: {
        getattr(node) {
          var attr = {};
          attr.dev = FS.isChrdev(node.mode) ? node.id : 1;
          attr.ino = node.id;
          attr.mode = node.mode;
          attr.nlink = 1;
          attr.uid = 0;
          attr.gid = 0;
          attr.rdev = node.rdev;
          if (FS.isDir(node.mode)) {
            attr.size = 4096;
          } else if (FS.isFile(node.mode)) {
            attr.size = node.usedBytes;
          } else if (FS.isLink(node.mode)) {
            attr.size = node.link.length;
          } else {
            attr.size = 0;
          }
          attr.atime = new Date(node.timestamp);
          attr.mtime = new Date(node.timestamp);
          attr.ctime = new Date(node.timestamp);
          attr.blksize = 4096;
          attr.blocks = Math.ceil(attr.size / attr.blksize);
          return attr;
        },
        setattr(node, attr) {
          if (attr.mode !== void 0) {
            node.mode = attr.mode;
          }
          if (attr.timestamp !== void 0) {
            node.timestamp = attr.timestamp;
          }
          if (attr.size !== void 0) {
            MEMFS.resizeFileStorage(node, attr.size);
          }
        },
        lookup(parent, name) {
          throw FS.genericErrors[44];
        },
        mknod(parent, name, mode, dev) {
          return MEMFS.createNode(parent, name, mode, dev);
        },
        rename(old_node, new_dir, new_name) {
          if (FS.isDir(old_node.mode)) {
            var new_node;
            try {
              new_node = FS.lookupNode(new_dir, new_name);
            } catch (e) {
            }
            if (new_node) {
              for (var i2 in new_node.contents) {
                throw new FS.ErrnoError(55);
              }
            }
          }
          delete old_node.parent.contents[old_node.name];
          old_node.parent.timestamp = Date.now();
          old_node.name = new_name;
          new_dir.contents[new_name] = old_node;
          new_dir.timestamp = old_node.parent.timestamp;
        },
        unlink(parent, name) {
          delete parent.contents[name];
          parent.timestamp = Date.now();
        },
        rmdir(parent, name) {
          var node = FS.lookupNode(parent, name);
          for (var i2 in node.contents) {
            throw new FS.ErrnoError(55);
          }
          delete parent.contents[name];
          parent.timestamp = Date.now();
        },
        readdir(node) {
          var entries = [".", ".."];
          for (var key of Object.keys(node.contents)) {
            entries.push(key);
          }
          return entries;
        },
        symlink(parent, newname, oldpath) {
          var node = MEMFS.createNode(parent, newname, 511 | 40960, 0);
          node.link = oldpath;
          return node;
        },
        readlink(node) {
          if (!FS.isLink(node.mode)) {
            throw new FS.ErrnoError(28);
          }
          return node.link;
        }
      },
      stream_ops: {
        read(stream, buffer, offset, length, position) {
          var contents = stream.node.contents;
          if (position >= stream.node.usedBytes) return 0;
          var size = Math.min(stream.node.usedBytes - position, length);
          assert(size >= 0);
          if (size > 8 && contents.subarray) {
            buffer.set(contents.subarray(position, position + size), offset);
          } else {
            for (var i2 = 0; i2 < size; i2++) buffer[offset + i2] = contents[position + i2];
          }
          return size;
        },
        write(stream, buffer, offset, length, position, canOwn) {
          assert(!(buffer instanceof ArrayBuffer));
          if (buffer.buffer === HEAP8.buffer) {
            canOwn = false;
          }
          if (!length) return 0;
          var node = stream.node;
          node.timestamp = Date.now();
          if (buffer.subarray && (!node.contents || node.contents.subarray)) {
            if (canOwn) {
              assert(position === 0, "canOwn must imply no weird position inside the file");
              node.contents = buffer.subarray(offset, offset + length);
              node.usedBytes = length;
              return length;
            } else if (node.usedBytes === 0 && position === 0) {
              node.contents = buffer.slice(offset, offset + length);
              node.usedBytes = length;
              return length;
            } else if (position + length <= node.usedBytes) {
              node.contents.set(buffer.subarray(offset, offset + length), position);
              return length;
            }
          }
          MEMFS.expandFileStorage(node, position + length);
          if (node.contents.subarray && buffer.subarray) {
            node.contents.set(buffer.subarray(offset, offset + length), position);
          } else {
            for (var i2 = 0; i2 < length; i2++) {
              node.contents[position + i2] = buffer[offset + i2];
            }
          }
          node.usedBytes = Math.max(node.usedBytes, position + length);
          return length;
        },
        llseek(stream, offset, whence) {
          var position = offset;
          if (whence === 1) {
            position += stream.position;
          } else if (whence === 2) {
            if (FS.isFile(stream.node.mode)) {
              position += stream.node.usedBytes;
            }
          }
          if (position < 0) {
            throw new FS.ErrnoError(28);
          }
          return position;
        },
        allocate(stream, offset, length) {
          MEMFS.expandFileStorage(stream.node, offset + length);
          stream.node.usedBytes = Math.max(stream.node.usedBytes, offset + length);
        },
        mmap(stream, length, position, prot, flags) {
          if (!FS.isFile(stream.node.mode)) {
            throw new FS.ErrnoError(43);
          }
          var ptr;
          var allocated;
          var contents = stream.node.contents;
          if (!(flags & 2) && contents && contents.buffer === HEAP8.buffer) {
            allocated = false;
            ptr = contents.byteOffset;
          } else {
            allocated = true;
            ptr = mmapAlloc(length);
            if (!ptr) {
              throw new FS.ErrnoError(48);
            }
            if (contents) {
              if (position > 0 || position + length < contents.length) {
                if (contents.subarray) {
                  contents = contents.subarray(position, position + length);
                } else {
                  contents = Array.prototype.slice.call(contents, position, position + length);
                }
              }
              HEAP8.set(contents, ptr);
            }
          }
          return { ptr, allocated };
        },
        msync(stream, buffer, offset, length, mmapFlags) {
          MEMFS.stream_ops.write(stream, buffer, 0, length, offset, false);
          return 0;
        }
      }
    };
    var asyncLoad = (url, onload, onerror, noRunDep) => {
      var dep = getUniqueRunDependency(`al ${url}`);
      readAsync(url).then(
        (arrayBuffer) => {
          assert(arrayBuffer, `Loading data file "${url}" failed (no arrayBuffer).`);
          onload(new Uint8Array(arrayBuffer));
          if (dep) removeRunDependency(dep);
        },
        (err3) => {
          if (onerror) {
            onerror();
          } else {
            throw `Loading data file "${url}" failed.`;
          }
        }
      );
      if (dep) addRunDependency(dep);
    };
    var FS_createDataFile = (parent, name, fileData, canRead, canWrite, canOwn) => {
      FS.createDataFile(parent, name, fileData, canRead, canWrite, canOwn);
    };
    var preloadPlugins = Module["preloadPlugins"] || [];
    var FS_handledByPreloadPlugin = (byteArray, fullname, finish, onerror) => {
      if (typeof Browser != "undefined") Browser.init();
      var handled = false;
      preloadPlugins.forEach((plugin) => {
        if (handled) return;
        if (plugin["canHandle"](fullname)) {
          plugin["handle"](byteArray, fullname, finish, onerror);
          handled = true;
        }
      });
      return handled;
    };
    var FS_createPreloadedFile = (parent, name, url, canRead, canWrite, onload, onerror, dontCreateFile, canOwn, preFinish) => {
      var fullname = name ? PATH_FS.resolve(PATH.join2(parent, name)) : parent;
      var dep = getUniqueRunDependency(`cp ${fullname}`);
      function processData(byteArray) {
        function finish(byteArray2) {
          preFinish?.();
          if (!dontCreateFile) {
            FS_createDataFile(parent, name, byteArray2, canRead, canWrite, canOwn);
          }
          onload?.();
          removeRunDependency(dep);
        }
        if (FS_handledByPreloadPlugin(byteArray, fullname, finish, () => {
          onerror?.();
          removeRunDependency(dep);
        })) {
          return;
        }
        finish(byteArray);
      }
      addRunDependency(dep);
      if (typeof url == "string") {
        asyncLoad(url, processData, onerror);
      } else {
        processData(url);
      }
    };
    var FS_modeStringToFlags = (str) => {
      var flagModes = {
        "r": 0,
        "r+": 2,
        "w": 512 | 64 | 1,
        "w+": 512 | 64 | 2,
        "a": 1024 | 64 | 1,
        "a+": 1024 | 64 | 2
      };
      var flags = flagModes[str];
      if (typeof flags == "undefined") {
        throw new Error(`Unknown file open mode: ${str}`);
      }
      return flags;
    };
    var FS_getMode = (canRead, canWrite) => {
      var mode = 0;
      if (canRead) mode |= 292 | 73;
      if (canWrite) mode |= 146;
      return mode;
    };
    var strError = (errno) => {
      return UTF8ToString(_strerror(errno));
    };
    var ERRNO_CODES = {
      "EPERM": 63,
      "ENOENT": 44,
      "ESRCH": 71,
      "EINTR": 27,
      "EIO": 29,
      "ENXIO": 60,
      "E2BIG": 1,
      "ENOEXEC": 45,
      "EBADF": 8,
      "ECHILD": 12,
      "EAGAIN": 6,
      "EWOULDBLOCK": 6,
      "ENOMEM": 48,
      "EACCES": 2,
      "EFAULT": 21,
      "ENOTBLK": 105,
      "EBUSY": 10,
      "EEXIST": 20,
      "EXDEV": 75,
      "ENODEV": 43,
      "ENOTDIR": 54,
      "EISDIR": 31,
      "EINVAL": 28,
      "ENFILE": 41,
      "EMFILE": 33,
      "ENOTTY": 59,
      "ETXTBSY": 74,
      "EFBIG": 22,
      "ENOSPC": 51,
      "ESPIPE": 70,
      "EROFS": 69,
      "EMLINK": 34,
      "EPIPE": 64,
      "EDOM": 18,
      "ERANGE": 68,
      "ENOMSG": 49,
      "EIDRM": 24,
      "ECHRNG": 106,
      "EL2NSYNC": 156,
      "EL3HLT": 107,
      "EL3RST": 108,
      "ELNRNG": 109,
      "EUNATCH": 110,
      "ENOCSI": 111,
      "EL2HLT": 112,
      "EDEADLK": 16,
      "ENOLCK": 46,
      "EBADE": 113,
      "EBADR": 114,
      "EXFULL": 115,
      "ENOANO": 104,
      "EBADRQC": 103,
      "EBADSLT": 102,
      "EDEADLOCK": 16,
      "EBFONT": 101,
      "ENOSTR": 100,
      "ENODATA": 116,
      "ETIME": 117,
      "ENOSR": 118,
      "ENONET": 119,
      "ENOPKG": 120,
      "EREMOTE": 121,
      "ENOLINK": 47,
      "EADV": 122,
      "ESRMNT": 123,
      "ECOMM": 124,
      "EPROTO": 65,
      "EMULTIHOP": 36,
      "EDOTDOT": 125,
      "EBADMSG": 9,
      "ENOTUNIQ": 126,
      "EBADFD": 127,
      "EREMCHG": 128,
      "ELIBACC": 129,
      "ELIBBAD": 130,
      "ELIBSCN": 131,
      "ELIBMAX": 132,
      "ELIBEXEC": 133,
      "ENOSYS": 52,
      "ENOTEMPTY": 55,
      "ENAMETOOLONG": 37,
      "ELOOP": 32,
      "EOPNOTSUPP": 138,
      "EPFNOSUPPORT": 139,
      "ECONNRESET": 15,
      "ENOBUFS": 42,
      "EAFNOSUPPORT": 5,
      "EPROTOTYPE": 67,
      "ENOTSOCK": 57,
      "ENOPROTOOPT": 50,
      "ESHUTDOWN": 140,
      "ECONNREFUSED": 14,
      "EADDRINUSE": 3,
      "ECONNABORTED": 13,
      "ENETUNREACH": 40,
      "ENETDOWN": 38,
      "ETIMEDOUT": 73,
      "EHOSTDOWN": 142,
      "EHOSTUNREACH": 23,
      "EINPROGRESS": 26,
      "EALREADY": 7,
      "EDESTADDRREQ": 17,
      "EMSGSIZE": 35,
      "EPROTONOSUPPORT": 66,
      "ESOCKTNOSUPPORT": 137,
      "EADDRNOTAVAIL": 4,
      "ENETRESET": 39,
      "EISCONN": 30,
      "ENOTCONN": 53,
      "ETOOMANYREFS": 141,
      "EUSERS": 136,
      "EDQUOT": 19,
      "ESTALE": 72,
      "ENOTSUP": 138,
      "ENOMEDIUM": 148,
      "EILSEQ": 25,
      "EOVERFLOW": 61,
      "ECANCELED": 11,
      "ENOTRECOVERABLE": 56,
      "EOWNERDEAD": 62,
      "ESTRPIPE": 135
    };
    var FS = {
      root: null,
      mounts: [],
      devices: {},
      streams: [],
      nextInode: 1,
      nameTable: null,
      currentPath: "/",
      initialized: false,
      ignorePermissions: true,
      ErrnoError: class extends Error {
        // We set the `name` property to be able to identify `FS.ErrnoError`
        // - the `name` is a standard ECMA-262 property of error objects. Kind of good to have it anyway.
        // - when using PROXYFS, an error can come from an underlying FS
        // as different FS objects have their own FS.ErrnoError each,
        // the test `err instanceof FS.ErrnoError` won't detect an error coming from another filesystem, causing bugs.
        // we'll use the reliable test `err.name == "ErrnoError"` instead
        constructor(errno) {
          super(runtimeInitialized ? strError(errno) : "");
          this.name = "ErrnoError";
          this.errno = errno;
          for (var key in ERRNO_CODES) {
            if (ERRNO_CODES[key] === errno) {
              this.code = key;
              break;
            }
          }
        }
      },
      genericErrors: {},
      filesystems: null,
      syncFSRequests: 0,
      readFiles: {},
      FSStream: class {
        constructor() {
          this.shared = {};
        }
        get object() {
          return this.node;
        }
        set object(val) {
          this.node = val;
        }
        get isRead() {
          return (this.flags & 2097155) !== 1;
        }
        get isWrite() {
          return (this.flags & 2097155) !== 0;
        }
        get isAppend() {
          return this.flags & 1024;
        }
        get flags() {
          return this.shared.flags;
        }
        set flags(val) {
          this.shared.flags = val;
        }
        get position() {
          return this.shared.position;
        }
        set position(val) {
          this.shared.position = val;
        }
      },
      FSNode: class {
        constructor(parent, name, mode, rdev) {
          if (!parent) {
            parent = this;
          }
          this.parent = parent;
          this.mount = parent.mount;
          this.mounted = null;
          this.id = FS.nextInode++;
          this.name = name;
          this.mode = mode;
          this.node_ops = {};
          this.stream_ops = {};
          this.rdev = rdev;
          this.readMode = 292 | 73;
          this.writeMode = 146;
        }
        get read() {
          return (this.mode & this.readMode) === this.readMode;
        }
        set read(val) {
          val ? this.mode |= this.readMode : this.mode &= ~this.readMode;
        }
        get write() {
          return (this.mode & this.writeMode) === this.writeMode;
        }
        set write(val) {
          val ? this.mode |= this.writeMode : this.mode &= ~this.writeMode;
        }
        get isFolder() {
          return FS.isDir(this.mode);
        }
        get isDevice() {
          return FS.isChrdev(this.mode);
        }
      },
      lookupPath(path, opts = {}) {
        path = PATH_FS.resolve(path);
        if (!path) return { path: "", node: null };
        var defaults2 = {
          follow_mount: true,
          recurse_count: 0
        };
        opts = Object.assign(defaults2, opts);
        if (opts.recurse_count > 8) {
          throw new FS.ErrnoError(32);
        }
        var parts = path.split("/").filter((p) => !!p);
        var current = FS.root;
        var current_path = "/";
        for (var i2 = 0; i2 < parts.length; i2++) {
          var islast = i2 === parts.length - 1;
          if (islast && opts.parent) {
            break;
          }
          current = FS.lookupNode(current, parts[i2]);
          current_path = PATH.join2(current_path, parts[i2]);
          if (FS.isMountpoint(current)) {
            if (!islast || islast && opts.follow_mount) {
              current = current.mounted.root;
            }
          }
          if (!islast || opts.follow) {
            var count = 0;
            while (FS.isLink(current.mode)) {
              var link = FS.readlink(current_path);
              current_path = PATH_FS.resolve(PATH.dirname(current_path), link);
              var lookup = FS.lookupPath(current_path, { recurse_count: opts.recurse_count + 1 });
              current = lookup.node;
              if (count++ > 40) {
                throw new FS.ErrnoError(32);
              }
            }
          }
        }
        return { path: current_path, node: current };
      },
      getPath(node) {
        var path;
        while (true) {
          if (FS.isRoot(node)) {
            var mount = node.mount.mountpoint;
            if (!path) return mount;
            return mount[mount.length - 1] !== "/" ? `${mount}/${path}` : mount + path;
          }
          path = path ? `${node.name}/${path}` : node.name;
          node = node.parent;
        }
      },
      hashName(parentid, name) {
        var hash2 = 0;
        for (var i2 = 0; i2 < name.length; i2++) {
          hash2 = (hash2 << 5) - hash2 + name.charCodeAt(i2) | 0;
        }
        return (parentid + hash2 >>> 0) % FS.nameTable.length;
      },
      hashAddNode(node) {
        var hash2 = FS.hashName(node.parent.id, node.name);
        node.name_next = FS.nameTable[hash2];
        FS.nameTable[hash2] = node;
      },
      hashRemoveNode(node) {
        var hash2 = FS.hashName(node.parent.id, node.name);
        if (FS.nameTable[hash2] === node) {
          FS.nameTable[hash2] = node.name_next;
        } else {
          var current = FS.nameTable[hash2];
          while (current) {
            if (current.name_next === node) {
              current.name_next = node.name_next;
              break;
            }
            current = current.name_next;
          }
        }
      },
      lookupNode(parent, name) {
        var errCode = FS.mayLookup(parent);
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        var hash2 = FS.hashName(parent.id, name);
        for (var node = FS.nameTable[hash2]; node; node = node.name_next) {
          var nodeName = node.name;
          if (node.parent.id === parent.id && nodeName === name) {
            return node;
          }
        }
        return FS.lookup(parent, name);
      },
      createNode(parent, name, mode, rdev) {
        assert(typeof parent == "object");
        var node = new FS.FSNode(parent, name, mode, rdev);
        FS.hashAddNode(node);
        return node;
      },
      destroyNode(node) {
        FS.hashRemoveNode(node);
      },
      isRoot(node) {
        return node === node.parent;
      },
      isMountpoint(node) {
        return !!node.mounted;
      },
      isFile(mode) {
        return (mode & 61440) === 32768;
      },
      isDir(mode) {
        return (mode & 61440) === 16384;
      },
      isLink(mode) {
        return (mode & 61440) === 40960;
      },
      isChrdev(mode) {
        return (mode & 61440) === 8192;
      },
      isBlkdev(mode) {
        return (mode & 61440) === 24576;
      },
      isFIFO(mode) {
        return (mode & 61440) === 4096;
      },
      isSocket(mode) {
        return (mode & 49152) === 49152;
      },
      flagsToPermissionString(flag) {
        var perms = ["r", "w", "rw"][flag & 3];
        if (flag & 512) {
          perms += "w";
        }
        return perms;
      },
      nodePermissions(node, perms) {
        if (FS.ignorePermissions) {
          return 0;
        }
        if (perms.includes("r") && !(node.mode & 292)) {
          return 2;
        } else if (perms.includes("w") && !(node.mode & 146)) {
          return 2;
        } else if (perms.includes("x") && !(node.mode & 73)) {
          return 2;
        }
        return 0;
      },
      mayLookup(dir) {
        if (!FS.isDir(dir.mode)) return 54;
        var errCode = FS.nodePermissions(dir, "x");
        if (errCode) return errCode;
        if (!dir.node_ops.lookup) return 2;
        return 0;
      },
      mayCreate(dir, name) {
        try {
          var node = FS.lookupNode(dir, name);
          return 20;
        } catch (e) {
        }
        return FS.nodePermissions(dir, "wx");
      },
      mayDelete(dir, name, isdir) {
        var node;
        try {
          node = FS.lookupNode(dir, name);
        } catch (e) {
          return e.errno;
        }
        var errCode = FS.nodePermissions(dir, "wx");
        if (errCode) {
          return errCode;
        }
        if (isdir) {
          if (!FS.isDir(node.mode)) {
            return 54;
          }
          if (FS.isRoot(node) || FS.getPath(node) === FS.cwd()) {
            return 10;
          }
        } else {
          if (FS.isDir(node.mode)) {
            return 31;
          }
        }
        return 0;
      },
      mayOpen(node, flags) {
        if (!node) {
          return 44;
        }
        if (FS.isLink(node.mode)) {
          return 32;
        } else if (FS.isDir(node.mode)) {
          if (FS.flagsToPermissionString(flags) !== "r" || // opening for write
          flags & 512) {
            return 31;
          }
        }
        return FS.nodePermissions(node, FS.flagsToPermissionString(flags));
      },
      MAX_OPEN_FDS: 4096,
      nextfd() {
        for (var fd2 = 0; fd2 <= FS.MAX_OPEN_FDS; fd2++) {
          if (!FS.streams[fd2]) {
            return fd2;
          }
        }
        throw new FS.ErrnoError(33);
      },
      getStreamChecked(fd2) {
        var stream = FS.getStream(fd2);
        if (!stream) {
          throw new FS.ErrnoError(8);
        }
        return stream;
      },
      getStream: (fd2) => FS.streams[fd2],
      createStream(stream, fd2 = -1) {
        assert(fd2 >= -1);
        stream = Object.assign(new FS.FSStream(), stream);
        if (fd2 == -1) {
          fd2 = FS.nextfd();
        }
        stream.fd = fd2;
        FS.streams[fd2] = stream;
        return stream;
      },
      closeStream(fd2) {
        FS.streams[fd2] = null;
      },
      dupStream(origStream, fd2 = -1) {
        var stream = FS.createStream(origStream, fd2);
        stream.stream_ops?.dup?.(stream);
        return stream;
      },
      chrdev_stream_ops: {
        open(stream) {
          var device = FS.getDevice(stream.node.rdev);
          stream.stream_ops = device.stream_ops;
          stream.stream_ops.open?.(stream);
        },
        llseek() {
          throw new FS.ErrnoError(70);
        }
      },
      major: (dev) => dev >> 8,
      minor: (dev) => dev & 255,
      makedev: (ma, mi) => ma << 8 | mi,
      registerDevice(dev, ops) {
        FS.devices[dev] = { stream_ops: ops };
      },
      getDevice: (dev) => FS.devices[dev],
      getMounts(mount) {
        var mounts = [];
        var check2 = [mount];
        while (check2.length) {
          var m = check2.pop();
          mounts.push(m);
          check2.push(...m.mounts);
        }
        return mounts;
      },
      syncfs(populate, callback) {
        if (typeof populate == "function") {
          callback = populate;
          populate = false;
        }
        FS.syncFSRequests++;
        if (FS.syncFSRequests > 1) {
          err2(`warning: ${FS.syncFSRequests} FS.syncfs operations in flight at once, probably just doing extra work`);
        }
        var mounts = FS.getMounts(FS.root.mount);
        var completed = 0;
        function doCallback(errCode) {
          assert(FS.syncFSRequests > 0);
          FS.syncFSRequests--;
          return callback(errCode);
        }
        function done(errCode) {
          if (errCode) {
            if (!done.errored) {
              done.errored = true;
              return doCallback(errCode);
            }
            return;
          }
          if (++completed >= mounts.length) {
            doCallback(null);
          }
        }
        mounts.forEach((mount) => {
          if (!mount.type.syncfs) {
            return done(null);
          }
          mount.type.syncfs(mount, populate, done);
        });
      },
      mount(type, opts, mountpoint) {
        if (typeof type == "string") {
          throw type;
        }
        var root = mountpoint === "/";
        var pseudo = !mountpoint;
        var node;
        if (root && FS.root) {
          throw new FS.ErrnoError(10);
        } else if (!root && !pseudo) {
          var lookup = FS.lookupPath(mountpoint, { follow_mount: false });
          mountpoint = lookup.path;
          node = lookup.node;
          if (FS.isMountpoint(node)) {
            throw new FS.ErrnoError(10);
          }
          if (!FS.isDir(node.mode)) {
            throw new FS.ErrnoError(54);
          }
        }
        var mount = {
          type,
          opts,
          mountpoint,
          mounts: []
        };
        var mountRoot = type.mount(mount);
        mountRoot.mount = mount;
        mount.root = mountRoot;
        if (root) {
          FS.root = mountRoot;
        } else if (node) {
          node.mounted = mount;
          if (node.mount) {
            node.mount.mounts.push(mount);
          }
        }
        return mountRoot;
      },
      unmount(mountpoint) {
        var lookup = FS.lookupPath(mountpoint, { follow_mount: false });
        if (!FS.isMountpoint(lookup.node)) {
          throw new FS.ErrnoError(28);
        }
        var node = lookup.node;
        var mount = node.mounted;
        var mounts = FS.getMounts(mount);
        Object.keys(FS.nameTable).forEach((hash2) => {
          var current = FS.nameTable[hash2];
          while (current) {
            var next = current.name_next;
            if (mounts.includes(current.mount)) {
              FS.destroyNode(current);
            }
            current = next;
          }
        });
        node.mounted = null;
        var idx = node.mount.mounts.indexOf(mount);
        assert(idx !== -1);
        node.mount.mounts.splice(idx, 1);
      },
      lookup(parent, name) {
        return parent.node_ops.lookup(parent, name);
      },
      mknod(path, mode, dev) {
        var lookup = FS.lookupPath(path, { parent: true });
        var parent = lookup.node;
        var name = PATH.basename(path);
        if (!name || name === "." || name === "..") {
          throw new FS.ErrnoError(28);
        }
        var errCode = FS.mayCreate(parent, name);
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        if (!parent.node_ops.mknod) {
          throw new FS.ErrnoError(63);
        }
        return parent.node_ops.mknod(parent, name, mode, dev);
      },
      create(path, mode) {
        mode = mode !== void 0 ? mode : 438;
        mode &= 4095;
        mode |= 32768;
        return FS.mknod(path, mode, 0);
      },
      mkdir(path, mode) {
        mode = mode !== void 0 ? mode : 511;
        mode &= 511 | 512;
        mode |= 16384;
        return FS.mknod(path, mode, 0);
      },
      mkdirTree(path, mode) {
        var dirs = path.split("/");
        var d = "";
        for (var i2 = 0; i2 < dirs.length; ++i2) {
          if (!dirs[i2]) continue;
          d += "/" + dirs[i2];
          try {
            FS.mkdir(d, mode);
          } catch (e) {
            if (e.errno != 20) throw e;
          }
        }
      },
      mkdev(path, mode, dev) {
        if (typeof dev == "undefined") {
          dev = mode;
          mode = 438;
        }
        mode |= 8192;
        return FS.mknod(path, mode, dev);
      },
      symlink(oldpath, newpath) {
        if (!PATH_FS.resolve(oldpath)) {
          throw new FS.ErrnoError(44);
        }
        var lookup = FS.lookupPath(newpath, { parent: true });
        var parent = lookup.node;
        if (!parent) {
          throw new FS.ErrnoError(44);
        }
        var newname = PATH.basename(newpath);
        var errCode = FS.mayCreate(parent, newname);
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        if (!parent.node_ops.symlink) {
          throw new FS.ErrnoError(63);
        }
        return parent.node_ops.symlink(parent, newname, oldpath);
      },
      rename(old_path, new_path) {
        var old_dirname = PATH.dirname(old_path);
        var new_dirname = PATH.dirname(new_path);
        var old_name = PATH.basename(old_path);
        var new_name = PATH.basename(new_path);
        var lookup, old_dir, new_dir;
        lookup = FS.lookupPath(old_path, { parent: true });
        old_dir = lookup.node;
        lookup = FS.lookupPath(new_path, { parent: true });
        new_dir = lookup.node;
        if (!old_dir || !new_dir) throw new FS.ErrnoError(44);
        if (old_dir.mount !== new_dir.mount) {
          throw new FS.ErrnoError(75);
        }
        var old_node = FS.lookupNode(old_dir, old_name);
        var relative = PATH_FS.relative(old_path, new_dirname);
        if (relative.charAt(0) !== ".") {
          throw new FS.ErrnoError(28);
        }
        relative = PATH_FS.relative(new_path, old_dirname);
        if (relative.charAt(0) !== ".") {
          throw new FS.ErrnoError(55);
        }
        var new_node;
        try {
          new_node = FS.lookupNode(new_dir, new_name);
        } catch (e) {
        }
        if (old_node === new_node) {
          return;
        }
        var isdir = FS.isDir(old_node.mode);
        var errCode = FS.mayDelete(old_dir, old_name, isdir);
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        errCode = new_node ? FS.mayDelete(new_dir, new_name, isdir) : FS.mayCreate(new_dir, new_name);
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        if (!old_dir.node_ops.rename) {
          throw new FS.ErrnoError(63);
        }
        if (FS.isMountpoint(old_node) || new_node && FS.isMountpoint(new_node)) {
          throw new FS.ErrnoError(10);
        }
        if (new_dir !== old_dir) {
          errCode = FS.nodePermissions(old_dir, "w");
          if (errCode) {
            throw new FS.ErrnoError(errCode);
          }
        }
        FS.hashRemoveNode(old_node);
        try {
          old_dir.node_ops.rename(old_node, new_dir, new_name);
          old_node.parent = new_dir;
        } catch (e) {
          throw e;
        } finally {
          FS.hashAddNode(old_node);
        }
      },
      rmdir(path) {
        var lookup = FS.lookupPath(path, { parent: true });
        var parent = lookup.node;
        var name = PATH.basename(path);
        var node = FS.lookupNode(parent, name);
        var errCode = FS.mayDelete(parent, name, true);
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        if (!parent.node_ops.rmdir) {
          throw new FS.ErrnoError(63);
        }
        if (FS.isMountpoint(node)) {
          throw new FS.ErrnoError(10);
        }
        parent.node_ops.rmdir(parent, name);
        FS.destroyNode(node);
      },
      readdir(path) {
        var lookup = FS.lookupPath(path, { follow: true });
        var node = lookup.node;
        if (!node.node_ops.readdir) {
          throw new FS.ErrnoError(54);
        }
        return node.node_ops.readdir(node);
      },
      unlink(path) {
        var lookup = FS.lookupPath(path, { parent: true });
        var parent = lookup.node;
        if (!parent) {
          throw new FS.ErrnoError(44);
        }
        var name = PATH.basename(path);
        var node = FS.lookupNode(parent, name);
        var errCode = FS.mayDelete(parent, name, false);
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        if (!parent.node_ops.unlink) {
          throw new FS.ErrnoError(63);
        }
        if (FS.isMountpoint(node)) {
          throw new FS.ErrnoError(10);
        }
        parent.node_ops.unlink(parent, name);
        FS.destroyNode(node);
      },
      readlink(path) {
        var lookup = FS.lookupPath(path);
        var link = lookup.node;
        if (!link) {
          throw new FS.ErrnoError(44);
        }
        if (!link.node_ops.readlink) {
          throw new FS.ErrnoError(28);
        }
        return PATH_FS.resolve(FS.getPath(link.parent), link.node_ops.readlink(link));
      },
      stat(path, dontFollow) {
        var lookup = FS.lookupPath(path, { follow: !dontFollow });
        var node = lookup.node;
        if (!node) {
          throw new FS.ErrnoError(44);
        }
        if (!node.node_ops.getattr) {
          throw new FS.ErrnoError(63);
        }
        return node.node_ops.getattr(node);
      },
      lstat(path) {
        return FS.stat(path, true);
      },
      chmod(path, mode, dontFollow) {
        var node;
        if (typeof path == "string") {
          var lookup = FS.lookupPath(path, { follow: !dontFollow });
          node = lookup.node;
        } else {
          node = path;
        }
        if (!node.node_ops.setattr) {
          throw new FS.ErrnoError(63);
        }
        node.node_ops.setattr(node, {
          mode: mode & 4095 | node.mode & -4096,
          timestamp: Date.now()
        });
      },
      lchmod(path, mode) {
        FS.chmod(path, mode, true);
      },
      fchmod(fd2, mode) {
        var stream = FS.getStreamChecked(fd2);
        FS.chmod(stream.node, mode);
      },
      chown(path, uid, gid, dontFollow) {
        var node;
        if (typeof path == "string") {
          var lookup = FS.lookupPath(path, { follow: !dontFollow });
          node = lookup.node;
        } else {
          node = path;
        }
        if (!node.node_ops.setattr) {
          throw new FS.ErrnoError(63);
        }
        node.node_ops.setattr(node, {
          timestamp: Date.now()
          // we ignore the uid / gid for now
        });
      },
      lchown(path, uid, gid) {
        FS.chown(path, uid, gid, true);
      },
      fchown(fd2, uid, gid) {
        var stream = FS.getStreamChecked(fd2);
        FS.chown(stream.node, uid, gid);
      },
      truncate(path, len) {
        if (len < 0) {
          throw new FS.ErrnoError(28);
        }
        var node;
        if (typeof path == "string") {
          var lookup = FS.lookupPath(path, { follow: true });
          node = lookup.node;
        } else {
          node = path;
        }
        if (!node.node_ops.setattr) {
          throw new FS.ErrnoError(63);
        }
        if (FS.isDir(node.mode)) {
          throw new FS.ErrnoError(31);
        }
        if (!FS.isFile(node.mode)) {
          throw new FS.ErrnoError(28);
        }
        var errCode = FS.nodePermissions(node, "w");
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        node.node_ops.setattr(node, {
          size: len,
          timestamp: Date.now()
        });
      },
      ftruncate(fd2, len) {
        var stream = FS.getStreamChecked(fd2);
        if ((stream.flags & 2097155) === 0) {
          throw new FS.ErrnoError(28);
        }
        FS.truncate(stream.node, len);
      },
      utime(path, atime, mtime) {
        var lookup = FS.lookupPath(path, { follow: true });
        var node = lookup.node;
        node.node_ops.setattr(node, {
          timestamp: Math.max(atime, mtime)
        });
      },
      open(path, flags, mode) {
        if (path === "") {
          throw new FS.ErrnoError(44);
        }
        flags = typeof flags == "string" ? FS_modeStringToFlags(flags) : flags;
        if (flags & 64) {
          mode = typeof mode == "undefined" ? 438 : mode;
          mode = mode & 4095 | 32768;
        } else {
          mode = 0;
        }
        var node;
        if (typeof path == "object") {
          node = path;
        } else {
          path = PATH.normalize(path);
          try {
            var lookup = FS.lookupPath(path, {
              follow: !(flags & 131072)
            });
            node = lookup.node;
          } catch (e) {
          }
        }
        var created = false;
        if (flags & 64) {
          if (node) {
            if (flags & 128) {
              throw new FS.ErrnoError(20);
            }
          } else {
            node = FS.mknod(path, mode, 0);
            created = true;
          }
        }
        if (!node) {
          throw new FS.ErrnoError(44);
        }
        if (FS.isChrdev(node.mode)) {
          flags &= -513;
        }
        if (flags & 65536 && !FS.isDir(node.mode)) {
          throw new FS.ErrnoError(54);
        }
        if (!created) {
          var errCode = FS.mayOpen(node, flags);
          if (errCode) {
            throw new FS.ErrnoError(errCode);
          }
        }
        if (flags & 512 && !created) {
          FS.truncate(node, 0);
        }
        flags &= -131713;
        var stream = FS.createStream({
          node,
          path: FS.getPath(node),
          // we want the absolute path to the node
          flags,
          seekable: true,
          position: 0,
          stream_ops: node.stream_ops,
          // used by the file family libc calls (fopen, fwrite, ferror, etc.)
          ungotten: [],
          error: false
        });
        if (stream.stream_ops.open) {
          stream.stream_ops.open(stream);
        }
        if (Module["logReadFiles"] && !(flags & 1)) {
          if (!(path in FS.readFiles)) {
            FS.readFiles[path] = 1;
          }
        }
        return stream;
      },
      close(stream) {
        if (FS.isClosed(stream)) {
          throw new FS.ErrnoError(8);
        }
        if (stream.getdents) stream.getdents = null;
        try {
          if (stream.stream_ops.close) {
            stream.stream_ops.close(stream);
          }
        } catch (e) {
          throw e;
        } finally {
          FS.closeStream(stream.fd);
        }
        stream.fd = null;
      },
      isClosed(stream) {
        return stream.fd === null;
      },
      llseek(stream, offset, whence) {
        if (FS.isClosed(stream)) {
          throw new FS.ErrnoError(8);
        }
        if (!stream.seekable || !stream.stream_ops.llseek) {
          throw new FS.ErrnoError(70);
        }
        if (whence != 0 && whence != 1 && whence != 2) {
          throw new FS.ErrnoError(28);
        }
        stream.position = stream.stream_ops.llseek(stream, offset, whence);
        stream.ungotten = [];
        return stream.position;
      },
      read(stream, buffer, offset, length, position) {
        assert(offset >= 0);
        if (length < 0 || position < 0) {
          throw new FS.ErrnoError(28);
        }
        if (FS.isClosed(stream)) {
          throw new FS.ErrnoError(8);
        }
        if ((stream.flags & 2097155) === 1) {
          throw new FS.ErrnoError(8);
        }
        if (FS.isDir(stream.node.mode)) {
          throw new FS.ErrnoError(31);
        }
        if (!stream.stream_ops.read) {
          throw new FS.ErrnoError(28);
        }
        var seeking = typeof position != "undefined";
        if (!seeking) {
          position = stream.position;
        } else if (!stream.seekable) {
          throw new FS.ErrnoError(70);
        }
        var bytesRead = stream.stream_ops.read(stream, buffer, offset, length, position);
        if (!seeking) stream.position += bytesRead;
        return bytesRead;
      },
      write(stream, buffer, offset, length, position, canOwn) {
        assert(offset >= 0);
        if (length < 0 || position < 0) {
          throw new FS.ErrnoError(28);
        }
        if (FS.isClosed(stream)) {
          throw new FS.ErrnoError(8);
        }
        if ((stream.flags & 2097155) === 0) {
          throw new FS.ErrnoError(8);
        }
        if (FS.isDir(stream.node.mode)) {
          throw new FS.ErrnoError(31);
        }
        if (!stream.stream_ops.write) {
          throw new FS.ErrnoError(28);
        }
        if (stream.seekable && stream.flags & 1024) {
          FS.llseek(stream, 0, 2);
        }
        var seeking = typeof position != "undefined";
        if (!seeking) {
          position = stream.position;
        } else if (!stream.seekable) {
          throw new FS.ErrnoError(70);
        }
        var bytesWritten = stream.stream_ops.write(stream, buffer, offset, length, position, canOwn);
        if (!seeking) stream.position += bytesWritten;
        return bytesWritten;
      },
      allocate(stream, offset, length) {
        if (FS.isClosed(stream)) {
          throw new FS.ErrnoError(8);
        }
        if (offset < 0 || length <= 0) {
          throw new FS.ErrnoError(28);
        }
        if ((stream.flags & 2097155) === 0) {
          throw new FS.ErrnoError(8);
        }
        if (!FS.isFile(stream.node.mode) && !FS.isDir(stream.node.mode)) {
          throw new FS.ErrnoError(43);
        }
        if (!stream.stream_ops.allocate) {
          throw new FS.ErrnoError(138);
        }
        stream.stream_ops.allocate(stream, offset, length);
      },
      mmap(stream, length, position, prot, flags) {
        if ((prot & 2) !== 0 && (flags & 2) === 0 && (stream.flags & 2097155) !== 2) {
          throw new FS.ErrnoError(2);
        }
        if ((stream.flags & 2097155) === 1) {
          throw new FS.ErrnoError(2);
        }
        if (!stream.stream_ops.mmap) {
          throw new FS.ErrnoError(43);
        }
        if (!length) {
          throw new FS.ErrnoError(28);
        }
        return stream.stream_ops.mmap(stream, length, position, prot, flags);
      },
      msync(stream, buffer, offset, length, mmapFlags) {
        assert(offset >= 0);
        if (!stream.stream_ops.msync) {
          return 0;
        }
        return stream.stream_ops.msync(stream, buffer, offset, length, mmapFlags);
      },
      ioctl(stream, cmd, arg) {
        if (!stream.stream_ops.ioctl) {
          throw new FS.ErrnoError(59);
        }
        return stream.stream_ops.ioctl(stream, cmd, arg);
      },
      readFile(path, opts = {}) {
        opts.flags = opts.flags || 0;
        opts.encoding = opts.encoding || "binary";
        if (opts.encoding !== "utf8" && opts.encoding !== "binary") {
          throw new Error(`Invalid encoding type "${opts.encoding}"`);
        }
        var ret;
        var stream = FS.open(path, opts.flags);
        var stat = FS.stat(path);
        var length = stat.size;
        var buf = new Uint8Array(length);
        FS.read(stream, buf, 0, length, 0);
        if (opts.encoding === "utf8") {
          ret = UTF8ArrayToString(buf);
        } else if (opts.encoding === "binary") {
          ret = buf;
        }
        FS.close(stream);
        return ret;
      },
      writeFile(path, data, opts = {}) {
        opts.flags = opts.flags || 577;
        var stream = FS.open(path, opts.flags, opts.mode);
        if (typeof data == "string") {
          var buf = new Uint8Array(lengthBytesUTF8(data) + 1);
          var actualNumBytes = stringToUTF8Array(data, buf, 0, buf.length);
          FS.write(stream, buf, 0, actualNumBytes, void 0, opts.canOwn);
        } else if (ArrayBuffer.isView(data)) {
          FS.write(stream, data, 0, data.byteLength, void 0, opts.canOwn);
        } else {
          throw new Error("Unsupported data type");
        }
        FS.close(stream);
      },
      cwd: () => FS.currentPath,
      chdir(path) {
        var lookup = FS.lookupPath(path, { follow: true });
        if (lookup.node === null) {
          throw new FS.ErrnoError(44);
        }
        if (!FS.isDir(lookup.node.mode)) {
          throw new FS.ErrnoError(54);
        }
        var errCode = FS.nodePermissions(lookup.node, "x");
        if (errCode) {
          throw new FS.ErrnoError(errCode);
        }
        FS.currentPath = lookup.path;
      },
      createDefaultDirectories() {
        FS.mkdir("/tmp");
        FS.mkdir("/home");
        FS.mkdir("/home/web_user");
      },
      createDefaultDevices() {
        FS.mkdir("/dev");
        FS.registerDevice(FS.makedev(1, 3), {
          read: () => 0,
          write: (stream, buffer, offset, length, pos) => length
        });
        FS.mkdev("/dev/null", FS.makedev(1, 3));
        TTY.register(FS.makedev(5, 0), TTY.default_tty_ops);
        TTY.register(FS.makedev(6, 0), TTY.default_tty1_ops);
        FS.mkdev("/dev/tty", FS.makedev(5, 0));
        FS.mkdev("/dev/tty1", FS.makedev(6, 0));
        var randomBuffer = new Uint8Array(1024), randomLeft = 0;
        var randomByte = () => {
          if (randomLeft === 0) {
            randomLeft = randomFill(randomBuffer).byteLength;
          }
          return randomBuffer[--randomLeft];
        };
        FS.createDevice("/dev", "random", randomByte);
        FS.createDevice("/dev", "urandom", randomByte);
        FS.mkdir("/dev/shm");
        FS.mkdir("/dev/shm/tmp");
      },
      createSpecialDirectories() {
        FS.mkdir("/proc");
        var proc_self = FS.mkdir("/proc/self");
        FS.mkdir("/proc/self/fd");
        FS.mount({
          mount() {
            var node = FS.createNode(proc_self, "fd", 16384 | 511, 73);
            node.node_ops = {
              lookup(parent, name) {
                var fd2 = +name;
                var stream = FS.getStreamChecked(fd2);
                var ret = {
                  parent: null,
                  mount: { mountpoint: "fake" },
                  node_ops: { readlink: () => stream.path }
                };
                ret.parent = ret;
                return ret;
              }
            };
            return node;
          }
        }, {}, "/proc/self/fd");
      },
      createStandardStreams(input, output, error) {
        if (input) {
          FS.createDevice("/dev", "stdin", input);
        } else {
          FS.symlink("/dev/tty", "/dev/stdin");
        }
        if (output) {
          FS.createDevice("/dev", "stdout", null, output);
        } else {
          FS.symlink("/dev/tty", "/dev/stdout");
        }
        if (error) {
          FS.createDevice("/dev", "stderr", null, error);
        } else {
          FS.symlink("/dev/tty1", "/dev/stderr");
        }
        var stdin = FS.open("/dev/stdin", 0);
        var stdout = FS.open("/dev/stdout", 1);
        var stderr = FS.open("/dev/stderr", 1);
        assert(stdin.fd === 0, `invalid handle for stdin (${stdin.fd})`);
        assert(stdout.fd === 1, `invalid handle for stdout (${stdout.fd})`);
        assert(stderr.fd === 2, `invalid handle for stderr (${stderr.fd})`);
      },
      staticInit() {
        [44].forEach((code) => {
          FS.genericErrors[code] = new FS.ErrnoError(code);
          FS.genericErrors[code].stack = "<generic error, no stack>";
        });
        FS.nameTable = new Array(4096);
        FS.mount(MEMFS, {}, "/");
        FS.createDefaultDirectories();
        FS.createDefaultDevices();
        FS.createSpecialDirectories();
        FS.filesystems = {
          "MEMFS": MEMFS
        };
      },
      init(input, output, error) {
        assert(!FS.initialized, "FS.init was previously called. If you want to initialize later with custom parameters, remove any earlier calls (note that one is automatically added to the generated code)");
        FS.initialized = true;
        input ??= Module["stdin"];
        output ??= Module["stdout"];
        error ??= Module["stderr"];
        FS.createStandardStreams(input, output, error);
      },
      quit() {
        FS.initialized = false;
        _fflush(0);
        for (var i2 = 0; i2 < FS.streams.length; i2++) {
          var stream = FS.streams[i2];
          if (!stream) {
            continue;
          }
          FS.close(stream);
        }
      },
      findObject(path, dontResolveLastLink) {
        var ret = FS.analyzePath(path, dontResolveLastLink);
        if (!ret.exists) {
          return null;
        }
        return ret.object;
      },
      analyzePath(path, dontResolveLastLink) {
        try {
          var lookup = FS.lookupPath(path, { follow: !dontResolveLastLink });
          path = lookup.path;
        } catch (e) {
        }
        var ret = {
          isRoot: false,
          exists: false,
          error: 0,
          name: null,
          path: null,
          object: null,
          parentExists: false,
          parentPath: null,
          parentObject: null
        };
        try {
          var lookup = FS.lookupPath(path, { parent: true });
          ret.parentExists = true;
          ret.parentPath = lookup.path;
          ret.parentObject = lookup.node;
          ret.name = PATH.basename(path);
          lookup = FS.lookupPath(path, { follow: !dontResolveLastLink });
          ret.exists = true;
          ret.path = lookup.path;
          ret.object = lookup.node;
          ret.name = lookup.node.name;
          ret.isRoot = lookup.path === "/";
        } catch (e) {
          ret.error = e.errno;
        }
        return ret;
      },
      createPath(parent, path, canRead, canWrite) {
        parent = typeof parent == "string" ? parent : FS.getPath(parent);
        var parts = path.split("/").reverse();
        while (parts.length) {
          var part = parts.pop();
          if (!part) continue;
          var current = PATH.join2(parent, part);
          try {
            FS.mkdir(current);
          } catch (e) {
          }
          parent = current;
        }
        return current;
      },
      createFile(parent, name, properties, canRead, canWrite) {
        var path = PATH.join2(typeof parent == "string" ? parent : FS.getPath(parent), name);
        var mode = FS_getMode(canRead, canWrite);
        return FS.create(path, mode);
      },
      createDataFile(parent, name, data, canRead, canWrite, canOwn) {
        var path = name;
        if (parent) {
          parent = typeof parent == "string" ? parent : FS.getPath(parent);
          path = name ? PATH.join2(parent, name) : parent;
        }
        var mode = FS_getMode(canRead, canWrite);
        var node = FS.create(path, mode);
        if (data) {
          if (typeof data == "string") {
            var arr = new Array(data.length);
            for (var i2 = 0, len = data.length; i2 < len; ++i2) arr[i2] = data.charCodeAt(i2);
            data = arr;
          }
          FS.chmod(node, mode | 146);
          var stream = FS.open(node, 577);
          FS.write(stream, data, 0, data.length, 0, canOwn);
          FS.close(stream);
          FS.chmod(node, mode);
        }
      },
      createDevice(parent, name, input, output) {
        var path = PATH.join2(typeof parent == "string" ? parent : FS.getPath(parent), name);
        var mode = FS_getMode(!!input, !!output);
        FS.createDevice.major ??= 64;
        var dev = FS.makedev(FS.createDevice.major++, 0);
        FS.registerDevice(dev, {
          open(stream) {
            stream.seekable = false;
          },
          close(stream) {
            if (output?.buffer?.length) {
              output(10);
            }
          },
          read(stream, buffer, offset, length, pos) {
            var bytesRead = 0;
            for (var i2 = 0; i2 < length; i2++) {
              var result;
              try {
                result = input();
              } catch (e) {
                throw new FS.ErrnoError(29);
              }
              if (result === void 0 && bytesRead === 0) {
                throw new FS.ErrnoError(6);
              }
              if (result === null || result === void 0) break;
              bytesRead++;
              buffer[offset + i2] = result;
            }
            if (bytesRead) {
              stream.node.timestamp = Date.now();
            }
            return bytesRead;
          },
          write(stream, buffer, offset, length, pos) {
            for (var i2 = 0; i2 < length; i2++) {
              try {
                output(buffer[offset + i2]);
              } catch (e) {
                throw new FS.ErrnoError(29);
              }
            }
            if (length) {
              stream.node.timestamp = Date.now();
            }
            return i2;
          }
        });
        return FS.mkdev(path, mode, dev);
      },
      forceLoadFile(obj) {
        if (obj.isDevice || obj.isFolder || obj.link || obj.contents) return true;
        if (typeof XMLHttpRequest != "undefined") {
          throw new Error("Lazy loading should have been performed (contents set) in createLazyFile, but it was not. Lazy loading only works in web workers. Use --embed-file or --preload-file in emcc on the main thread.");
        } else {
          try {
            obj.contents = readBinary(obj.url);
            obj.usedBytes = obj.contents.length;
          } catch (e) {
            throw new FS.ErrnoError(29);
          }
        }
      },
      createLazyFile(parent, name, url, canRead, canWrite) {
        class LazyUint8Array {
          constructor() {
            this.lengthKnown = false;
            this.chunks = [];
          }
          get(idx) {
            if (idx > this.length - 1 || idx < 0) {
              return void 0;
            }
            var chunkOffset = idx % this.chunkSize;
            var chunkNum = idx / this.chunkSize | 0;
            return this.getter(chunkNum)[chunkOffset];
          }
          setDataGetter(getter) {
            this.getter = getter;
          }
          cacheLength() {
            var xhr = new XMLHttpRequest();
            xhr.open("HEAD", url, false);
            xhr.send(null);
            if (!(xhr.status >= 200 && xhr.status < 300 || xhr.status === 304)) throw new Error("Couldn't load " + url + ". Status: " + xhr.status);
            var datalength = Number(xhr.getResponseHeader("Content-length"));
            var header;
            var hasByteServing = (header = xhr.getResponseHeader("Accept-Ranges")) && header === "bytes";
            var usesGzip = (header = xhr.getResponseHeader("Content-Encoding")) && header === "gzip";
            var chunkSize = 1024 * 1024;
            if (!hasByteServing) chunkSize = datalength;
            var doXHR = (from, to) => {
              if (from > to) throw new Error("invalid range (" + from + ", " + to + ") or no bytes requested!");
              if (to > datalength - 1) throw new Error("only " + datalength + " bytes available! programmer error!");
              var xhr2 = new XMLHttpRequest();
              xhr2.open("GET", url, false);
              if (datalength !== chunkSize) xhr2.setRequestHeader("Range", "bytes=" + from + "-" + to);
              xhr2.responseType = "arraybuffer";
              if (xhr2.overrideMimeType) {
                xhr2.overrideMimeType("text/plain; charset=x-user-defined");
              }
              xhr2.send(null);
              if (!(xhr2.status >= 200 && xhr2.status < 300 || xhr2.status === 304)) throw new Error("Couldn't load " + url + ". Status: " + xhr2.status);
              if (xhr2.response !== void 0) {
                return new Uint8Array(
                  /** @type{Array<number>} */
                  xhr2.response || []
                );
              }
              return intArrayFromString(xhr2.responseText || "");
            };
            var lazyArray2 = this;
            lazyArray2.setDataGetter((chunkNum) => {
              var start = chunkNum * chunkSize;
              var end = (chunkNum + 1) * chunkSize - 1;
              end = Math.min(end, datalength - 1);
              if (typeof lazyArray2.chunks[chunkNum] == "undefined") {
                lazyArray2.chunks[chunkNum] = doXHR(start, end);
              }
              if (typeof lazyArray2.chunks[chunkNum] == "undefined") throw new Error("doXHR failed!");
              return lazyArray2.chunks[chunkNum];
            });
            if (usesGzip || !datalength) {
              chunkSize = datalength = 1;
              datalength = this.getter(0).length;
              chunkSize = datalength;
              out("LazyFiles on gzip forces download of the whole file when length is accessed");
            }
            this._length = datalength;
            this._chunkSize = chunkSize;
            this.lengthKnown = true;
          }
          get length() {
            if (!this.lengthKnown) {
              this.cacheLength();
            }
            return this._length;
          }
          get chunkSize() {
            if (!this.lengthKnown) {
              this.cacheLength();
            }
            return this._chunkSize;
          }
        }
        if (typeof XMLHttpRequest != "undefined") {
          if (!ENVIRONMENT_IS_WORKER) throw "Cannot do synchronous binary XHRs outside webworkers in modern browsers. Use --embed-file or --preload-file in emcc";
          var lazyArray = new LazyUint8Array();
          var properties = { isDevice: false, contents: lazyArray };
        } else {
          var properties = { isDevice: false, url };
        }
        var node = FS.createFile(parent, name, properties, canRead, canWrite);
        if (properties.contents) {
          node.contents = properties.contents;
        } else if (properties.url) {
          node.contents = null;
          node.url = properties.url;
        }
        Object.defineProperties(node, {
          usedBytes: {
            get: function() {
              return this.contents.length;
            }
          }
        });
        var stream_ops = {};
        var keys = Object.keys(node.stream_ops);
        keys.forEach((key) => {
          var fn = node.stream_ops[key];
          stream_ops[key] = (...args) => {
            FS.forceLoadFile(node);
            return fn(...args);
          };
        });
        function writeChunks(stream, buffer, offset, length, position) {
          var contents = stream.node.contents;
          if (position >= contents.length)
            return 0;
          var size = Math.min(contents.length - position, length);
          assert(size >= 0);
          if (contents.slice) {
            for (var i2 = 0; i2 < size; i2++) {
              buffer[offset + i2] = contents[position + i2];
            }
          } else {
            for (var i2 = 0; i2 < size; i2++) {
              buffer[offset + i2] = contents.get(position + i2);
            }
          }
          return size;
        }
        stream_ops.read = (stream, buffer, offset, length, position) => {
          FS.forceLoadFile(node);
          return writeChunks(stream, buffer, offset, length, position);
        };
        stream_ops.mmap = (stream, length, position, prot, flags) => {
          FS.forceLoadFile(node);
          var ptr = mmapAlloc(length);
          if (!ptr) {
            throw new FS.ErrnoError(48);
          }
          writeChunks(stream, HEAP8, ptr, length, position);
          return { ptr, allocated: true };
        };
        node.stream_ops = stream_ops;
        return node;
      },
      absolutePath() {
        abort("FS.absolutePath has been removed; use PATH_FS.resolve instead");
      },
      createFolder() {
        abort("FS.createFolder has been removed; use FS.mkdir instead");
      },
      createLink() {
        abort("FS.createLink has been removed; use FS.symlink instead");
      },
      joinPath() {
        abort("FS.joinPath has been removed; use PATH.join instead");
      },
      mmapAlloc() {
        abort("FS.mmapAlloc has been replaced by the top level function mmapAlloc");
      },
      standardizePath() {
        abort("FS.standardizePath has been removed; use PATH.normalize instead");
      }
    };
    var SYSCALLS = {
      DEFAULT_POLLMASK: 5,
      calculateAt(dirfd, path, allowEmpty) {
        if (PATH.isAbs(path)) {
          return path;
        }
        var dir;
        if (dirfd === -100) {
          dir = FS.cwd();
        } else {
          var dirstream = SYSCALLS.getStreamFromFD(dirfd);
          dir = dirstream.path;
        }
        if (path.length == 0) {
          if (!allowEmpty) {
            throw new FS.ErrnoError(44);
          }
          return dir;
        }
        return PATH.join2(dir, path);
      },
      doStat(func, path, buf) {
        var stat = func(path);
        HEAP32[buf >> 2] = stat.dev;
        HEAP32[buf + 4 >> 2] = stat.mode;
        HEAPU32[buf + 8 >> 2] = stat.nlink;
        HEAP32[buf + 12 >> 2] = stat.uid;
        HEAP32[buf + 16 >> 2] = stat.gid;
        HEAP32[buf + 20 >> 2] = stat.rdev;
        tempI64 = [stat.size >>> 0, (tempDouble = stat.size, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[buf + 24 >> 2] = tempI64[0], HEAP32[buf + 28 >> 2] = tempI64[1];
        HEAP32[buf + 32 >> 2] = 4096;
        HEAP32[buf + 36 >> 2] = stat.blocks;
        var atime = stat.atime.getTime();
        var mtime = stat.mtime.getTime();
        var ctime = stat.ctime.getTime();
        tempI64 = [Math.floor(atime / 1e3) >>> 0, (tempDouble = Math.floor(atime / 1e3), +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[buf + 40 >> 2] = tempI64[0], HEAP32[buf + 44 >> 2] = tempI64[1];
        HEAPU32[buf + 48 >> 2] = atime % 1e3 * 1e3 * 1e3;
        tempI64 = [Math.floor(mtime / 1e3) >>> 0, (tempDouble = Math.floor(mtime / 1e3), +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[buf + 56 >> 2] = tempI64[0], HEAP32[buf + 60 >> 2] = tempI64[1];
        HEAPU32[buf + 64 >> 2] = mtime % 1e3 * 1e3 * 1e3;
        tempI64 = [Math.floor(ctime / 1e3) >>> 0, (tempDouble = Math.floor(ctime / 1e3), +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[buf + 72 >> 2] = tempI64[0], HEAP32[buf + 76 >> 2] = tempI64[1];
        HEAPU32[buf + 80 >> 2] = ctime % 1e3 * 1e3 * 1e3;
        tempI64 = [stat.ino >>> 0, (tempDouble = stat.ino, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[buf + 88 >> 2] = tempI64[0], HEAP32[buf + 92 >> 2] = tempI64[1];
        return 0;
      },
      doMsync(addr, stream, len, flags, offset) {
        if (!FS.isFile(stream.node.mode)) {
          throw new FS.ErrnoError(43);
        }
        if (flags & 2) {
          return 0;
        }
        var buffer = HEAPU8.slice(addr, addr + len);
        FS.msync(stream, buffer, offset, len, flags);
      },
      getStreamFromFD(fd2) {
        var stream = FS.getStreamChecked(fd2);
        return stream;
      },
      varargs: void 0,
      getStr(ptr) {
        var ret = UTF8ToString(ptr);
        return ret;
      }
    };
    function ___syscall_fcntl64(fd2, cmd, varargs) {
      SYSCALLS.varargs = varargs;
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        switch (cmd) {
          case 0: {
            var arg = syscallGetVarargI();
            if (arg < 0) {
              return -28;
            }
            while (FS.streams[arg]) {
              arg++;
            }
            var newStream;
            newStream = FS.dupStream(stream, arg);
            return newStream.fd;
          }
          case 1:
          case 2:
            return 0;
          // FD_CLOEXEC makes no sense for a single process.
          case 3:
            return stream.flags;
          case 4: {
            var arg = syscallGetVarargI();
            stream.flags |= arg;
            return 0;
          }
          case 12: {
            var arg = syscallGetVarargP();
            var offset = 0;
            HEAP16[arg + offset >> 1] = 2;
            return 0;
          }
          case 13:
          case 14:
            return 0;
        }
        return -28;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_fstat64(fd2, buf) {
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        return SYSCALLS.doStat(FS.stat, stream.path, buf);
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    var convertI32PairToI53Checked = (lo, hi) => {
      assert(lo == lo >>> 0 || lo == (lo | 0));
      assert(hi === (hi | 0));
      return hi + 2097152 >>> 0 < 4194305 - !!lo ? (lo >>> 0) + hi * 4294967296 : NaN;
    };
    function ___syscall_ftruncate64(fd2, length_low, length_high) {
      var length = convertI32PairToI53Checked(length_low, length_high);
      try {
        if (isNaN(length)) return 61;
        FS.ftruncate(fd2, length);
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    var stringToUTF8 = (str, outPtr, maxBytesToWrite) => {
      assert(typeof maxBytesToWrite == "number", "stringToUTF8(str, outPtr, maxBytesToWrite) is missing the third parameter that specifies the length of the output buffer!");
      return stringToUTF8Array(str, HEAPU8, outPtr, maxBytesToWrite);
    };
    function ___syscall_getdents64(fd2, dirp, count) {
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        stream.getdents ||= FS.readdir(stream.path);
        var struct_size = 280;
        var pos = 0;
        var off = FS.llseek(stream, 0, 1);
        var idx = Math.floor(off / struct_size);
        while (idx < stream.getdents.length && pos + struct_size <= count) {
          var id;
          var type;
          var name = stream.getdents[idx];
          if (name === ".") {
            id = stream.node.id;
            type = 4;
          } else if (name === "..") {
            var lookup = FS.lookupPath(stream.path, { parent: true });
            id = lookup.node.id;
            type = 4;
          } else {
            var child = FS.lookupNode(stream.node, name);
            id = child.id;
            type = FS.isChrdev(child.mode) ? 2 : (
              // DT_CHR, character device.
              FS.isDir(child.mode) ? 4 : (
                // DT_DIR, directory.
                FS.isLink(child.mode) ? 10 : (
                  // DT_LNK, symbolic link.
                  8
                )
              )
            );
          }
          assert(id);
          tempI64 = [id >>> 0, (tempDouble = id, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[dirp + pos >> 2] = tempI64[0], HEAP32[dirp + pos + 4 >> 2] = tempI64[1];
          tempI64 = [(idx + 1) * struct_size >>> 0, (tempDouble = (idx + 1) * struct_size, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[dirp + pos + 8 >> 2] = tempI64[0], HEAP32[dirp + pos + 12 >> 2] = tempI64[1];
          HEAP16[dirp + pos + 16 >> 1] = 280;
          HEAP8[dirp + pos + 18] = type;
          stringToUTF8(name, dirp + pos + 19, 256);
          pos += struct_size;
          idx += 1;
        }
        FS.llseek(stream, idx * struct_size, 0);
        return pos;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_ioctl(fd2, op, varargs) {
      SYSCALLS.varargs = varargs;
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        switch (op) {
          case 21509: {
            if (!stream.tty) return -59;
            return 0;
          }
          case 21505: {
            if (!stream.tty) return -59;
            if (stream.tty.ops.ioctl_tcgets) {
              var termios = stream.tty.ops.ioctl_tcgets(stream);
              var argp = syscallGetVarargP();
              HEAP32[argp >> 2] = termios.c_iflag || 0;
              HEAP32[argp + 4 >> 2] = termios.c_oflag || 0;
              HEAP32[argp + 8 >> 2] = termios.c_cflag || 0;
              HEAP32[argp + 12 >> 2] = termios.c_lflag || 0;
              for (var i2 = 0; i2 < 32; i2++) {
                HEAP8[argp + i2 + 17] = termios.c_cc[i2] || 0;
              }
              return 0;
            }
            return 0;
          }
          case 21510:
          case 21511:
          case 21512: {
            if (!stream.tty) return -59;
            return 0;
          }
          case 21506:
          case 21507:
          case 21508: {
            if (!stream.tty) return -59;
            if (stream.tty.ops.ioctl_tcsets) {
              var argp = syscallGetVarargP();
              var c_iflag = HEAP32[argp >> 2];
              var c_oflag = HEAP32[argp + 4 >> 2];
              var c_cflag = HEAP32[argp + 8 >> 2];
              var c_lflag = HEAP32[argp + 12 >> 2];
              var c_cc = [];
              for (var i2 = 0; i2 < 32; i2++) {
                c_cc.push(HEAP8[argp + i2 + 17]);
              }
              return stream.tty.ops.ioctl_tcsets(stream.tty, op, { c_iflag, c_oflag, c_cflag, c_lflag, c_cc });
            }
            return 0;
          }
          case 21519: {
            if (!stream.tty) return -59;
            var argp = syscallGetVarargP();
            HEAP32[argp >> 2] = 0;
            return 0;
          }
          case 21520: {
            if (!stream.tty) return -59;
            return -28;
          }
          case 21531: {
            var argp = syscallGetVarargP();
            return FS.ioctl(stream, op, argp);
          }
          case 21523: {
            if (!stream.tty) return -59;
            if (stream.tty.ops.ioctl_tiocgwinsz) {
              var winsize = stream.tty.ops.ioctl_tiocgwinsz(stream.tty);
              var argp = syscallGetVarargP();
              HEAP16[argp >> 1] = winsize[0];
              HEAP16[argp + 2 >> 1] = winsize[1];
            }
            return 0;
          }
          case 21524: {
            if (!stream.tty) return -59;
            return 0;
          }
          case 21515: {
            if (!stream.tty) return -59;
            return 0;
          }
          default:
            return -28;
        }
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_lstat64(path, buf) {
      try {
        path = SYSCALLS.getStr(path);
        return SYSCALLS.doStat(FS.lstat, path, buf);
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_newfstatat(dirfd, path, buf, flags) {
      try {
        path = SYSCALLS.getStr(path);
        var nofollow = flags & 256;
        var allowEmpty = flags & 4096;
        flags = flags & ~6400;
        assert(!flags, `unknown flags in __syscall_newfstatat: ${flags}`);
        path = SYSCALLS.calculateAt(dirfd, path, allowEmpty);
        return SYSCALLS.doStat(nofollow ? FS.lstat : FS.stat, path, buf);
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_openat(dirfd, path, flags, varargs) {
      SYSCALLS.varargs = varargs;
      try {
        path = SYSCALLS.getStr(path);
        path = SYSCALLS.calculateAt(dirfd, path);
        var mode = varargs ? syscallGetVarargI() : 0;
        return FS.open(path, flags, mode).fd;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_rmdir(path) {
      try {
        path = SYSCALLS.getStr(path);
        FS.rmdir(path);
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_stat64(path, buf) {
      try {
        path = SYSCALLS.getStr(path);
        return SYSCALLS.doStat(FS.stat, path, buf);
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    function ___syscall_unlinkat(dirfd, path, flags) {
      try {
        path = SYSCALLS.getStr(path);
        path = SYSCALLS.calculateAt(dirfd, path);
        if (flags === 0) {
          FS.unlink(path);
        } else if (flags === 512) {
          FS.rmdir(path);
        } else {
          abort("Invalid flags passed to unlinkat");
        }
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return -e.errno;
      }
    }
    var __abort_js = () => {
      abort("native code called abort()");
    };
    var __emscripten_memcpy_js = (dest, src, num) => HEAPU8.copyWithin(dest, src, src + num);
    var __emscripten_throw_longjmp = () => {
      throw Infinity;
    };
    function __gmtime_js(time_low, time_high, tmPtr) {
      var time = convertI32PairToI53Checked(time_low, time_high);
      var date = new Date(time * 1e3);
      HEAP32[tmPtr >> 2] = date.getUTCSeconds();
      HEAP32[tmPtr + 4 >> 2] = date.getUTCMinutes();
      HEAP32[tmPtr + 8 >> 2] = date.getUTCHours();
      HEAP32[tmPtr + 12 >> 2] = date.getUTCDate();
      HEAP32[tmPtr + 16 >> 2] = date.getUTCMonth();
      HEAP32[tmPtr + 20 >> 2] = date.getUTCFullYear() - 1900;
      HEAP32[tmPtr + 24 >> 2] = date.getUTCDay();
      var start = Date.UTC(date.getUTCFullYear(), 0, 1, 0, 0, 0, 0);
      var yday = (date.getTime() - start) / (1e3 * 60 * 60 * 24) | 0;
      HEAP32[tmPtr + 28 >> 2] = yday;
    }
    var isLeapYear = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    var MONTH_DAYS_LEAP_CUMULATIVE = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
    var MONTH_DAYS_REGULAR_CUMULATIVE = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    var ydayFromDate = (date) => {
      var leap = isLeapYear(date.getFullYear());
      var monthDaysCumulative = leap ? MONTH_DAYS_LEAP_CUMULATIVE : MONTH_DAYS_REGULAR_CUMULATIVE;
      var yday = monthDaysCumulative[date.getMonth()] + date.getDate() - 1;
      return yday;
    };
    function __localtime_js(time_low, time_high, tmPtr) {
      var time = convertI32PairToI53Checked(time_low, time_high);
      var date = new Date(time * 1e3);
      HEAP32[tmPtr >> 2] = date.getSeconds();
      HEAP32[tmPtr + 4 >> 2] = date.getMinutes();
      HEAP32[tmPtr + 8 >> 2] = date.getHours();
      HEAP32[tmPtr + 12 >> 2] = date.getDate();
      HEAP32[tmPtr + 16 >> 2] = date.getMonth();
      HEAP32[tmPtr + 20 >> 2] = date.getFullYear() - 1900;
      HEAP32[tmPtr + 24 >> 2] = date.getDay();
      var yday = ydayFromDate(date) | 0;
      HEAP32[tmPtr + 28 >> 2] = yday;
      HEAP32[tmPtr + 36 >> 2] = -(date.getTimezoneOffset() * 60);
      var start = new Date(date.getFullYear(), 0, 1);
      var summerOffset = new Date(date.getFullYear(), 6, 1).getTimezoneOffset();
      var winterOffset = start.getTimezoneOffset();
      var dst = (summerOffset != winterOffset && date.getTimezoneOffset() == Math.min(winterOffset, summerOffset)) | 0;
      HEAP32[tmPtr + 32 >> 2] = dst;
    }
    var __tzset_js = (timezone, daylight, std_name, dst_name) => {
      var currentYear = (/* @__PURE__ */ new Date()).getFullYear();
      var winter = new Date(currentYear, 0, 1);
      var summer = new Date(currentYear, 6, 1);
      var winterOffset = winter.getTimezoneOffset();
      var summerOffset = summer.getTimezoneOffset();
      var stdTimezoneOffset = Math.max(winterOffset, summerOffset);
      HEAPU32[timezone >> 2] = stdTimezoneOffset * 60;
      HEAP32[daylight >> 2] = Number(winterOffset != summerOffset);
      var extractZone = (timezoneOffset) => {
        var sign = timezoneOffset >= 0 ? "-" : "+";
        var absOffset = Math.abs(timezoneOffset);
        var hours = String(Math.floor(absOffset / 60)).padStart(2, "0");
        var minutes = String(absOffset % 60).padStart(2, "0");
        return `UTC${sign}${hours}${minutes}`;
      };
      var winterName = extractZone(winterOffset);
      var summerName = extractZone(summerOffset);
      assert(winterName);
      assert(summerName);
      assert(lengthBytesUTF8(winterName) <= 16, `timezone name truncated to fit in TZNAME_MAX (${winterName})`);
      assert(lengthBytesUTF8(summerName) <= 16, `timezone name truncated to fit in TZNAME_MAX (${summerName})`);
      if (summerOffset < winterOffset) {
        stringToUTF8(winterName, std_name, 17);
        stringToUTF8(summerName, dst_name, 17);
      } else {
        stringToUTF8(winterName, dst_name, 17);
        stringToUTF8(summerName, std_name, 17);
      }
    };
    var _emscripten_date_now = () => Date.now();
    var getHeapMax = () => (
      // Stay one Wasm page short of 4GB: while e.g. Chrome is able to allocate
      // full 4GB Wasm memories, the size will wrap back to 0 bytes in Wasm side
      // for any code that deals with heap sizes, which would require special
      // casing all heap size related code to treat 0 specially.
      2147483648
    );
    var growMemory = (size) => {
      var b = wasmMemory.buffer;
      var pages2 = (size - b.byteLength + 65535) / 65536 | 0;
      try {
        wasmMemory.grow(pages2);
        updateMemoryViews();
        return 1;
      } catch (e) {
        err2(`growMemory: Attempted to grow heap from ${b.byteLength} bytes to ${size} bytes, but got error: ${e}`);
      }
    };
    var _emscripten_resize_heap = (requestedSize) => {
      var oldSize = HEAPU8.length;
      requestedSize >>>= 0;
      assert(requestedSize > oldSize);
      var maxHeapSize = getHeapMax();
      if (requestedSize > maxHeapSize) {
        err2(`Cannot enlarge memory, requested ${requestedSize} bytes, but the limit is ${maxHeapSize} bytes!`);
        return false;
      }
      for (var cutDown = 1; cutDown <= 4; cutDown *= 2) {
        var overGrownHeapSize = oldSize * (1 + 0.2 / cutDown);
        overGrownHeapSize = Math.min(overGrownHeapSize, requestedSize + 100663296);
        var newSize = Math.min(maxHeapSize, alignMemory(Math.max(requestedSize, overGrownHeapSize), 65536));
        var replacement = growMemory(newSize);
        if (replacement) {
          return true;
        }
      }
      err2(`Failed to grow the heap from ${oldSize} bytes to ${newSize} bytes, not enough memory!`);
      return false;
    };
    var ENV = {};
    var getExecutableName = () => {
      return thisProgram || "./this.program";
    };
    var getEnvStrings = () => {
      if (!getEnvStrings.strings) {
        var lang = (typeof navigator == "object" && navigator.languages && navigator.languages[0] || "C").replace("-", "_") + ".UTF-8";
        var env = {
          "USER": "web_user",
          "LOGNAME": "web_user",
          "PATH": "/",
          "PWD": "/",
          "HOME": "/home/web_user",
          "LANG": lang,
          "_": getExecutableName()
        };
        for (var x2 in ENV) {
          if (ENV[x2] === void 0) delete env[x2];
          else env[x2] = ENV[x2];
        }
        var strings = [];
        for (var x2 in env) {
          strings.push(`${x2}=${env[x2]}`);
        }
        getEnvStrings.strings = strings;
      }
      return getEnvStrings.strings;
    };
    var stringToAscii = (str, buffer) => {
      for (var i2 = 0; i2 < str.length; ++i2) {
        assert(str.charCodeAt(i2) === (str.charCodeAt(i2) & 255));
        HEAP8[buffer++] = str.charCodeAt(i2);
      }
      HEAP8[buffer] = 0;
    };
    var _environ_get = (__environ, environ_buf) => {
      var bufSize = 0;
      getEnvStrings().forEach((string, i2) => {
        var ptr = environ_buf + bufSize;
        HEAPU32[__environ + i2 * 4 >> 2] = ptr;
        stringToAscii(string, ptr);
        bufSize += string.length + 1;
      });
      return 0;
    };
    var _environ_sizes_get = (penviron_count, penviron_buf_size) => {
      var strings = getEnvStrings();
      HEAPU32[penviron_count >> 2] = strings.length;
      var bufSize = 0;
      strings.forEach((string) => bufSize += string.length + 1);
      HEAPU32[penviron_buf_size >> 2] = bufSize;
      return 0;
    };
    function _fd_close(fd2) {
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        FS.close(stream);
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return e.errno;
      }
    }
    var doReadv = (stream, iov, iovcnt, offset) => {
      var ret = 0;
      for (var i2 = 0; i2 < iovcnt; i2++) {
        var ptr = HEAPU32[iov >> 2];
        var len = HEAPU32[iov + 4 >> 2];
        iov += 8;
        var curr = FS.read(stream, HEAP8, ptr, len, offset);
        if (curr < 0) return -1;
        ret += curr;
        if (curr < len) break;
      }
      return ret;
    };
    function _fd_read(fd2, iov, iovcnt, pnum) {
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        var num = doReadv(stream, iov, iovcnt);
        HEAPU32[pnum >> 2] = num;
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return e.errno;
      }
    }
    function _fd_seek(fd2, offset_low, offset_high, whence, newOffset) {
      var offset = convertI32PairToI53Checked(offset_low, offset_high);
      try {
        if (isNaN(offset)) return 61;
        var stream = SYSCALLS.getStreamFromFD(fd2);
        FS.llseek(stream, offset, whence);
        tempI64 = [stream.position >>> 0, (tempDouble = stream.position, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? +Math.floor(tempDouble / 4294967296) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[newOffset >> 2] = tempI64[0], HEAP32[newOffset + 4 >> 2] = tempI64[1];
        if (stream.getdents && offset === 0 && whence === 0) stream.getdents = null;
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return e.errno;
      }
    }
    function _fd_sync(fd2) {
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        if (stream.stream_ops?.fsync) {
          return stream.stream_ops.fsync(stream);
        }
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return e.errno;
      }
    }
    var doWritev = (stream, iov, iovcnt, offset) => {
      var ret = 0;
      for (var i2 = 0; i2 < iovcnt; i2++) {
        var ptr = HEAPU32[iov >> 2];
        var len = HEAPU32[iov + 4 >> 2];
        iov += 8;
        var curr = FS.write(stream, HEAP8, ptr, len, offset);
        if (curr < 0) return -1;
        ret += curr;
        if (curr < len) {
          break;
        }
      }
      return ret;
    };
    function _fd_write(fd2, iov, iovcnt, pnum) {
      try {
        var stream = SYSCALLS.getStreamFromFD(fd2);
        var num = doWritev(stream, iov, iovcnt);
        HEAPU32[pnum >> 2] = num;
        return 0;
      } catch (e) {
        if (typeof FS == "undefined" || !(e.name === "ErrnoError")) throw e;
        return e.errno;
      }
    }
    var wasmTableMirror = [];
    var wasmTable;
    var getWasmTableEntry = (funcPtr) => {
      var func = wasmTableMirror[funcPtr];
      if (!func) {
        if (funcPtr >= wasmTableMirror.length) wasmTableMirror.length = funcPtr + 1;
        wasmTableMirror[funcPtr] = func = wasmTable.get(funcPtr);
      }
      assert(wasmTable.get(funcPtr) == func, "JavaScript-side Wasm function table mirror is out of date!");
      return func;
    };
    var UTF16Decoder = typeof TextDecoder != "undefined" ? new TextDecoder("utf-16le") : void 0;
    var UTF16ToString = (ptr, maxBytesToRead) => {
      assert(ptr % 2 == 0, "Pointer passed to UTF16ToString must be aligned to two bytes!");
      var endPtr = ptr;
      var idx = endPtr >> 1;
      var maxIdx = idx + maxBytesToRead / 2;
      while (!(idx >= maxIdx) && HEAPU16[idx]) ++idx;
      endPtr = idx << 1;
      if (endPtr - ptr > 32 && UTF16Decoder)
        return UTF16Decoder.decode(HEAPU8.subarray(ptr, endPtr));
      var str = "";
      for (var i2 = 0; !(i2 >= maxBytesToRead / 2); ++i2) {
        var codeUnit = HEAP16[ptr + i2 * 2 >> 1];
        if (codeUnit == 0) break;
        str += String.fromCharCode(codeUnit);
      }
      return str;
    };
    var uleb128Encode = (n, target) => {
      assert(n < 16384);
      if (n < 128) {
        target.push(n);
      } else {
        target.push(n % 128 | 128, n >> 7);
      }
    };
    var sigToWasmTypes = (sig) => {
      assert(!sig.includes("j"), "i64 not permitted in function signatures when WASM_BIGINT is disabled");
      var typeNames = {
        "i": "i32",
        "j": "i64",
        "f": "f32",
        "d": "f64",
        "e": "externref",
        "p": "i32"
      };
      var type = {
        parameters: [],
        results: sig[0] == "v" ? [] : [typeNames[sig[0]]]
      };
      for (var i2 = 1; i2 < sig.length; ++i2) {
        assert(sig[i2] in typeNames, "invalid signature char: " + sig[i2]);
        type.parameters.push(typeNames[sig[i2]]);
      }
      return type;
    };
    var generateFuncType = (sig, target) => {
      var sigRet = sig.slice(0, 1);
      var sigParam = sig.slice(1);
      var typeCodes = {
        "i": 127,
        // i32
        "p": 127,
        // i32
        "j": 126,
        // i64
        "f": 125,
        // f32
        "d": 124,
        // f64
        "e": 111
        // externref
      };
      target.push(
        96
        /* form: func */
      );
      uleb128Encode(sigParam.length, target);
      for (var i2 = 0; i2 < sigParam.length; ++i2) {
        assert(sigParam[i2] in typeCodes, "invalid signature char: " + sigParam[i2]);
        target.push(typeCodes[sigParam[i2]]);
      }
      if (sigRet == "v") {
        target.push(0);
      } else {
        target.push(1, typeCodes[sigRet]);
      }
    };
    var convertJsFunctionToWasm = (func, sig) => {
      assert(!sig.includes("j"), "i64 not permitted in function signatures when WASM_BIGINT is disabled");
      if (typeof WebAssembly.Function == "function") {
        return new WebAssembly.Function(sigToWasmTypes(sig), func);
      }
      var typeSectionBody = [
        1
        // count: 1
      ];
      generateFuncType(sig, typeSectionBody);
      var bytes2 = [
        0,
        97,
        115,
        109,
        // magic ("\0asm")
        1,
        0,
        0,
        0,
        // version: 1
        1
        // Type section code
      ];
      uleb128Encode(typeSectionBody.length, bytes2);
      bytes2.push(...typeSectionBody);
      bytes2.push(
        2,
        7,
        // import section
        // (import "e" "f" (func 0 (type 0)))
        1,
        1,
        101,
        1,
        102,
        0,
        0,
        7,
        5,
        // export section
        // (export "f" (func 0 (type 0)))
        1,
        1,
        102,
        0,
        0
      );
      var module = new WebAssembly.Module(new Uint8Array(bytes2));
      var instance = new WebAssembly.Instance(module, { "e": { "f": func } });
      var wrappedFunc = instance.exports["f"];
      return wrappedFunc;
    };
    var updateTableMap = (offset, count) => {
      if (functionsInTableMap) {
        for (var i2 = offset; i2 < offset + count; i2++) {
          var item = getWasmTableEntry(i2);
          if (item) {
            functionsInTableMap.set(item, i2);
          }
        }
      }
    };
    var functionsInTableMap;
    var getFunctionAddress = (func) => {
      if (!functionsInTableMap) {
        functionsInTableMap = /* @__PURE__ */ new WeakMap();
        updateTableMap(0, wasmTable.length);
      }
      return functionsInTableMap.get(func) || 0;
    };
    var freeTableIndexes = [];
    var getEmptyTableSlot = () => {
      if (freeTableIndexes.length) {
        return freeTableIndexes.pop();
      }
      try {
        wasmTable.grow(1);
      } catch (err3) {
        if (!(err3 instanceof RangeError)) {
          throw err3;
        }
        throw "Unable to grow wasm table. Set ALLOW_TABLE_GROWTH.";
      }
      return wasmTable.length - 1;
    };
    var setWasmTableEntry = (idx, func) => {
      wasmTable.set(idx, func);
      wasmTableMirror[idx] = wasmTable.get(idx);
    };
    var addFunction = (func, sig) => {
      assert(typeof func != "undefined");
      var rtn = getFunctionAddress(func);
      if (rtn) {
        return rtn;
      }
      var ret = getEmptyTableSlot();
      try {
        setWasmTableEntry(ret, func);
      } catch (err3) {
        if (!(err3 instanceof TypeError)) {
          throw err3;
        }
        assert(typeof sig != "undefined", "Missing signature argument to addFunction: " + func);
        var wrapped = convertJsFunctionToWasm(func, sig);
        setWasmTableEntry(ret, wrapped);
      }
      functionsInTableMap.set(func, ret);
      return ret;
    };
    var getCFunc = (ident) => {
      var func = Module["_" + ident];
      assert(func, "Cannot call unknown function " + ident + ", make sure it is exported");
      return func;
    };
    var writeArrayToMemory = (array, buffer) => {
      assert(array.length >= 0, "writeArrayToMemory array must have a length (should be an array or typed array)");
      HEAP8.set(array, buffer);
    };
    var stackAlloc = (sz) => __emscripten_stack_alloc(sz);
    var stringToUTF8OnStack = (str) => {
      var size = lengthBytesUTF8(str) + 1;
      var ret = stackAlloc(size);
      stringToUTF8(str, ret, size);
      return ret;
    };
    var ccall = (ident, returnType, argTypes, args, opts) => {
      var toC = {
        "string": (str) => {
          var ret2 = 0;
          if (str !== null && str !== void 0 && str !== 0) {
            ret2 = stringToUTF8OnStack(str);
          }
          return ret2;
        },
        "array": (arr) => {
          var ret2 = stackAlloc(arr.length);
          writeArrayToMemory(arr, ret2);
          return ret2;
        }
      };
      function convertReturnValue(ret2) {
        if (returnType === "string") {
          return UTF8ToString(ret2);
        }
        if (returnType === "boolean") return Boolean(ret2);
        return ret2;
      }
      var func = getCFunc(ident);
      var cArgs = [];
      var stack = 0;
      assert(returnType !== "array", 'Return type should not be "array".');
      if (args) {
        for (var i2 = 0; i2 < args.length; i2++) {
          var converter = toC[argTypes[i2]];
          if (converter) {
            if (stack === 0) stack = stackSave();
            cArgs[i2] = converter(args[i2]);
          } else {
            cArgs[i2] = args[i2];
          }
        }
      }
      var ret = func(...cArgs);
      function onDone(ret2) {
        if (stack !== 0) stackRestore(stack);
        return convertReturnValue(ret2);
      }
      ret = onDone(ret);
      return ret;
    };
    var cwrap = (ident, returnType, argTypes, opts) => {
      return (...args) => ccall(ident, returnType, argTypes, args);
    };
    var removeFunction = (index) => {
      functionsInTableMap.delete(getWasmTableEntry(index));
      setWasmTableEntry(index, null);
      freeTableIndexes.push(index);
    };
    var stringToUTF16 = (str, outPtr, maxBytesToWrite) => {
      assert(outPtr % 2 == 0, "Pointer passed to stringToUTF16 must be aligned to two bytes!");
      assert(typeof maxBytesToWrite == "number", "stringToUTF16(str, outPtr, maxBytesToWrite) is missing the third parameter that specifies the length of the output buffer!");
      maxBytesToWrite ??= 2147483647;
      if (maxBytesToWrite < 2) return 0;
      maxBytesToWrite -= 2;
      var startPtr = outPtr;
      var numCharsToWrite = maxBytesToWrite < str.length * 2 ? maxBytesToWrite / 2 : str.length;
      for (var i2 = 0; i2 < numCharsToWrite; ++i2) {
        var codeUnit = str.charCodeAt(i2);
        HEAP16[outPtr >> 1] = codeUnit;
        outPtr += 2;
      }
      HEAP16[outPtr >> 1] = 0;
      return outPtr - startPtr;
    };
    FS.createPreloadedFile = FS_createPreloadedFile;
    FS.staticInit();
    function checkIncomingModuleAPI() {
      ignoredModuleProp("fetchSettings");
    }
    var wasmImports = {
      /** @export */
      __assert_fail: ___assert_fail,
      /** @export */
      __syscall_fcntl64: ___syscall_fcntl64,
      /** @export */
      __syscall_fstat64: ___syscall_fstat64,
      /** @export */
      __syscall_ftruncate64: ___syscall_ftruncate64,
      /** @export */
      __syscall_getdents64: ___syscall_getdents64,
      /** @export */
      __syscall_ioctl: ___syscall_ioctl,
      /** @export */
      __syscall_lstat64: ___syscall_lstat64,
      /** @export */
      __syscall_newfstatat: ___syscall_newfstatat,
      /** @export */
      __syscall_openat: ___syscall_openat,
      /** @export */
      __syscall_rmdir: ___syscall_rmdir,
      /** @export */
      __syscall_stat64: ___syscall_stat64,
      /** @export */
      __syscall_unlinkat: ___syscall_unlinkat,
      /** @export */
      _abort_js: __abort_js,
      /** @export */
      _emscripten_memcpy_js: __emscripten_memcpy_js,
      /** @export */
      _emscripten_throw_longjmp: __emscripten_throw_longjmp,
      /** @export */
      _gmtime_js: __gmtime_js,
      /** @export */
      _localtime_js: __localtime_js,
      /** @export */
      _tzset_js: __tzset_js,
      /** @export */
      emscripten_date_now: _emscripten_date_now,
      /** @export */
      emscripten_resize_heap: _emscripten_resize_heap,
      /** @export */
      environ_get: _environ_get,
      /** @export */
      environ_sizes_get: _environ_sizes_get,
      /** @export */
      fd_close: _fd_close,
      /** @export */
      fd_read: _fd_read,
      /** @export */
      fd_seek: _fd_seek,
      /** @export */
      fd_sync: _fd_sync,
      /** @export */
      fd_write: _fd_write,
      /** @export */
      invoke_ii,
      /** @export */
      invoke_iii,
      /** @export */
      invoke_iiii,
      /** @export */
      invoke_iiiii,
      /** @export */
      invoke_v,
      /** @export */
      invoke_vi,
      /** @export */
      invoke_vii,
      /** @export */
      invoke_viii,
      /** @export */
      invoke_viiii,
      /** @export */
      invoke_viiiiiiiii
    };
    var wasmExports = createWasm();
    Module["_PDFiumExt_Init"] = createExportWrapper("PDFiumExt_Init", 0);
    Module["_FPDF_InitLibraryWithConfig"] = createExportWrapper("FPDF_InitLibraryWithConfig", 1);
    Module["_PDFiumExt_OpenFileWriter"] = createExportWrapper("PDFiumExt_OpenFileWriter", 0);
    Module["_PDFiumExt_GetFileWriterSize"] = createExportWrapper("PDFiumExt_GetFileWriterSize", 1);
    Module["_PDFiumExt_GetFileWriterData"] = createExportWrapper("PDFiumExt_GetFileWriterData", 3);
    Module["_PDFiumExt_CloseFileWriter"] = createExportWrapper("PDFiumExt_CloseFileWriter", 1);
    Module["_PDFiumExt_SaveAsCopy"] = createExportWrapper("PDFiumExt_SaveAsCopy", 2);
    Module["_FPDF_SaveAsCopy"] = createExportWrapper("FPDF_SaveAsCopy", 3);
    Module["_PDFiumExt_OpenFormFillInfo"] = createExportWrapper("PDFiumExt_OpenFormFillInfo", 0);
    Module["_PDFiumExt_CloseFormFillInfo"] = createExportWrapper("PDFiumExt_CloseFormFillInfo", 1);
    Module["_PDFiumExt_InitFormFillEnvironment"] = createExportWrapper("PDFiumExt_InitFormFillEnvironment", 2);
    Module["_FPDFDOC_InitFormFillEnvironment"] = createExportWrapper("FPDFDOC_InitFormFillEnvironment", 2);
    Module["_PDFiumExt_ExitFormFillEnvironment"] = createExportWrapper("PDFiumExt_ExitFormFillEnvironment", 1);
    Module["_FPDFDOC_ExitFormFillEnvironment"] = createExportWrapper("FPDFDOC_ExitFormFillEnvironment", 1);
    Module["_EPDFNamedDest_SetDest"] = createExportWrapper("EPDFNamedDest_SetDest", 3);
    Module["_EPDFNamedDest_Remove"] = createExportWrapper("EPDFNamedDest_Remove", 2);
    Module["_EPDFDest_CreateView"] = createExportWrapper("EPDFDest_CreateView", 4);
    Module["_EPDFDest_CreateXYZ"] = createExportWrapper("EPDFDest_CreateXYZ", 7);
    Module["_EPDFDest_CreateRemoteView"] = createExportWrapper("EPDFDest_CreateRemoteView", 5);
    Module["_EPDFDest_CreateRemoteXYZ"] = createExportWrapper("EPDFDest_CreateRemoteXYZ", 8);
    Module["_EPDFAction_CreateGoTo"] = createExportWrapper("EPDFAction_CreateGoTo", 2);
    Module["_EPDFAction_CreateGoToNamed"] = createExportWrapper("EPDFAction_CreateGoToNamed", 2);
    Module["_EPDFAction_CreateLaunch"] = createExportWrapper("EPDFAction_CreateLaunch", 2);
    Module["_EPDFAction_CreateRemoteGoToByName"] = createExportWrapper("EPDFAction_CreateRemoteGoToByName", 3);
    Module["_EPDFAction_CreateRemoteGoToDest"] = createExportWrapper("EPDFAction_CreateRemoteGoToDest", 3);
    Module["_EPDFAction_CreateURI"] = createExportWrapper("EPDFAction_CreateURI", 2);
    Module["_EPDFBookmark_Create"] = createExportWrapper("EPDFBookmark_Create", 2);
    Module["_EPDFBookmark_Delete"] = createExportWrapper("EPDFBookmark_Delete", 2);
    Module["_EPDFBookmark_AppendChild"] = createExportWrapper("EPDFBookmark_AppendChild", 3);
    Module["_EPDFBookmark_InsertAfter"] = createExportWrapper("EPDFBookmark_InsertAfter", 4);
    Module["_EPDFBookmark_Clear"] = createExportWrapper("EPDFBookmark_Clear", 1);
    Module["_EPDFBookmark_SetTitle"] = createExportWrapper("EPDFBookmark_SetTitle", 2);
    Module["_EPDFBookmark_SetDest"] = createExportWrapper("EPDFBookmark_SetDest", 3);
    Module["_EPDFBookmark_SetAction"] = createExportWrapper("EPDFBookmark_SetAction", 3);
    Module["_EPDFBookmark_ClearTarget"] = createExportWrapper("EPDFBookmark_ClearTarget", 1);
    Module["_EPDF_PNG_EncodeRGBA"] = createExportWrapper("EPDF_PNG_EncodeRGBA", 6);
    Module["_FPDFAnnot_IsSupportedSubtype"] = createExportWrapper("FPDFAnnot_IsSupportedSubtype", 1);
    Module["_FPDFPage_CreateAnnot"] = createExportWrapper("FPDFPage_CreateAnnot", 2);
    Module["_FPDFPage_GetAnnotCount"] = createExportWrapper("FPDFPage_GetAnnotCount", 1);
    Module["_FPDFPage_GetAnnot"] = createExportWrapper("FPDFPage_GetAnnot", 2);
    Module["_FPDFPage_GetAnnotIndex"] = createExportWrapper("FPDFPage_GetAnnotIndex", 2);
    Module["_FPDFPage_CloseAnnot"] = createExportWrapper("FPDFPage_CloseAnnot", 1);
    Module["_FPDFPage_RemoveAnnot"] = createExportWrapper("FPDFPage_RemoveAnnot", 2);
    Module["_FPDFAnnot_GetSubtype"] = createExportWrapper("FPDFAnnot_GetSubtype", 1);
    Module["_FPDFAnnot_IsObjectSupportedSubtype"] = createExportWrapper("FPDFAnnot_IsObjectSupportedSubtype", 1);
    Module["_FPDFAnnot_UpdateObject"] = createExportWrapper("FPDFAnnot_UpdateObject", 2);
    Module["_FPDFAnnot_AddInkStroke"] = createExportWrapper("FPDFAnnot_AddInkStroke", 3);
    Module["_FPDFAnnot_RemoveInkList"] = createExportWrapper("FPDFAnnot_RemoveInkList", 1);
    Module["_FPDFAnnot_AppendObject"] = createExportWrapper("FPDFAnnot_AppendObject", 2);
    Module["_FPDFAnnot_GetObjectCount"] = createExportWrapper("FPDFAnnot_GetObjectCount", 1);
    Module["_FPDFAnnot_GetObject"] = createExportWrapper("FPDFAnnot_GetObject", 2);
    Module["_FPDFAnnot_RemoveObject"] = createExportWrapper("FPDFAnnot_RemoveObject", 2);
    Module["_FPDFAnnot_SetColor"] = createExportWrapper("FPDFAnnot_SetColor", 6);
    Module["_FPDFAnnot_GetColor"] = createExportWrapper("FPDFAnnot_GetColor", 6);
    Module["_FPDFAnnot_HasAttachmentPoints"] = createExportWrapper("FPDFAnnot_HasAttachmentPoints", 1);
    Module["_FPDFAnnot_SetAttachmentPoints"] = createExportWrapper("FPDFAnnot_SetAttachmentPoints", 3);
    Module["_FPDFAnnot_AppendAttachmentPoints"] = createExportWrapper("FPDFAnnot_AppendAttachmentPoints", 2);
    Module["_FPDFAnnot_CountAttachmentPoints"] = createExportWrapper("FPDFAnnot_CountAttachmentPoints", 1);
    Module["_FPDFAnnot_GetAttachmentPoints"] = createExportWrapper("FPDFAnnot_GetAttachmentPoints", 3);
    Module["_FPDFAnnot_SetRect"] = createExportWrapper("FPDFAnnot_SetRect", 2);
    Module["_FPDFAnnot_GetRect"] = createExportWrapper("FPDFAnnot_GetRect", 2);
    Module["_FPDFAnnot_GetVertices"] = createExportWrapper("FPDFAnnot_GetVertices", 3);
    Module["_FPDFAnnot_GetInkListCount"] = createExportWrapper("FPDFAnnot_GetInkListCount", 1);
    Module["_FPDFAnnot_GetInkListPath"] = createExportWrapper("FPDFAnnot_GetInkListPath", 4);
    Module["_FPDFAnnot_GetLine"] = createExportWrapper("FPDFAnnot_GetLine", 3);
    Module["_FPDFAnnot_SetBorder"] = createExportWrapper("FPDFAnnot_SetBorder", 4);
    Module["_FPDFAnnot_GetBorder"] = createExportWrapper("FPDFAnnot_GetBorder", 4);
    Module["_FPDFAnnot_HasKey"] = createExportWrapper("FPDFAnnot_HasKey", 2);
    Module["_FPDFAnnot_GetValueType"] = createExportWrapper("FPDFAnnot_GetValueType", 2);
    Module["_FPDFAnnot_SetStringValue"] = createExportWrapper("FPDFAnnot_SetStringValue", 3);
    Module["_FPDFAnnot_GetStringValue"] = createExportWrapper("FPDFAnnot_GetStringValue", 4);
    Module["_FPDFAnnot_GetNumberValue"] = createExportWrapper("FPDFAnnot_GetNumberValue", 3);
    Module["_EPDFAnnot_SetNumberValue"] = createExportWrapper("EPDFAnnot_SetNumberValue", 3);
    Module["_FPDFAnnot_SetAP"] = createExportWrapper("FPDFAnnot_SetAP", 3);
    Module["_FPDFAnnot_GetAP"] = createExportWrapper("FPDFAnnot_GetAP", 4);
    Module["_FPDFAnnot_GetLinkedAnnot"] = createExportWrapper("FPDFAnnot_GetLinkedAnnot", 2);
    Module["_FPDFAnnot_GetFlags"] = createExportWrapper("FPDFAnnot_GetFlags", 1);
    Module["_FPDFAnnot_SetFlags"] = createExportWrapper("FPDFAnnot_SetFlags", 2);
    Module["_FPDFAnnot_GetFormFieldFlags"] = createExportWrapper("FPDFAnnot_GetFormFieldFlags", 2);
    Module["_FPDFAnnot_SetFormFieldFlags"] = createExportWrapper("FPDFAnnot_SetFormFieldFlags", 3);
    Module["_FPDFAnnot_GetFormFieldAtPoint"] = createExportWrapper("FPDFAnnot_GetFormFieldAtPoint", 3);
    Module["_FPDFAnnot_GetFormFieldName"] = createExportWrapper("FPDFAnnot_GetFormFieldName", 4);
    Module["_FPDFAnnot_GetFormFieldType"] = createExportWrapper("FPDFAnnot_GetFormFieldType", 2);
    Module["_FPDFAnnot_GetFormAdditionalActionJavaScript"] = createExportWrapper("FPDFAnnot_GetFormAdditionalActionJavaScript", 5);
    Module["_FPDFAnnot_GetFormFieldAlternateName"] = createExportWrapper("FPDFAnnot_GetFormFieldAlternateName", 4);
    Module["_FPDFAnnot_GetFormFieldValue"] = createExportWrapper("FPDFAnnot_GetFormFieldValue", 4);
    Module["_FPDFAnnot_GetOptionCount"] = createExportWrapper("FPDFAnnot_GetOptionCount", 2);
    Module["_FPDFAnnot_GetOptionLabel"] = createExportWrapper("FPDFAnnot_GetOptionLabel", 5);
    Module["_FPDFAnnot_IsOptionSelected"] = createExportWrapper("FPDFAnnot_IsOptionSelected", 3);
    Module["_FPDFAnnot_GetFontSize"] = createExportWrapper("FPDFAnnot_GetFontSize", 3);
    Module["_FPDFAnnot_SetFontColor"] = createExportWrapper("FPDFAnnot_SetFontColor", 5);
    Module["_FPDFAnnot_GetFontColor"] = createExportWrapper("FPDFAnnot_GetFontColor", 5);
    Module["_FPDFAnnot_IsChecked"] = createExportWrapper("FPDFAnnot_IsChecked", 2);
    Module["_FPDFAnnot_SetFocusableSubtypes"] = createExportWrapper("FPDFAnnot_SetFocusableSubtypes", 3);
    Module["_FPDFAnnot_GetFocusableSubtypesCount"] = createExportWrapper("FPDFAnnot_GetFocusableSubtypesCount", 1);
    Module["_FPDFAnnot_GetFocusableSubtypes"] = createExportWrapper("FPDFAnnot_GetFocusableSubtypes", 3);
    Module["_FPDFAnnot_GetLink"] = createExportWrapper("FPDFAnnot_GetLink", 1);
    Module["_FPDFAnnot_GetFormControlCount"] = createExportWrapper("FPDFAnnot_GetFormControlCount", 2);
    Module["_FPDFAnnot_GetFormControlIndex"] = createExportWrapper("FPDFAnnot_GetFormControlIndex", 2);
    Module["_FPDFAnnot_GetFormFieldExportValue"] = createExportWrapper("FPDFAnnot_GetFormFieldExportValue", 4);
    Module["_FPDFAnnot_SetURI"] = createExportWrapper("FPDFAnnot_SetURI", 2);
    Module["_EPDFAnnot_SetAction"] = createExportWrapper("EPDFAnnot_SetAction", 2);
    Module["_FPDFAnnot_GetFileAttachment"] = createExportWrapper("FPDFAnnot_GetFileAttachment", 1);
    Module["_FPDFAnnot_AddFileAttachment"] = createExportWrapper("FPDFAnnot_AddFileAttachment", 2);
    Module["_EPDFAnnot_SetColor"] = createExportWrapper("EPDFAnnot_SetColor", 5);
    Module["_EPDFAnnot_GetColor"] = createExportWrapper("EPDFAnnot_GetColor", 5);
    Module["_EPDFAnnot_ClearColor"] = createExportWrapper("EPDFAnnot_ClearColor", 2);
    Module["_EPDFAnnot_SetOpacity"] = createExportWrapper("EPDFAnnot_SetOpacity", 2);
    Module["_EPDFAnnot_GetOpacity"] = createExportWrapper("EPDFAnnot_GetOpacity", 2);
    Module["_EPDFAnnot_GetBorderEffect"] = createExportWrapper("EPDFAnnot_GetBorderEffect", 2);
    Module["_EPDFAnnot_SetBorderEffect"] = createExportWrapper("EPDFAnnot_SetBorderEffect", 2);
    Module["_EPDFAnnot_ClearBorderEffect"] = createExportWrapper("EPDFAnnot_ClearBorderEffect", 1);
    Module["_EPDFAnnot_GetRectangleDifferences"] = createExportWrapper("EPDFAnnot_GetRectangleDifferences", 5);
    Module["_EPDFAnnot_SetRectangleDifferences"] = createExportWrapper("EPDFAnnot_SetRectangleDifferences", 5);
    Module["_EPDFAnnot_ClearRectangleDifferences"] = createExportWrapper("EPDFAnnot_ClearRectangleDifferences", 1);
    Module["_EPDFAnnot_GetBorderDashPatternCount"] = createExportWrapper("EPDFAnnot_GetBorderDashPatternCount", 1);
    Module["_EPDFAnnot_GetBorderDashPattern"] = createExportWrapper("EPDFAnnot_GetBorderDashPattern", 3);
    Module["_EPDFAnnot_SetBorderDashPattern"] = createExportWrapper("EPDFAnnot_SetBorderDashPattern", 3);
    Module["_EPDFAnnot_GetBorderStyle"] = createExportWrapper("EPDFAnnot_GetBorderStyle", 2);
    Module["_EPDFAnnot_SetBorderStyle"] = createExportWrapper("EPDFAnnot_SetBorderStyle", 3);
    Module["_EPDFAnnot_GenerateAppearance"] = createExportWrapper("EPDFAnnot_GenerateAppearance", 1);
    Module["_EPDFAnnot_GenerateAppearanceWithBlend"] = createExportWrapper("EPDFAnnot_GenerateAppearanceWithBlend", 2);
    Module["_EPDFAnnot_GetBlendMode"] = createExportWrapper("EPDFAnnot_GetBlendMode", 1);
    Module["_EPDFAnnot_SetIntent"] = createExportWrapper("EPDFAnnot_SetIntent", 2);
    Module["_EPDFAnnot_GetIntent"] = createExportWrapper("EPDFAnnot_GetIntent", 3);
    Module["_EPDFAnnot_GetRichContent"] = createExportWrapper("EPDFAnnot_GetRichContent", 3);
    Module["_EPDFAnnot_SetLineEndings"] = createExportWrapper("EPDFAnnot_SetLineEndings", 3);
    Module["_EPDFAnnot_GetLineEndings"] = createExportWrapper("EPDFAnnot_GetLineEndings", 3);
    Module["_EPDFAnnot_SetVertices"] = createExportWrapper("EPDFAnnot_SetVertices", 3);
    Module["_EPDFAnnot_SetLine"] = createExportWrapper("EPDFAnnot_SetLine", 3);
    Module["_EPDFAnnot_SetDefaultAppearance"] = createExportWrapper("EPDFAnnot_SetDefaultAppearance", 6);
    Module["_EPDFAnnot_GetDefaultAppearance"] = createExportWrapper("EPDFAnnot_GetDefaultAppearance", 6);
    Module["_EPDFAnnot_SetTextAlignment"] = createExportWrapper("EPDFAnnot_SetTextAlignment", 2);
    Module["_EPDFAnnot_GetTextAlignment"] = createExportWrapper("EPDFAnnot_GetTextAlignment", 1);
    Module["_EPDFAnnot_SetVerticalAlignment"] = createExportWrapper("EPDFAnnot_SetVerticalAlignment", 2);
    Module["_EPDFAnnot_GetVerticalAlignment"] = createExportWrapper("EPDFAnnot_GetVerticalAlignment", 1);
    Module["_EPDFPage_GetAnnotByName"] = createExportWrapper("EPDFPage_GetAnnotByName", 2);
    Module["_EPDFPage_RemoveAnnotByName"] = createExportWrapper("EPDFPage_RemoveAnnotByName", 2);
    Module["_EPDFAnnot_SetLinkedAnnot"] = createExportWrapper("EPDFAnnot_SetLinkedAnnot", 3);
    Module["_EPDFPage_GetAnnotCountRaw"] = createExportWrapper("EPDFPage_GetAnnotCountRaw", 2);
    Module["_EPDFPage_GetAnnotRaw"] = createExportWrapper("EPDFPage_GetAnnotRaw", 3);
    Module["_EPDFPage_RemoveAnnotRaw"] = createExportWrapper("EPDFPage_RemoveAnnotRaw", 3);
    Module["_EPDFAnnot_SetName"] = createExportWrapper("EPDFAnnot_SetName", 2);
    Module["_EPDFAnnot_GetName"] = createExportWrapper("EPDFAnnot_GetName", 1);
    Module["_EPDFAnnot_UpdateAppearanceToRect"] = createExportWrapper("EPDFAnnot_UpdateAppearanceToRect", 2);
    Module["_EPDFPage_CreateAnnot"] = createExportWrapper("EPDFPage_CreateAnnot", 2);
    Module["_EPDFAnnot_SetRotate"] = createExportWrapper("EPDFAnnot_SetRotate", 2);
    Module["_EPDFAnnot_GetRotate"] = createExportWrapper("EPDFAnnot_GetRotate", 2);
    Module["_EPDFAnnot_GetReplyType"] = createExportWrapper("EPDFAnnot_GetReplyType", 1);
    Module["_EPDFAnnot_SetReplyType"] = createExportWrapper("EPDFAnnot_SetReplyType", 2);
    Module["_EPDFAnnot_SetOverlayText"] = createExportWrapper("EPDFAnnot_SetOverlayText", 2);
    Module["_EPDFAnnot_GetOverlayText"] = createExportWrapper("EPDFAnnot_GetOverlayText", 3);
    Module["_EPDFAnnot_SetOverlayTextRepeat"] = createExportWrapper("EPDFAnnot_SetOverlayTextRepeat", 2);
    Module["_EPDFAnnot_GetOverlayTextRepeat"] = createExportWrapper("EPDFAnnot_GetOverlayTextRepeat", 1);
    Module["_EPDFAnnot_ApplyRedaction"] = createExportWrapper("EPDFAnnot_ApplyRedaction", 2);
    Module["_EPDFPage_ApplyRedactions"] = createExportWrapper("EPDFPage_ApplyRedactions", 1);
    Module["_EPDFAnnot_Flatten"] = createExportWrapper("EPDFAnnot_Flatten", 2);
    Module["_EPDFAnnot_SetAppearanceFromPage"] = createExportWrapper("EPDFAnnot_SetAppearanceFromPage", 3);
    Module["_EPDFAnnot_ExportAppearanceAsDocument"] = createExportWrapper("EPDFAnnot_ExportAppearanceAsDocument", 1);
    Module["_EPDFAnnot_ExportMultipleAppearancesAsDocument"] = createExportWrapper("EPDFAnnot_ExportMultipleAppearancesAsDocument", 2);
    Module["_EPDFAnnot_SetExtendedRotation"] = createExportWrapper("EPDFAnnot_SetExtendedRotation", 2);
    Module["_EPDFAnnot_GetExtendedRotation"] = createExportWrapper("EPDFAnnot_GetExtendedRotation", 2);
    Module["_EPDFAnnot_SetUnrotatedRect"] = createExportWrapper("EPDFAnnot_SetUnrotatedRect", 2);
    Module["_EPDFAnnot_GetUnrotatedRect"] = createExportWrapper("EPDFAnnot_GetUnrotatedRect", 2);
    Module["_EPDFAnnot_GetRect"] = createExportWrapper("EPDFAnnot_GetRect", 2);
    Module["_EPDFAnnot_SetAPMatrix"] = createExportWrapper("EPDFAnnot_SetAPMatrix", 3);
    Module["_EPDFAnnot_GetAPMatrix"] = createExportWrapper("EPDFAnnot_GetAPMatrix", 3);
    Module["_EPDFAnnot_GetAvailableAppearanceModes"] = createExportWrapper("EPDFAnnot_GetAvailableAppearanceModes", 1);
    Module["_EPDFAnnot_HasAppearanceStream"] = createExportWrapper("EPDFAnnot_HasAppearanceStream", 2);
    Module["_EPDFAnnot_SetMKColor"] = createExportWrapper("EPDFAnnot_SetMKColor", 5);
    Module["_EPDFAnnot_GetMKColor"] = createExportWrapper("EPDFAnnot_GetMKColor", 5);
    Module["_EPDFAnnot_ClearMKColor"] = createExportWrapper("EPDFAnnot_ClearMKColor", 2);
    Module["_EPDFPage_CreateFormField"] = createExportWrapper("EPDFPage_CreateFormField", 4);
    Module["_EPDFAnnot_GenerateFormFieldAP"] = createExportWrapper("EPDFAnnot_GenerateFormFieldAP", 1);
    Module["_EPDFAnnot_GetButtonExportValue"] = createExportWrapper("EPDFAnnot_GetButtonExportValue", 3);
    Module["_EPDFAnnot_GetFormFieldRawValue"] = createExportWrapper("EPDFAnnot_GetFormFieldRawValue", 4);
    Module["_EPDFAnnot_SetFormFieldValue"] = createExportWrapper("EPDFAnnot_SetFormFieldValue", 3);
    Module["_EPDFAnnot_SetFormFieldName"] = createExportWrapper("EPDFAnnot_SetFormFieldName", 3);
    Module["_EPDFAnnot_GetFormFieldObjectNumber"] = createExportWrapper("EPDFAnnot_GetFormFieldObjectNumber", 2);
    Module["_EPDFAnnot_ShareFormField"] = createExportWrapper("EPDFAnnot_ShareFormField", 3);
    Module["_EPDFAnnot_GetCalloutLineCount"] = createExportWrapper("EPDFAnnot_GetCalloutLineCount", 1);
    Module["_EPDFAnnot_GetCalloutLine"] = createExportWrapper("EPDFAnnot_GetCalloutLine", 3);
    Module["_EPDFAnnot_SetCalloutLine"] = createExportWrapper("EPDFAnnot_SetCalloutLine", 3);
    Module["_EPDFAnnot_SetFormFieldOptions"] = createExportWrapper("EPDFAnnot_SetFormFieldOptions", 4);
    Module["_EPDFAnnot_GetObjectNumber"] = createExportWrapper("EPDFAnnot_GetObjectNumber", 1);
    Module["_EPDFPage_GetAnnotByObjectNumber"] = createExportWrapper("EPDFPage_GetAnnotByObjectNumber", 2);
    Module["_EPDFPage_RemoveAnnot"] = createExportWrapper("EPDFPage_RemoveAnnot", 2);
    Module["_EPDFPage_RemoveAnnotByObjectNumber"] = createExportWrapper("EPDFPage_RemoveAnnotByObjectNumber", 2);
    Module["_EPDFPage_MoveAnnots"] = createExportWrapper("EPDFPage_MoveAnnots", 4);
    Module["_FPDFDoc_GetAttachmentCount"] = createExportWrapper("FPDFDoc_GetAttachmentCount", 1);
    Module["_FPDFDoc_AddAttachment"] = createExportWrapper("FPDFDoc_AddAttachment", 2);
    Module["_FPDFDoc_GetAttachment"] = createExportWrapper("FPDFDoc_GetAttachment", 2);
    Module["_FPDFDoc_DeleteAttachment"] = createExportWrapper("FPDFDoc_DeleteAttachment", 2);
    Module["_FPDFAttachment_GetName"] = createExportWrapper("FPDFAttachment_GetName", 3);
    Module["_FPDFAttachment_HasKey"] = createExportWrapper("FPDFAttachment_HasKey", 2);
    Module["_FPDFAttachment_GetValueType"] = createExportWrapper("FPDFAttachment_GetValueType", 2);
    Module["_FPDFAttachment_SetStringValue"] = createExportWrapper("FPDFAttachment_SetStringValue", 3);
    Module["_FPDFAttachment_GetStringValue"] = createExportWrapper("FPDFAttachment_GetStringValue", 4);
    Module["_FPDFAttachment_SetFile"] = createExportWrapper("FPDFAttachment_SetFile", 4);
    Module["_FPDFAttachment_GetFile"] = createExportWrapper("FPDFAttachment_GetFile", 4);
    Module["_FPDFAttachment_GetSubtype"] = createExportWrapper("FPDFAttachment_GetSubtype", 3);
    Module["_EPDFAttachment_SetSubtype"] = createExportWrapper("EPDFAttachment_SetSubtype", 2);
    Module["_EPDFAttachment_SetDescription"] = createExportWrapper("EPDFAttachment_SetDescription", 2);
    Module["_EPDFAttachment_GetDescription"] = createExportWrapper("EPDFAttachment_GetDescription", 3);
    Module["_EPDFAttachment_GetIntegerValue"] = createExportWrapper("EPDFAttachment_GetIntegerValue", 3);
    Module["_FPDFCatalog_IsTagged"] = createExportWrapper("FPDFCatalog_IsTagged", 1);
    Module["_FPDFCatalog_GetLanguage"] = createExportWrapper("FPDFCatalog_GetLanguage", 3);
    Module["_FPDFCatalog_SetLanguage"] = createExportWrapper("FPDFCatalog_SetLanguage", 2);
    Module["_EPDFCatalog_GetLanguage"] = createExportWrapper("EPDFCatalog_GetLanguage", 3);
    Module["_FPDFAvail_Create"] = createExportWrapper("FPDFAvail_Create", 2);
    Module["_FPDFAvail_Destroy"] = createExportWrapper("FPDFAvail_Destroy", 1);
    Module["_FPDFAvail_IsDocAvail"] = createExportWrapper("FPDFAvail_IsDocAvail", 2);
    Module["_FPDFAvail_GetDocument"] = createExportWrapper("FPDFAvail_GetDocument", 2);
    Module["_FPDFAvail_GetFirstPageNum"] = createExportWrapper("FPDFAvail_GetFirstPageNum", 1);
    Module["_FPDFAvail_IsPageAvail"] = createExportWrapper("FPDFAvail_IsPageAvail", 3);
    Module["_FPDFAvail_IsFormAvail"] = createExportWrapper("FPDFAvail_IsFormAvail", 2);
    Module["_FPDFAvail_IsLinearized"] = createExportWrapper("FPDFAvail_IsLinearized", 1);
    Module["_FPDFBookmark_GetFirstChild"] = createExportWrapper("FPDFBookmark_GetFirstChild", 2);
    Module["_FPDFBookmark_GetNextSibling"] = createExportWrapper("FPDFBookmark_GetNextSibling", 2);
    Module["_FPDFBookmark_GetTitle"] = createExportWrapper("FPDFBookmark_GetTitle", 3);
    Module["_FPDFBookmark_GetCount"] = createExportWrapper("FPDFBookmark_GetCount", 1);
    Module["_FPDFBookmark_Find"] = createExportWrapper("FPDFBookmark_Find", 2);
    Module["_FPDFBookmark_GetDest"] = createExportWrapper("FPDFBookmark_GetDest", 2);
    Module["_FPDFBookmark_GetAction"] = createExportWrapper("FPDFBookmark_GetAction", 1);
    Module["_FPDFAction_GetType"] = createExportWrapper("FPDFAction_GetType", 1);
    Module["_FPDFAction_GetDest"] = createExportWrapper("FPDFAction_GetDest", 2);
    Module["_FPDFAction_GetFilePath"] = createExportWrapper("FPDFAction_GetFilePath", 3);
    Module["_FPDFAction_GetURIPath"] = createExportWrapper("FPDFAction_GetURIPath", 4);
    Module["_FPDFDest_GetDestPageIndex"] = createExportWrapper("FPDFDest_GetDestPageIndex", 2);
    Module["_FPDFDest_GetView"] = createExportWrapper("FPDFDest_GetView", 3);
    Module["_FPDFDest_GetLocationInPage"] = createExportWrapper("FPDFDest_GetLocationInPage", 7);
    Module["_FPDFLink_GetLinkAtPoint"] = createExportWrapper("FPDFLink_GetLinkAtPoint", 3);
    Module["_FPDFLink_GetLinkZOrderAtPoint"] = createExportWrapper("FPDFLink_GetLinkZOrderAtPoint", 3);
    Module["_FPDFLink_GetDest"] = createExportWrapper("FPDFLink_GetDest", 2);
    Module["_FPDFLink_GetAction"] = createExportWrapper("FPDFLink_GetAction", 1);
    Module["_FPDFLink_Enumerate"] = createExportWrapper("FPDFLink_Enumerate", 3);
    Module["_FPDFLink_GetAnnot"] = createExportWrapper("FPDFLink_GetAnnot", 2);
    Module["_FPDFLink_GetAnnotRect"] = createExportWrapper("FPDFLink_GetAnnotRect", 2);
    Module["_FPDFLink_CountQuadPoints"] = createExportWrapper("FPDFLink_CountQuadPoints", 1);
    Module["_FPDFLink_GetQuadPoints"] = createExportWrapper("FPDFLink_GetQuadPoints", 3);
    Module["_FPDF_GetPageAAction"] = createExportWrapper("FPDF_GetPageAAction", 2);
    Module["_FPDF_GetFileIdentifier"] = createExportWrapper("FPDF_GetFileIdentifier", 4);
    Module["_FPDF_GetMetaText"] = createExportWrapper("FPDF_GetMetaText", 4);
    Module["_FPDF_GetPageLabel"] = createExportWrapper("FPDF_GetPageLabel", 4);
    Module["_EPDF_SetMetaText"] = createExportWrapper("EPDF_SetMetaText", 3);
    Module["_EPDF_HasMetaText"] = createExportWrapper("EPDF_HasMetaText", 2);
    Module["_EPDF_GetMetaTrapped"] = createExportWrapper("EPDF_GetMetaTrapped", 1);
    Module["_EPDF_SetMetaTrapped"] = createExportWrapper("EPDF_SetMetaTrapped", 2);
    Module["_EPDF_GetMetaKeyCount"] = createExportWrapper("EPDF_GetMetaKeyCount", 2);
    Module["_EPDF_GetMetaKeyName"] = createExportWrapper("EPDF_GetMetaKeyName", 5);
    Module["_FPDFPageObj_NewImageObj"] = createExportWrapper("FPDFPageObj_NewImageObj", 1);
    Module["_FPDFImageObj_LoadJpegFile"] = createExportWrapper("FPDFImageObj_LoadJpegFile", 4);
    Module["_FPDFImageObj_LoadJpegFileInline"] = createExportWrapper("FPDFImageObj_LoadJpegFileInline", 4);
    Module["_FPDFImageObj_SetMatrix"] = createExportWrapper("FPDFImageObj_SetMatrix", 7);
    Module["_FPDFImageObj_SetBitmap"] = createExportWrapper("FPDFImageObj_SetBitmap", 4);
    Module["_FPDFImageObj_GetBitmap"] = createExportWrapper("FPDFImageObj_GetBitmap", 1);
    Module["_FPDFImageObj_GetRenderedBitmap"] = createExportWrapper("FPDFImageObj_GetRenderedBitmap", 3);
    Module["_FPDFImageObj_GetImageDataDecoded"] = createExportWrapper("FPDFImageObj_GetImageDataDecoded", 3);
    Module["_FPDFImageObj_GetImageDataRaw"] = createExportWrapper("FPDFImageObj_GetImageDataRaw", 3);
    Module["_FPDFImageObj_GetImageFilterCount"] = createExportWrapper("FPDFImageObj_GetImageFilterCount", 1);
    Module["_FPDFImageObj_GetImageFilter"] = createExportWrapper("FPDFImageObj_GetImageFilter", 4);
    Module["_FPDFImageObj_GetImageMetadata"] = createExportWrapper("FPDFImageObj_GetImageMetadata", 3);
    Module["_FPDFImageObj_GetImagePixelSize"] = createExportWrapper("FPDFImageObj_GetImagePixelSize", 3);
    Module["_FPDFImageObj_GetIccProfileDataDecoded"] = createExportWrapper("FPDFImageObj_GetIccProfileDataDecoded", 5);
    Module["_EPDFImageObj_SetPng"] = createExportWrapper("EPDFImageObj_SetPng", 5);
    Module["_EPDFImageObj_SetJpeg"] = createExportWrapper("EPDFImageObj_SetJpeg", 5);
    Module["_FPDF_CreateNewDocument"] = createExportWrapper("FPDF_CreateNewDocument", 0);
    Module["_FPDFPage_Delete"] = createExportWrapper("FPDFPage_Delete", 2);
    Module["_FPDF_MovePages"] = createExportWrapper("FPDF_MovePages", 4);
    Module["_FPDFPage_New"] = createExportWrapper("FPDFPage_New", 4);
    Module["_FPDFPage_GetRotation"] = createExportWrapper("FPDFPage_GetRotation", 1);
    Module["_FPDFPage_InsertObject"] = createExportWrapper("FPDFPage_InsertObject", 2);
    Module["_FPDFPage_InsertObjectAtIndex"] = createExportWrapper("FPDFPage_InsertObjectAtIndex", 3);
    Module["_FPDFPage_RemoveObject"] = createExportWrapper("FPDFPage_RemoveObject", 2);
    Module["_FPDFPage_CountObjects"] = createExportWrapper("FPDFPage_CountObjects", 1);
    Module["_FPDFPage_GetObject"] = createExportWrapper("FPDFPage_GetObject", 2);
    Module["_FPDFPage_HasTransparency"] = createExportWrapper("FPDFPage_HasTransparency", 1);
    Module["_FPDFPageObj_Destroy"] = createExportWrapper("FPDFPageObj_Destroy", 1);
    Module["_FPDFPageObj_GetMarkedContentID"] = createExportWrapper("FPDFPageObj_GetMarkedContentID", 1);
    Module["_FPDFPageObj_CountMarks"] = createExportWrapper("FPDFPageObj_CountMarks", 1);
    Module["_FPDFPageObj_GetMark"] = createExportWrapper("FPDFPageObj_GetMark", 2);
    Module["_FPDFPageObj_AddMark"] = createExportWrapper("FPDFPageObj_AddMark", 2);
    Module["_FPDFPageObj_RemoveMark"] = createExportWrapper("FPDFPageObj_RemoveMark", 2);
    Module["_FPDFPageObjMark_GetName"] = createExportWrapper("FPDFPageObjMark_GetName", 4);
    Module["_FPDFPageObjMark_CountParams"] = createExportWrapper("FPDFPageObjMark_CountParams", 1);
    Module["_FPDFPageObjMark_GetParamKey"] = createExportWrapper("FPDFPageObjMark_GetParamKey", 5);
    Module["_FPDFPageObjMark_GetParamValueType"] = createExportWrapper("FPDFPageObjMark_GetParamValueType", 2);
    Module["_FPDFPageObjMark_GetParamIntValue"] = createExportWrapper("FPDFPageObjMark_GetParamIntValue", 3);
    Module["_FPDFPageObjMark_GetParamFloatValue"] = createExportWrapper("FPDFPageObjMark_GetParamFloatValue", 3);
    Module["_FPDFPageObjMark_GetParamStringValue"] = createExportWrapper("FPDFPageObjMark_GetParamStringValue", 5);
    Module["_FPDFPageObjMark_GetParamBlobValue"] = createExportWrapper("FPDFPageObjMark_GetParamBlobValue", 5);
    Module["_FPDFPageObj_HasTransparency"] = createExportWrapper("FPDFPageObj_HasTransparency", 1);
    Module["_FPDFPageObjMark_SetIntParam"] = createExportWrapper("FPDFPageObjMark_SetIntParam", 5);
    Module["_FPDFPageObjMark_SetFloatParam"] = createExportWrapper("FPDFPageObjMark_SetFloatParam", 5);
    Module["_FPDFPageObjMark_SetStringParam"] = createExportWrapper("FPDFPageObjMark_SetStringParam", 5);
    Module["_FPDFPageObjMark_SetBlobParam"] = createExportWrapper("FPDFPageObjMark_SetBlobParam", 6);
    Module["_FPDFPageObjMark_RemoveParam"] = createExportWrapper("FPDFPageObjMark_RemoveParam", 3);
    Module["_FPDFPageObj_GetType"] = createExportWrapper("FPDFPageObj_GetType", 1);
    Module["_FPDFPageObj_GetIsActive"] = createExportWrapper("FPDFPageObj_GetIsActive", 2);
    Module["_FPDFPageObj_SetIsActive"] = createExportWrapper("FPDFPageObj_SetIsActive", 2);
    Module["_FPDFPage_GenerateContent"] = createExportWrapper("FPDFPage_GenerateContent", 1);
    Module["_FPDFPageObj_Transform"] = createExportWrapper("FPDFPageObj_Transform", 7);
    Module["_FPDFPageObj_TransformF"] = createExportWrapper("FPDFPageObj_TransformF", 2);
    Module["_FPDFPageObj_GetMatrix"] = createExportWrapper("FPDFPageObj_GetMatrix", 2);
    Module["_FPDFPageObj_SetMatrix"] = createExportWrapper("FPDFPageObj_SetMatrix", 2);
    Module["_FPDFPageObj_SetBlendMode"] = createExportWrapper("FPDFPageObj_SetBlendMode", 2);
    Module["_FPDFPage_TransformAnnots"] = createExportWrapper("FPDFPage_TransformAnnots", 7);
    Module["_FPDFPage_SetRotation"] = createExportWrapper("FPDFPage_SetRotation", 2);
    Module["_FPDFPageObj_SetFillColor"] = createExportWrapper("FPDFPageObj_SetFillColor", 5);
    Module["_FPDFPageObj_GetFillColor"] = createExportWrapper("FPDFPageObj_GetFillColor", 5);
    Module["_FPDFPageObj_GetBounds"] = createExportWrapper("FPDFPageObj_GetBounds", 5);
    Module["_FPDFPageObj_GetRotatedBounds"] = createExportWrapper("FPDFPageObj_GetRotatedBounds", 2);
    Module["_FPDFPageObj_SetStrokeColor"] = createExportWrapper("FPDFPageObj_SetStrokeColor", 5);
    Module["_FPDFPageObj_GetStrokeColor"] = createExportWrapper("FPDFPageObj_GetStrokeColor", 5);
    Module["_FPDFPageObj_SetStrokeWidth"] = createExportWrapper("FPDFPageObj_SetStrokeWidth", 2);
    Module["_FPDFPageObj_GetStrokeWidth"] = createExportWrapper("FPDFPageObj_GetStrokeWidth", 2);
    Module["_FPDFPageObj_GetLineJoin"] = createExportWrapper("FPDFPageObj_GetLineJoin", 1);
    Module["_FPDFPageObj_SetLineJoin"] = createExportWrapper("FPDFPageObj_SetLineJoin", 2);
    Module["_FPDFPageObj_GetLineCap"] = createExportWrapper("FPDFPageObj_GetLineCap", 1);
    Module["_FPDFPageObj_SetLineCap"] = createExportWrapper("FPDFPageObj_SetLineCap", 2);
    Module["_FPDFPageObj_GetDashPhase"] = createExportWrapper("FPDFPageObj_GetDashPhase", 2);
    Module["_FPDFPageObj_SetDashPhase"] = createExportWrapper("FPDFPageObj_SetDashPhase", 2);
    Module["_FPDFPageObj_GetDashCount"] = createExportWrapper("FPDFPageObj_GetDashCount", 1);
    Module["_FPDFPageObj_GetDashArray"] = createExportWrapper("FPDFPageObj_GetDashArray", 3);
    Module["_FPDFPageObj_SetDashArray"] = createExportWrapper("FPDFPageObj_SetDashArray", 4);
    Module["_FPDFFormObj_CountObjects"] = createExportWrapper("FPDFFormObj_CountObjects", 1);
    Module["_FPDFFormObj_GetObject"] = createExportWrapper("FPDFFormObj_GetObject", 2);
    Module["_FPDFFormObj_RemoveObject"] = createExportWrapper("FPDFFormObj_RemoveObject", 2);
    Module["_FPDFPageObj_CreateNewPath"] = createExportWrapper("FPDFPageObj_CreateNewPath", 2);
    Module["_FPDFPageObj_CreateNewRect"] = createExportWrapper("FPDFPageObj_CreateNewRect", 4);
    Module["_FPDFPath_CountSegments"] = createExportWrapper("FPDFPath_CountSegments", 1);
    Module["_FPDFPath_GetPathSegment"] = createExportWrapper("FPDFPath_GetPathSegment", 2);
    Module["_FPDFPath_MoveTo"] = createExportWrapper("FPDFPath_MoveTo", 3);
    Module["_FPDFPath_LineTo"] = createExportWrapper("FPDFPath_LineTo", 3);
    Module["_FPDFPath_BezierTo"] = createExportWrapper("FPDFPath_BezierTo", 7);
    Module["_FPDFPath_Close"] = createExportWrapper("FPDFPath_Close", 1);
    Module["_FPDFPath_SetDrawMode"] = createExportWrapper("FPDFPath_SetDrawMode", 3);
    Module["_FPDFPath_GetDrawMode"] = createExportWrapper("FPDFPath_GetDrawMode", 3);
    Module["_FPDFPathSegment_GetPoint"] = createExportWrapper("FPDFPathSegment_GetPoint", 3);
    Module["_FPDFPathSegment_GetType"] = createExportWrapper("FPDFPathSegment_GetType", 1);
    Module["_FPDFPathSegment_GetClose"] = createExportWrapper("FPDFPathSegment_GetClose", 1);
    Module["_FPDFPageObj_NewTextObj"] = createExportWrapper("FPDFPageObj_NewTextObj", 3);
    Module["_FPDFText_SetText"] = createExportWrapper("FPDFText_SetText", 2);
    Module["_FPDFText_SetCharcodes"] = createExportWrapper("FPDFText_SetCharcodes", 3);
    Module["_FPDFText_LoadFont"] = createExportWrapper("FPDFText_LoadFont", 5);
    Module["_FPDFText_LoadStandardFont"] = createExportWrapper("FPDFText_LoadStandardFont", 2);
    Module["_FPDFText_LoadCidType2Font"] = createExportWrapper("FPDFText_LoadCidType2Font", 6);
    Module["_FPDFTextObj_GetFontSize"] = createExportWrapper("FPDFTextObj_GetFontSize", 2);
    Module["_FPDFTextObj_GetText"] = createExportWrapper("FPDFTextObj_GetText", 4);
    Module["_FPDFTextObj_GetRenderedBitmap"] = createExportWrapper("FPDFTextObj_GetRenderedBitmap", 4);
    Module["_FPDFFont_Close"] = createExportWrapper("FPDFFont_Close", 1);
    Module["_FPDFPageObj_CreateTextObj"] = createExportWrapper("FPDFPageObj_CreateTextObj", 3);
    Module["_FPDFTextObj_GetTextRenderMode"] = createExportWrapper("FPDFTextObj_GetTextRenderMode", 1);
    Module["_FPDFTextObj_SetTextRenderMode"] = createExportWrapper("FPDFTextObj_SetTextRenderMode", 2);
    Module["_FPDFTextObj_GetFont"] = createExportWrapper("FPDFTextObj_GetFont", 1);
    Module["_FPDFFont_GetBaseFontName"] = createExportWrapper("FPDFFont_GetBaseFontName", 3);
    Module["_FPDFFont_GetFamilyName"] = createExportWrapper("FPDFFont_GetFamilyName", 3);
    Module["_FPDFFont_GetFontData"] = createExportWrapper("FPDFFont_GetFontData", 4);
    Module["_FPDFFont_GetIsEmbedded"] = createExportWrapper("FPDFFont_GetIsEmbedded", 1);
    Module["_FPDFFont_GetFlags"] = createExportWrapper("FPDFFont_GetFlags", 1);
    Module["_FPDFFont_GetWeight"] = createExportWrapper("FPDFFont_GetWeight", 1);
    Module["_FPDFFont_GetItalicAngle"] = createExportWrapper("FPDFFont_GetItalicAngle", 2);
    Module["_FPDFFont_GetAscent"] = createExportWrapper("FPDFFont_GetAscent", 3);
    Module["_FPDFFont_GetDescent"] = createExportWrapper("FPDFFont_GetDescent", 3);
    Module["_FPDFFont_GetGlyphWidth"] = createExportWrapper("FPDFFont_GetGlyphWidth", 4);
    Module["_FPDFFont_GetGlyphPath"] = createExportWrapper("FPDFFont_GetGlyphPath", 3);
    Module["_FPDFGlyphPath_CountGlyphSegments"] = createExportWrapper("FPDFGlyphPath_CountGlyphSegments", 1);
    Module["_FPDFGlyphPath_GetGlyphPathSegment"] = createExportWrapper("FPDFGlyphPath_GetGlyphPathSegment", 2);
    Module["_EPDFText_RedactInRect"] = createExportWrapper("EPDFText_RedactInRect", 4);
    Module["_EPDFText_RedactInQuads"] = createExportWrapper("EPDFText_RedactInQuads", 5);
    Module["_FPDFDoc_GetPageMode"] = createExportWrapper("FPDFDoc_GetPageMode", 1);
    Module["_FPDFPage_Flatten"] = createExportWrapper("FPDFPage_Flatten", 2);
    Module["_FPDFPage_HasFormFieldAtPoint"] = createExportWrapper("FPDFPage_HasFormFieldAtPoint", 4);
    Module["_FPDFPage_FormFieldZOrderAtPoint"] = createExportWrapper("FPDFPage_FormFieldZOrderAtPoint", 4);
    Module["_malloc"] = createExportWrapper("malloc", 1);
    Module["_free"] = createExportWrapper("free", 1);
    Module["_FORM_OnMouseMove"] = createExportWrapper("FORM_OnMouseMove", 5);
    Module["_FORM_OnMouseWheel"] = createExportWrapper("FORM_OnMouseWheel", 6);
    Module["_FORM_OnFocus"] = createExportWrapper("FORM_OnFocus", 5);
    Module["_FORM_OnLButtonDown"] = createExportWrapper("FORM_OnLButtonDown", 5);
    Module["_FORM_OnLButtonUp"] = createExportWrapper("FORM_OnLButtonUp", 5);
    Module["_FORM_OnLButtonDoubleClick"] = createExportWrapper("FORM_OnLButtonDoubleClick", 5);
    Module["_FORM_OnRButtonDown"] = createExportWrapper("FORM_OnRButtonDown", 5);
    Module["_FORM_OnRButtonUp"] = createExportWrapper("FORM_OnRButtonUp", 5);
    Module["_FORM_OnKeyDown"] = createExportWrapper("FORM_OnKeyDown", 4);
    Module["_FORM_OnKeyUp"] = createExportWrapper("FORM_OnKeyUp", 4);
    Module["_FORM_OnChar"] = createExportWrapper("FORM_OnChar", 4);
    Module["_FORM_GetFocusedText"] = createExportWrapper("FORM_GetFocusedText", 4);
    Module["_FORM_GetSelectedText"] = createExportWrapper("FORM_GetSelectedText", 4);
    Module["_FORM_ReplaceAndKeepSelection"] = createExportWrapper("FORM_ReplaceAndKeepSelection", 3);
    Module["_FORM_ReplaceSelection"] = createExportWrapper("FORM_ReplaceSelection", 3);
    Module["_FORM_SelectAllText"] = createExportWrapper("FORM_SelectAllText", 2);
    Module["_FORM_CanUndo"] = createExportWrapper("FORM_CanUndo", 2);
    Module["_FORM_CanRedo"] = createExportWrapper("FORM_CanRedo", 2);
    Module["_FORM_Undo"] = createExportWrapper("FORM_Undo", 2);
    Module["_FORM_Redo"] = createExportWrapper("FORM_Redo", 2);
    Module["_FORM_ForceToKillFocus"] = createExportWrapper("FORM_ForceToKillFocus", 1);
    Module["_FORM_GetFocusedAnnot"] = createExportWrapper("FORM_GetFocusedAnnot", 3);
    Module["_FORM_SetFocusedAnnot"] = createExportWrapper("FORM_SetFocusedAnnot", 2);
    Module["_FPDF_FFLDraw"] = createExportWrapper("FPDF_FFLDraw", 9);
    Module["_FPDF_SetFormFieldHighlightColor"] = createExportWrapper("FPDF_SetFormFieldHighlightColor", 3);
    Module["_FPDF_SetFormFieldHighlightAlpha"] = createExportWrapper("FPDF_SetFormFieldHighlightAlpha", 2);
    Module["_FPDF_RemoveFormFieldHighlight"] = createExportWrapper("FPDF_RemoveFormFieldHighlight", 1);
    Module["_FORM_OnAfterLoadPage"] = createExportWrapper("FORM_OnAfterLoadPage", 2);
    Module["_FORM_OnBeforeClosePage"] = createExportWrapper("FORM_OnBeforeClosePage", 2);
    Module["_FORM_DoDocumentJSAction"] = createExportWrapper("FORM_DoDocumentJSAction", 1);
    Module["_FORM_DoDocumentOpenAction"] = createExportWrapper("FORM_DoDocumentOpenAction", 1);
    Module["_FORM_DoDocumentAAction"] = createExportWrapper("FORM_DoDocumentAAction", 2);
    Module["_FORM_DoPageAAction"] = createExportWrapper("FORM_DoPageAAction", 3);
    Module["_FORM_SetIndexSelected"] = createExportWrapper("FORM_SetIndexSelected", 4);
    Module["_FORM_IsIndexSelected"] = createExportWrapper("FORM_IsIndexSelected", 3);
    Module["_FPDFDoc_GetJavaScriptActionCount"] = createExportWrapper("FPDFDoc_GetJavaScriptActionCount", 1);
    Module["_FPDFDoc_GetJavaScriptAction"] = createExportWrapper("FPDFDoc_GetJavaScriptAction", 2);
    Module["_FPDFDoc_CloseJavaScriptAction"] = createExportWrapper("FPDFDoc_CloseJavaScriptAction", 1);
    Module["_FPDFJavaScriptAction_GetName"] = createExportWrapper("FPDFJavaScriptAction_GetName", 3);
    Module["_FPDFJavaScriptAction_GetScript"] = createExportWrapper("FPDFJavaScriptAction_GetScript", 3);
    Module["_FPDF_ImportPagesByIndex"] = createExportWrapper("FPDF_ImportPagesByIndex", 5);
    Module["_FPDF_ImportPages"] = createExportWrapper("FPDF_ImportPages", 4);
    Module["_FPDF_ImportNPagesToOne"] = createExportWrapper("FPDF_ImportNPagesToOne", 5);
    Module["_FPDF_NewXObjectFromPage"] = createExportWrapper("FPDF_NewXObjectFromPage", 3);
    Module["_FPDF_CloseXObject"] = createExportWrapper("FPDF_CloseXObject", 1);
    Module["_FPDF_NewFormObjectFromXObject"] = createExportWrapper("FPDF_NewFormObjectFromXObject", 1);
    Module["_FPDF_CopyViewerPreferences"] = createExportWrapper("FPDF_CopyViewerPreferences", 2);
    Module["_FPDF_RenderPageBitmapWithColorScheme_Start"] = createExportWrapper("FPDF_RenderPageBitmapWithColorScheme_Start", 10);
    Module["_FPDF_RenderPageBitmap_Start"] = createExportWrapper("FPDF_RenderPageBitmap_Start", 9);
    Module["_FPDF_RenderPage_Continue"] = createExportWrapper("FPDF_RenderPage_Continue", 2);
    Module["_FPDF_RenderPage_Close"] = createExportWrapper("FPDF_RenderPage_Close", 1);
    Module["_FPDF_SaveWithVersion"] = createExportWrapper("FPDF_SaveWithVersion", 4);
    Module["_FPDFText_GetCharIndexFromTextIndex"] = createExportWrapper("FPDFText_GetCharIndexFromTextIndex", 2);
    Module["_FPDFText_GetTextIndexFromCharIndex"] = createExportWrapper("FPDFText_GetTextIndexFromCharIndex", 2);
    Module["_FPDF_GetSignatureCount"] = createExportWrapper("FPDF_GetSignatureCount", 1);
    Module["_FPDF_GetSignatureObject"] = createExportWrapper("FPDF_GetSignatureObject", 2);
    Module["_FPDFSignatureObj_GetContents"] = createExportWrapper("FPDFSignatureObj_GetContents", 3);
    Module["_FPDFSignatureObj_GetByteRange"] = createExportWrapper("FPDFSignatureObj_GetByteRange", 3);
    Module["_FPDFSignatureObj_GetSubFilter"] = createExportWrapper("FPDFSignatureObj_GetSubFilter", 3);
    Module["_FPDFSignatureObj_GetReason"] = createExportWrapper("FPDFSignatureObj_GetReason", 3);
    Module["_FPDFSignatureObj_GetTime"] = createExportWrapper("FPDFSignatureObj_GetTime", 3);
    Module["_FPDFSignatureObj_GetDocMDPPermission"] = createExportWrapper("FPDFSignatureObj_GetDocMDPPermission", 1);
    Module["_FPDF_StructTree_GetForPage"] = createExportWrapper("FPDF_StructTree_GetForPage", 1);
    Module["_FPDF_StructTree_Close"] = createExportWrapper("FPDF_StructTree_Close", 1);
    Module["_FPDF_StructTree_CountChildren"] = createExportWrapper("FPDF_StructTree_CountChildren", 1);
    Module["_FPDF_StructTree_GetChildAtIndex"] = createExportWrapper("FPDF_StructTree_GetChildAtIndex", 2);
    Module["_FPDF_StructElement_GetAltText"] = createExportWrapper("FPDF_StructElement_GetAltText", 3);
    Module["_FPDF_StructElement_GetActualText"] = createExportWrapper("FPDF_StructElement_GetActualText", 3);
    Module["_FPDF_StructElement_GetID"] = createExportWrapper("FPDF_StructElement_GetID", 3);
    Module["_FPDF_StructElement_GetLang"] = createExportWrapper("FPDF_StructElement_GetLang", 3);
    Module["_FPDF_StructElement_GetAttributeCount"] = createExportWrapper("FPDF_StructElement_GetAttributeCount", 1);
    Module["_FPDF_StructElement_GetAttributeAtIndex"] = createExportWrapper("FPDF_StructElement_GetAttributeAtIndex", 2);
    Module["_FPDF_StructElement_GetStringAttribute"] = createExportWrapper("FPDF_StructElement_GetStringAttribute", 4);
    Module["_FPDF_StructElement_GetMarkedContentID"] = createExportWrapper("FPDF_StructElement_GetMarkedContentID", 1);
    Module["_FPDF_StructElement_GetType"] = createExportWrapper("FPDF_StructElement_GetType", 3);
    Module["_FPDF_StructElement_GetObjType"] = createExportWrapper("FPDF_StructElement_GetObjType", 3);
    Module["_FPDF_StructElement_GetTitle"] = createExportWrapper("FPDF_StructElement_GetTitle", 3);
    Module["_FPDF_StructElement_CountChildren"] = createExportWrapper("FPDF_StructElement_CountChildren", 1);
    Module["_FPDF_StructElement_GetChildAtIndex"] = createExportWrapper("FPDF_StructElement_GetChildAtIndex", 2);
    Module["_FPDF_StructElement_GetChildMarkedContentID"] = createExportWrapper("FPDF_StructElement_GetChildMarkedContentID", 2);
    Module["_FPDF_StructElement_GetParent"] = createExportWrapper("FPDF_StructElement_GetParent", 1);
    Module["_FPDF_StructElement_Attr_GetCount"] = createExportWrapper("FPDF_StructElement_Attr_GetCount", 1);
    Module["_FPDF_StructElement_Attr_GetName"] = createExportWrapper("FPDF_StructElement_Attr_GetName", 5);
    Module["_FPDF_StructElement_Attr_GetValue"] = createExportWrapper("FPDF_StructElement_Attr_GetValue", 2);
    Module["_FPDF_StructElement_Attr_GetType"] = createExportWrapper("FPDF_StructElement_Attr_GetType", 1);
    Module["_FPDF_StructElement_Attr_GetBooleanValue"] = createExportWrapper("FPDF_StructElement_Attr_GetBooleanValue", 2);
    Module["_FPDF_StructElement_Attr_GetNumberValue"] = createExportWrapper("FPDF_StructElement_Attr_GetNumberValue", 2);
    Module["_FPDF_StructElement_Attr_GetStringValue"] = createExportWrapper("FPDF_StructElement_Attr_GetStringValue", 4);
    Module["_FPDF_StructElement_Attr_GetBlobValue"] = createExportWrapper("FPDF_StructElement_Attr_GetBlobValue", 4);
    Module["_FPDF_StructElement_Attr_CountChildren"] = createExportWrapper("FPDF_StructElement_Attr_CountChildren", 1);
    Module["_FPDF_StructElement_Attr_GetChildAtIndex"] = createExportWrapper("FPDF_StructElement_Attr_GetChildAtIndex", 2);
    Module["_FPDF_StructElement_GetMarkedContentIdCount"] = createExportWrapper("FPDF_StructElement_GetMarkedContentIdCount", 1);
    Module["_FPDF_StructElement_GetMarkedContentIdAtIndex"] = createExportWrapper("FPDF_StructElement_GetMarkedContentIdAtIndex", 2);
    Module["_FPDF_AddInstalledFont"] = createExportWrapper("FPDF_AddInstalledFont", 3);
    Module["_FPDF_SetSystemFontInfo"] = createExportWrapper("FPDF_SetSystemFontInfo", 1);
    Module["_FPDF_GetDefaultTTFMap"] = createExportWrapper("FPDF_GetDefaultTTFMap", 0);
    Module["_FPDF_GetDefaultTTFMapCount"] = createExportWrapper("FPDF_GetDefaultTTFMapCount", 0);
    Module["_FPDF_GetDefaultTTFMapEntry"] = createExportWrapper("FPDF_GetDefaultTTFMapEntry", 1);
    Module["_FPDF_GetDefaultSystemFontInfo"] = createExportWrapper("FPDF_GetDefaultSystemFontInfo", 0);
    Module["_FPDF_FreeDefaultSystemFontInfo"] = createExportWrapper("FPDF_FreeDefaultSystemFontInfo", 1);
    Module["_FPDFText_LoadPage"] = createExportWrapper("FPDFText_LoadPage", 1);
    Module["_FPDFText_ClosePage"] = createExportWrapper("FPDFText_ClosePage", 1);
    Module["_FPDFText_CountChars"] = createExportWrapper("FPDFText_CountChars", 1);
    Module["_FPDFText_GetUnicode"] = createExportWrapper("FPDFText_GetUnicode", 2);
    Module["_FPDFText_GetTextObject"] = createExportWrapper("FPDFText_GetTextObject", 2);
    Module["_FPDFText_IsGenerated"] = createExportWrapper("FPDFText_IsGenerated", 2);
    Module["_FPDFText_IsHyphen"] = createExportWrapper("FPDFText_IsHyphen", 2);
    Module["_FPDFText_HasUnicodeMapError"] = createExportWrapper("FPDFText_HasUnicodeMapError", 2);
    Module["_FPDFText_GetFontSize"] = createExportWrapper("FPDFText_GetFontSize", 2);
    Module["_FPDFText_GetFontInfo"] = createExportWrapper("FPDFText_GetFontInfo", 5);
    Module["_FPDFText_GetFontWeight"] = createExportWrapper("FPDFText_GetFontWeight", 2);
    Module["_FPDFText_GetFillColor"] = createExportWrapper("FPDFText_GetFillColor", 6);
    Module["_FPDFText_GetStrokeColor"] = createExportWrapper("FPDFText_GetStrokeColor", 6);
    Module["_FPDFText_GetCharAngle"] = createExportWrapper("FPDFText_GetCharAngle", 2);
    Module["_FPDFText_GetCharBox"] = createExportWrapper("FPDFText_GetCharBox", 6);
    Module["_FPDFText_GetLooseCharBox"] = createExportWrapper("FPDFText_GetLooseCharBox", 3);
    Module["_FPDFText_GetMatrix"] = createExportWrapper("FPDFText_GetMatrix", 3);
    Module["_FPDFText_GetCharOrigin"] = createExportWrapper("FPDFText_GetCharOrigin", 4);
    Module["_FPDFText_GetCharIndexAtPos"] = createExportWrapper("FPDFText_GetCharIndexAtPos", 5);
    Module["_FPDFText_GetText"] = createExportWrapper("FPDFText_GetText", 4);
    Module["_FPDFText_CountRects"] = createExportWrapper("FPDFText_CountRects", 3);
    Module["_FPDFText_GetRect"] = createExportWrapper("FPDFText_GetRect", 6);
    Module["_FPDFText_GetBoundedText"] = createExportWrapper("FPDFText_GetBoundedText", 7);
    Module["_FPDFText_FindStart"] = createExportWrapper("FPDFText_FindStart", 4);
    Module["_FPDFText_FindNext"] = createExportWrapper("FPDFText_FindNext", 1);
    Module["_FPDFText_FindPrev"] = createExportWrapper("FPDFText_FindPrev", 1);
    Module["_FPDFText_GetSchResultIndex"] = createExportWrapper("FPDFText_GetSchResultIndex", 1);
    Module["_FPDFText_GetSchCount"] = createExportWrapper("FPDFText_GetSchCount", 1);
    Module["_FPDFText_FindClose"] = createExportWrapper("FPDFText_FindClose", 1);
    Module["_FPDFLink_LoadWebLinks"] = createExportWrapper("FPDFLink_LoadWebLinks", 1);
    Module["_FPDFLink_CountWebLinks"] = createExportWrapper("FPDFLink_CountWebLinks", 1);
    Module["_FPDFLink_GetURL"] = createExportWrapper("FPDFLink_GetURL", 4);
    Module["_FPDFLink_CountRects"] = createExportWrapper("FPDFLink_CountRects", 2);
    Module["_FPDFLink_GetRect"] = createExportWrapper("FPDFLink_GetRect", 7);
    Module["_FPDFLink_GetTextRange"] = createExportWrapper("FPDFLink_GetTextRange", 4);
    Module["_FPDFLink_CloseWebLinks"] = createExportWrapper("FPDFLink_CloseWebLinks", 1);
    Module["_FPDFPage_GetDecodedThumbnailData"] = createExportWrapper("FPDFPage_GetDecodedThumbnailData", 3);
    Module["_FPDFPage_GetRawThumbnailData"] = createExportWrapper("FPDFPage_GetRawThumbnailData", 3);
    Module["_FPDFPage_GetThumbnailAsBitmap"] = createExportWrapper("FPDFPage_GetThumbnailAsBitmap", 1);
    Module["_FPDFPage_SetMediaBox"] = createExportWrapper("FPDFPage_SetMediaBox", 5);
    Module["_FPDFPage_SetCropBox"] = createExportWrapper("FPDFPage_SetCropBox", 5);
    Module["_FPDFPage_SetBleedBox"] = createExportWrapper("FPDFPage_SetBleedBox", 5);
    Module["_FPDFPage_SetTrimBox"] = createExportWrapper("FPDFPage_SetTrimBox", 5);
    Module["_FPDFPage_SetArtBox"] = createExportWrapper("FPDFPage_SetArtBox", 5);
    Module["_FPDFPage_GetMediaBox"] = createExportWrapper("FPDFPage_GetMediaBox", 5);
    Module["_FPDFPage_GetCropBox"] = createExportWrapper("FPDFPage_GetCropBox", 5);
    Module["_FPDFPage_GetBleedBox"] = createExportWrapper("FPDFPage_GetBleedBox", 5);
    Module["_FPDFPage_GetTrimBox"] = createExportWrapper("FPDFPage_GetTrimBox", 5);
    Module["_FPDFPage_GetArtBox"] = createExportWrapper("FPDFPage_GetArtBox", 5);
    Module["_FPDFPage_TransFormWithClip"] = createExportWrapper("FPDFPage_TransFormWithClip", 3);
    Module["_FPDFPageObj_TransformClipPath"] = createExportWrapper("FPDFPageObj_TransformClipPath", 7);
    Module["_FPDFPageObj_GetClipPath"] = createExportWrapper("FPDFPageObj_GetClipPath", 1);
    Module["_FPDFClipPath_CountPaths"] = createExportWrapper("FPDFClipPath_CountPaths", 1);
    Module["_FPDFClipPath_CountPathSegments"] = createExportWrapper("FPDFClipPath_CountPathSegments", 2);
    Module["_FPDFClipPath_GetPathSegment"] = createExportWrapper("FPDFClipPath_GetPathSegment", 3);
    Module["_FPDF_CreateClipPath"] = createExportWrapper("FPDF_CreateClipPath", 4);
    Module["_FPDF_DestroyClipPath"] = createExportWrapper("FPDF_DestroyClipPath", 1);
    Module["_FPDFPage_InsertClipPath"] = createExportWrapper("FPDFPage_InsertClipPath", 2);
    Module["_FPDF_InitLibrary"] = createExportWrapper("FPDF_InitLibrary", 0);
    Module["_FPDF_DestroyLibrary"] = createExportWrapper("FPDF_DestroyLibrary", 0);
    Module["_FPDF_SetSandBoxPolicy"] = createExportWrapper("FPDF_SetSandBoxPolicy", 2);
    Module["_FPDF_LoadDocument"] = createExportWrapper("FPDF_LoadDocument", 2);
    Module["_FPDF_GetFormType"] = createExportWrapper("FPDF_GetFormType", 1);
    Module["_FPDF_LoadXFA"] = createExportWrapper("FPDF_LoadXFA", 1);
    Module["_FPDF_LoadMemDocument"] = createExportWrapper("FPDF_LoadMemDocument", 3);
    Module["_FPDF_LoadMemDocument64"] = createExportWrapper("FPDF_LoadMemDocument64", 3);
    Module["_FPDF_LoadCustomDocument"] = createExportWrapper("FPDF_LoadCustomDocument", 2);
    Module["_FPDF_GetFileVersion"] = createExportWrapper("FPDF_GetFileVersion", 2);
    Module["_FPDF_DocumentHasValidCrossReferenceTable"] = createExportWrapper("FPDF_DocumentHasValidCrossReferenceTable", 1);
    Module["_FPDF_GetDocPermissions"] = createExportWrapper("FPDF_GetDocPermissions", 1);
    Module["_FPDF_GetDocUserPermissions"] = createExportWrapper("FPDF_GetDocUserPermissions", 1);
    Module["_FPDF_GetSecurityHandlerRevision"] = createExportWrapper("FPDF_GetSecurityHandlerRevision", 1);
    Module["_EPDF_SetEncryption"] = createExportWrapper("EPDF_SetEncryption", 4);
    Module["_EPDF_RemoveEncryption"] = createExportWrapper("EPDF_RemoveEncryption", 1);
    Module["_EPDF_UnlockOwnerPermissions"] = createExportWrapper("EPDF_UnlockOwnerPermissions", 2);
    Module["_EPDF_IsEncrypted"] = createExportWrapper("EPDF_IsEncrypted", 1);
    Module["_EPDF_IsOwnerUnlocked"] = createExportWrapper("EPDF_IsOwnerUnlocked", 1);
    Module["_FPDF_GetPageCount"] = createExportWrapper("FPDF_GetPageCount", 1);
    Module["_FPDF_LoadPage"] = createExportWrapper("FPDF_LoadPage", 2);
    Module["_EPDFDoc_LoadPageByObjectNumber"] = createExportWrapper("EPDFDoc_LoadPageByObjectNumber", 2);
    Module["_EPDFDoc_GetPageObjectNumberByIndex"] = createExportWrapper("EPDFDoc_GetPageObjectNumberByIndex", 2);
    Module["_EPDFPage_GetObjectNumber"] = createExportWrapper("EPDFPage_GetObjectNumber", 1);
    Module["_FPDF_GetPageWidthF"] = createExportWrapper("FPDF_GetPageWidthF", 1);
    Module["_FPDF_GetPageWidth"] = createExportWrapper("FPDF_GetPageWidth", 1);
    Module["_FPDF_GetPageHeightF"] = createExportWrapper("FPDF_GetPageHeightF", 1);
    Module["_FPDF_GetPageHeight"] = createExportWrapper("FPDF_GetPageHeight", 1);
    Module["_FPDF_GetPageBoundingBox"] = createExportWrapper("FPDF_GetPageBoundingBox", 2);
    Module["_FPDF_RenderPageBitmap"] = createExportWrapper("FPDF_RenderPageBitmap", 8);
    Module["_FPDF_RenderPageBitmapWithMatrix"] = createExportWrapper("FPDF_RenderPageBitmapWithMatrix", 5);
    Module["_EPDF_RenderAnnotBitmap"] = createExportWrapper("EPDF_RenderAnnotBitmap", 6);
    Module["_EPDF_RenderAnnotBitmapUnrotated"] = createExportWrapper("EPDF_RenderAnnotBitmapUnrotated", 6);
    Module["_FPDF_ClosePage"] = createExportWrapper("FPDF_ClosePage", 1);
    Module["_FPDF_CloseDocument"] = createExportWrapper("FPDF_CloseDocument", 1);
    Module["_FPDF_GetLastError"] = createExportWrapper("FPDF_GetLastError", 0);
    Module["_FPDF_DeviceToPage"] = createExportWrapper("FPDF_DeviceToPage", 10);
    Module["_FPDF_PageToDevice"] = createExportWrapper("FPDF_PageToDevice", 10);
    Module["_FPDFBitmap_Create"] = createExportWrapper("FPDFBitmap_Create", 3);
    Module["_FPDFBitmap_CreateEx"] = createExportWrapper("FPDFBitmap_CreateEx", 5);
    Module["_FPDFBitmap_GetFormat"] = createExportWrapper("FPDFBitmap_GetFormat", 1);
    Module["_FPDFBitmap_FillRect"] = createExportWrapper("FPDFBitmap_FillRect", 6);
    Module["_FPDFBitmap_GetBuffer"] = createExportWrapper("FPDFBitmap_GetBuffer", 1);
    Module["_FPDFBitmap_GetWidth"] = createExportWrapper("FPDFBitmap_GetWidth", 1);
    Module["_FPDFBitmap_GetHeight"] = createExportWrapper("FPDFBitmap_GetHeight", 1);
    Module["_FPDFBitmap_GetStride"] = createExportWrapper("FPDFBitmap_GetStride", 1);
    Module["_FPDFBitmap_Destroy"] = createExportWrapper("FPDFBitmap_Destroy", 1);
    Module["_FPDF_GetPageSizeByIndexF"] = createExportWrapper("FPDF_GetPageSizeByIndexF", 3);
    Module["_EPDF_GetPageRotationByIndex"] = createExportWrapper("EPDF_GetPageRotationByIndex", 2);
    Module["_EPDF_GetPageBoxByIndex"] = createExportWrapper("EPDF_GetPageBoxByIndex", 4);
    Module["_EPDF_GetPageSizeByIndexNormalized"] = createExportWrapper("EPDF_GetPageSizeByIndexNormalized", 3);
    Module["_EPDF_LoadPageNormalized"] = createExportWrapper("EPDF_LoadPageNormalized", 3);
    Module["_FPDF_GetPageSizeByIndex"] = createExportWrapper("FPDF_GetPageSizeByIndex", 4);
    Module["_FPDF_VIEWERREF_GetPrintScaling"] = createExportWrapper("FPDF_VIEWERREF_GetPrintScaling", 1);
    Module["_FPDF_VIEWERREF_GetNumCopies"] = createExportWrapper("FPDF_VIEWERREF_GetNumCopies", 1);
    Module["_FPDF_VIEWERREF_GetPrintPageRange"] = createExportWrapper("FPDF_VIEWERREF_GetPrintPageRange", 1);
    Module["_FPDF_VIEWERREF_GetPrintPageRangeCount"] = createExportWrapper("FPDF_VIEWERREF_GetPrintPageRangeCount", 1);
    Module["_FPDF_VIEWERREF_GetPrintPageRangeElement"] = createExportWrapper("FPDF_VIEWERREF_GetPrintPageRangeElement", 2);
    Module["_FPDF_VIEWERREF_GetDuplex"] = createExportWrapper("FPDF_VIEWERREF_GetDuplex", 1);
    Module["_FPDF_VIEWERREF_GetName"] = createExportWrapper("FPDF_VIEWERREF_GetName", 4);
    Module["_FPDF_CountNamedDests"] = createExportWrapper("FPDF_CountNamedDests", 1);
    Module["_FPDF_GetNamedDestByName"] = createExportWrapper("FPDF_GetNamedDestByName", 2);
    Module["_FPDF_GetNamedDest"] = createExportWrapper("FPDF_GetNamedDest", 4);
    Module["_FPDF_GetXFAPacketCount"] = createExportWrapper("FPDF_GetXFAPacketCount", 1);
    Module["_FPDF_GetXFAPacketName"] = createExportWrapper("FPDF_GetXFAPacketName", 4);
    Module["_FPDF_GetXFAPacketContent"] = createExportWrapper("FPDF_GetXFAPacketContent", 5);
    Module["_FPDF_GetTrailerEnds"] = createExportWrapper("FPDF_GetTrailerEnds", 3);
    var _strerror = createExportWrapper("strerror", 1);
    var _fflush = createExportWrapper("fflush", 1);
    var _emscripten_builtin_memalign = createExportWrapper("emscripten_builtin_memalign", 2);
    var _setThrew = createExportWrapper("setThrew", 2);
    var _emscripten_stack_init = () => (_emscripten_stack_init = wasmExports["emscripten_stack_init"])();
    var _emscripten_stack_get_end = () => (_emscripten_stack_get_end = wasmExports["emscripten_stack_get_end"])();
    var __emscripten_stack_restore = (a0) => (__emscripten_stack_restore = wasmExports["_emscripten_stack_restore"])(a0);
    var __emscripten_stack_alloc = (a0) => (__emscripten_stack_alloc = wasmExports["_emscripten_stack_alloc"])(a0);
    var _emscripten_stack_get_current = () => (_emscripten_stack_get_current = wasmExports["emscripten_stack_get_current"])();
    Module["dynCall_j"] = createExportWrapper("dynCall_j", 1);
    Module["dynCall_ji"] = createExportWrapper("dynCall_ji", 2);
    Module["dynCall_iiij"] = createExportWrapper("dynCall_iiij", 5);
    Module["dynCall_jji"] = createExportWrapper("dynCall_jji", 4);
    Module["dynCall_iji"] = createExportWrapper("dynCall_iji", 4);
    Module["dynCall_viijii"] = createExportWrapper("dynCall_viijii", 7);
    Module["dynCall_jij"] = createExportWrapper("dynCall_jij", 4);
    Module["dynCall_iij"] = createExportWrapper("dynCall_iij", 4);
    Module["dynCall_iiji"] = createExportWrapper("dynCall_iiji", 5);
    Module["dynCall_jiji"] = createExportWrapper("dynCall_jiji", 5);
    Module["dynCall_iiiiij"] = createExportWrapper("dynCall_iiiiij", 7);
    Module["dynCall_iiiiijj"] = createExportWrapper("dynCall_iiiiijj", 9);
    Module["dynCall_iiiiiijj"] = createExportWrapper("dynCall_iiiiiijj", 10);
    Module["dynCall_viji"] = createExportWrapper("dynCall_viji", 5);
    function invoke_viii(index, a1, a2, a3) {
      var sp = stackSave();
      try {
        getWasmTableEntry(index)(a1, a2, a3);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_ii(index, a1) {
      var sp = stackSave();
      try {
        return getWasmTableEntry(index)(a1);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_iii(index, a1, a2) {
      var sp = stackSave();
      try {
        return getWasmTableEntry(index)(a1, a2);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_iiii(index, a1, a2, a3) {
      var sp = stackSave();
      try {
        return getWasmTableEntry(index)(a1, a2, a3);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_iiiii(index, a1, a2, a3, a4) {
      var sp = stackSave();
      try {
        return getWasmTableEntry(index)(a1, a2, a3, a4);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_vii(index, a1, a2) {
      var sp = stackSave();
      try {
        getWasmTableEntry(index)(a1, a2);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_vi(index, a1) {
      var sp = stackSave();
      try {
        getWasmTableEntry(index)(a1);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_v(index) {
      var sp = stackSave();
      try {
        getWasmTableEntry(index)();
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_viiii(index, a1, a2, a3, a4) {
      var sp = stackSave();
      try {
        getWasmTableEntry(index)(a1, a2, a3, a4);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    function invoke_viiiiiiiii(index, a1, a2, a3, a4, a5, a6, a7, a8, a9) {
      var sp = stackSave();
      try {
        getWasmTableEntry(index)(a1, a2, a3, a4, a5, a6, a7, a8, a9);
      } catch (e) {
        stackRestore(sp);
        if (e !== e + 0) throw e;
        _setThrew(1, 0);
      }
    }
    Module["wasmExports"] = wasmExports;
    Module["ccall"] = ccall;
    Module["cwrap"] = cwrap;
    Module["addFunction"] = addFunction;
    Module["removeFunction"] = removeFunction;
    Module["setValue"] = setValue;
    Module["getValue"] = getValue;
    Module["UTF8ToString"] = UTF8ToString;
    Module["stringToUTF8"] = stringToUTF8;
    Module["UTF16ToString"] = UTF16ToString;
    Module["stringToUTF16"] = stringToUTF16;
    var missingLibrarySymbols = [
      "writeI53ToI64",
      "writeI53ToI64Clamped",
      "writeI53ToI64Signaling",
      "writeI53ToU64Clamped",
      "writeI53ToU64Signaling",
      "readI53FromI64",
      "readI53FromU64",
      "convertI32PairToI53",
      "convertU32PairToI53",
      "getTempRet0",
      "setTempRet0",
      "exitJS",
      "inetPton4",
      "inetNtop4",
      "inetPton6",
      "inetNtop6",
      "readSockaddr",
      "writeSockaddr",
      "emscriptenLog",
      "readEmAsmArgs",
      "jstoi_q",
      "listenOnce",
      "autoResumeAudioContext",
      "dynCallLegacy",
      "getDynCaller",
      "dynCall",
      "handleException",
      "keepRuntimeAlive",
      "runtimeKeepalivePush",
      "runtimeKeepalivePop",
      "callUserCallback",
      "maybeExit",
      "asmjsMangle",
      "HandleAllocator",
      "getNativeTypeSize",
      "STACK_SIZE",
      "STACK_ALIGN",
      "POINTER_SIZE",
      "ASSERTIONS",
      "reallyNegative",
      "unSign",
      "strLen",
      "reSign",
      "formatString",
      "intArrayToString",
      "AsciiToString",
      "lengthBytesUTF16",
      "UTF32ToString",
      "stringToUTF32",
      "lengthBytesUTF32",
      "stringToNewUTF8",
      "registerKeyEventCallback",
      "maybeCStringToJsString",
      "findEventTarget",
      "getBoundingClientRect",
      "fillMouseEventData",
      "registerMouseEventCallback",
      "registerWheelEventCallback",
      "registerUiEventCallback",
      "registerFocusEventCallback",
      "fillDeviceOrientationEventData",
      "registerDeviceOrientationEventCallback",
      "fillDeviceMotionEventData",
      "registerDeviceMotionEventCallback",
      "screenOrientation",
      "fillOrientationChangeEventData",
      "registerOrientationChangeEventCallback",
      "fillFullscreenChangeEventData",
      "registerFullscreenChangeEventCallback",
      "JSEvents_requestFullscreen",
      "JSEvents_resizeCanvasForFullscreen",
      "registerRestoreOldStyle",
      "hideEverythingExceptGivenElement",
      "restoreHiddenElements",
      "setLetterbox",
      "softFullscreenResizeWebGLRenderTarget",
      "doRequestFullscreen",
      "fillPointerlockChangeEventData",
      "registerPointerlockChangeEventCallback",
      "registerPointerlockErrorEventCallback",
      "requestPointerLock",
      "fillVisibilityChangeEventData",
      "registerVisibilityChangeEventCallback",
      "registerTouchEventCallback",
      "fillGamepadEventData",
      "registerGamepadEventCallback",
      "registerBeforeUnloadEventCallback",
      "fillBatteryEventData",
      "battery",
      "registerBatteryEventCallback",
      "setCanvasElementSize",
      "getCanvasElementSize",
      "jsStackTrace",
      "getCallstack",
      "convertPCtoSourceLocation",
      "checkWasiClock",
      "wasiRightsToMuslOFlags",
      "wasiOFlagsToMuslOFlags",
      "createDyncallWrapper",
      "safeSetTimeout",
      "setImmediateWrapped",
      "clearImmediateWrapped",
      "polyfillSetImmediate",
      "registerPostMainLoop",
      "registerPreMainLoop",
      "getPromise",
      "makePromise",
      "idsToPromises",
      "makePromiseCallback",
      "ExceptionInfo",
      "findMatchingCatch",
      "Browser_asyncPrepareDataCounter",
      "safeRequestAnimationFrame",
      "arraySum",
      "addDays",
      "getSocketFromFD",
      "getSocketAddress",
      "FS_unlink",
      "FS_mkdirTree",
      "_setNetworkCallback",
      "heapObjectForWebGLType",
      "toTypedArrayIndex",
      "webgl_enable_ANGLE_instanced_arrays",
      "webgl_enable_OES_vertex_array_object",
      "webgl_enable_WEBGL_draw_buffers",
      "webgl_enable_WEBGL_multi_draw",
      "webgl_enable_EXT_polygon_offset_clamp",
      "webgl_enable_EXT_clip_control",
      "webgl_enable_WEBGL_polygon_mode",
      "emscriptenWebGLGet",
      "computeUnpackAlignedImageSize",
      "colorChannelsInGlTextureFormat",
      "emscriptenWebGLGetTexPixelData",
      "emscriptenWebGLGetUniform",
      "webglGetUniformLocation",
      "webglPrepareUniformLocationsBeforeFirstUse",
      "webglGetLeftBracePos",
      "emscriptenWebGLGetVertexAttrib",
      "__glGetActiveAttribOrUniform",
      "writeGLArray",
      "registerWebGlEventCallback",
      "runAndAbortIfError",
      "ALLOC_NORMAL",
      "ALLOC_STACK",
      "allocate",
      "writeStringToMemory",
      "writeAsciiToMemory",
      "setErrNo",
      "demangle",
      "stackTrace"
    ];
    missingLibrarySymbols.forEach(missingLibrarySymbol);
    var unexportedSymbols = [
      "run",
      "addOnPreRun",
      "addOnInit",
      "addOnPreMain",
      "addOnExit",
      "addOnPostRun",
      "addRunDependency",
      "removeRunDependency",
      "out",
      "err",
      "callMain",
      "abort",
      "wasmMemory",
      "writeStackCookie",
      "checkStackCookie",
      "convertI32PairToI53Checked",
      "stackSave",
      "stackRestore",
      "stackAlloc",
      "ptrToString",
      "zeroMemory",
      "getHeapMax",
      "growMemory",
      "ENV",
      "ERRNO_CODES",
      "strError",
      "DNS",
      "Protocols",
      "Sockets",
      "initRandomFill",
      "randomFill",
      "timers",
      "warnOnce",
      "readEmAsmArgsArray",
      "jstoi_s",
      "getExecutableName",
      "asyncLoad",
      "alignMemory",
      "mmapAlloc",
      "wasmTable",
      "noExitRuntime",
      "getCFunc",
      "uleb128Encode",
      "sigToWasmTypes",
      "generateFuncType",
      "convertJsFunctionToWasm",
      "freeTableIndexes",
      "functionsInTableMap",
      "getEmptyTableSlot",
      "updateTableMap",
      "getFunctionAddress",
      "PATH",
      "PATH_FS",
      "UTF8Decoder",
      "UTF8ArrayToString",
      "stringToUTF8Array",
      "lengthBytesUTF8",
      "intArrayFromString",
      "stringToAscii",
      "UTF16Decoder",
      "stringToUTF8OnStack",
      "writeArrayToMemory",
      "JSEvents",
      "specialHTMLTargets",
      "findCanvasEventTarget",
      "currentFullscreenStrategy",
      "restoreOldWindowedStyle",
      "UNWIND_CACHE",
      "ExitStatus",
      "getEnvStrings",
      "doReadv",
      "doWritev",
      "promiseMap",
      "uncaughtExceptionCount",
      "exceptionLast",
      "exceptionCaught",
      "Browser",
      "getPreloadedImageData__data",
      "wget",
      "MONTH_DAYS_REGULAR",
      "MONTH_DAYS_LEAP",
      "MONTH_DAYS_REGULAR_CUMULATIVE",
      "MONTH_DAYS_LEAP_CUMULATIVE",
      "isLeapYear",
      "ydayFromDate",
      "SYSCALLS",
      "preloadPlugins",
      "FS_createPreloadedFile",
      "FS_modeStringToFlags",
      "FS_getMode",
      "FS_stdin_getChar_buffer",
      "FS_stdin_getChar",
      "FS_createPath",
      "FS_createDevice",
      "FS_readFile",
      "FS",
      "FS_createDataFile",
      "FS_createLazyFile",
      "MEMFS",
      "TTY",
      "PIPEFS",
      "SOCKFS",
      "tempFixedLengthArray",
      "miniTempWebGLFloatBuffers",
      "miniTempWebGLIntBuffers",
      "GL",
      "AL",
      "GLUT",
      "EGL",
      "GLEW",
      "IDBStore",
      "SDL",
      "SDL_gfx",
      "allocateUTF8",
      "allocateUTF8OnStack",
      "print",
      "printErr"
    ];
    unexportedSymbols.forEach(unexportedRuntimeSymbol);
    var calledRun;
    var calledPrerun;
    dependenciesFulfilled = function runCaller() {
      if (!calledRun) run();
      if (!calledRun) dependenciesFulfilled = runCaller;
    };
    function stackCheckInit() {
      _emscripten_stack_init();
      writeStackCookie();
    }
    function run() {
      if (runDependencies > 0) {
        return;
      }
      stackCheckInit();
      if (!calledPrerun) {
        calledPrerun = 1;
        preRun();
        if (runDependencies > 0) {
          return;
        }
      }
      function doRun() {
        if (calledRun) return;
        calledRun = 1;
        Module["calledRun"] = 1;
        if (ABORT) return;
        initRuntime();
        readyPromiseResolve(Module);
        Module["onRuntimeInitialized"]?.();
        assert(!Module["_main"], 'compiled without a main, but one is present. if you added it from JS, use Module["onRuntimeInitialized"]');
        postRun();
      }
      if (Module["setStatus"]) {
        Module["setStatus"]("Running...");
        setTimeout(() => {
          setTimeout(() => Module["setStatus"](""), 1);
          doRun();
        }, 1);
      } else {
        doRun();
      }
      checkStackCookie();
    }
    if (Module["preInit"]) {
      if (typeof Module["preInit"] == "function") Module["preInit"] = [Module["preInit"]];
      while (Module["preInit"].length > 0) {
        Module["preInit"].pop()();
      }
    }
    run();
    moduleRtn = readyPromise;
    for (const prop of Object.keys(Module)) {
      if (!(prop in moduleArg)) {
        Object.defineProperty(moduleArg, prop, {
          configurable: true,
          get() {
            abort(`Access to module property ('${prop}') is no longer possible via the module constructor argument; Instead, use the result of the module constructor.`);
          }
        });
      }
    }
    return moduleRtn;
  });
})();
var functions = {
  EPDF_GetMetaKeyCount: [["number", "boolean"], "number"],
  EPDF_GetMetaKeyName: [["number", "number", "boolean", "number", "number"], "number"],
  EPDF_GetMetaTrapped: [["number"], "number"],
  EPDF_GetPageBoxByIndex: [["number", "number", "number", "number"], "boolean"],
  EPDF_GetPageRotationByIndex: [["number", "number"], "number"],
  EPDF_GetPageSizeByIndexNormalized: [["number", "number", "number"], "boolean"],
  EPDF_HasMetaText: [["number", "string"], "boolean"],
  EPDF_IsEncrypted: [["number"], "boolean"],
  EPDF_IsOwnerUnlocked: [["number"], "boolean"],
  EPDF_LoadPageNormalized: [["number", "number", "number"], "number"],
  EPDF_PNG_EncodeRGBA: [["number", "number", "number", "number", "number", "number"], "number"],
  EPDF_RemoveEncryption: [["number"], "boolean"],
  EPDF_RenderAnnotBitmap: [["number", "number", "number", "number", "number", "number"], "boolean"],
  EPDF_RenderAnnotBitmapUnrotated: [["number", "number", "number", "number", "number", "number"], "boolean"],
  EPDF_SetEncryption: [["number", "string", "string", "number"], "boolean"],
  EPDF_SetMetaText: [["number", "string", "number"], "boolean"],
  EPDF_SetMetaTrapped: [["number", "number"], "boolean"],
  EPDF_UnlockOwnerPermissions: [["number", "string"], "boolean"],
  EPDFAction_CreateGoTo: [["number", "number"], "number"],
  EPDFAction_CreateGoToNamed: [["number", "string"], "number"],
  EPDFAction_CreateLaunch: [["number", "number"], "number"],
  EPDFAction_CreateRemoteGoToByName: [["number", "number", "number"], "number"],
  EPDFAction_CreateRemoteGoToDest: [["number", "number", "number"], "number"],
  EPDFAction_CreateURI: [["number", "string"], "number"],
  EPDFAnnot_ApplyRedaction: [["number", "number"], "boolean"],
  EPDFAnnot_ClearBorderEffect: [["number"], "boolean"],
  EPDFAnnot_ClearColor: [["number", "number"], "boolean"],
  EPDFAnnot_ClearMKColor: [["number", "number"], "boolean"],
  EPDFAnnot_ClearRectangleDifferences: [["number"], "boolean"],
  EPDFAnnot_ExportAppearanceAsDocument: [["number"], "number"],
  EPDFAnnot_ExportMultipleAppearancesAsDocument: [["number", "number"], "number"],
  EPDFAnnot_Flatten: [["number", "number"], "boolean"],
  EPDFAnnot_GenerateAppearance: [["number"], "boolean"],
  EPDFAnnot_GenerateAppearanceWithBlend: [["number", "number"], "boolean"],
  EPDFAnnot_GenerateFormFieldAP: [["number"], "boolean"],
  EPDFAnnot_GetAPMatrix: [["number", "number", "number"], "boolean"],
  EPDFAnnot_GetAvailableAppearanceModes: [["number"], "number"],
  EPDFAnnot_GetBlendMode: [["number"], "number"],
  EPDFAnnot_GetBorderDashPattern: [["number", "number", "number"], "boolean"],
  EPDFAnnot_GetBorderDashPatternCount: [["number"], "number"],
  EPDFAnnot_GetBorderEffect: [["number", "number"], "boolean"],
  EPDFAnnot_GetBorderStyle: [["number", "number"], "number"],
  EPDFAnnot_GetButtonExportValue: [["number", "number", "number"], "number"],
  EPDFAnnot_GetCalloutLine: [["number", "number", "number"], "number"],
  EPDFAnnot_GetCalloutLineCount: [["number"], "number"],
  EPDFAnnot_GetColor: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_GetDefaultAppearance: [["number", "number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_GetExtendedRotation: [["number", "number"], "boolean"],
  EPDFAnnot_GetFormFieldObjectNumber: [["number", "number"], "number"],
  EPDFAnnot_GetFormFieldRawValue: [["number", "number", "number", "number"], "number"],
  EPDFAnnot_GetIntent: [["number", "number", "number"], "number"],
  EPDFAnnot_GetLineEndings: [["number", "number", "number"], "boolean"],
  EPDFAnnot_GetMKColor: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_GetName: [["number"], "number"],
  EPDFAnnot_GetObjectNumber: [["number"], "number"],
  EPDFAnnot_GetOpacity: [["number", "number"], "boolean"],
  EPDFAnnot_GetOverlayText: [["number", "number", "number"], "number"],
  EPDFAnnot_GetOverlayTextRepeat: [["number"], "boolean"],
  EPDFAnnot_GetRect: [["number", "number"], "boolean"],
  EPDFAnnot_GetRectangleDifferences: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_GetReplyType: [["number"], "number"],
  EPDFAnnot_GetRichContent: [["number", "number", "number"], "number"],
  EPDFAnnot_GetRotate: [["number", "number"], "boolean"],
  EPDFAnnot_GetTextAlignment: [["number"], "number"],
  EPDFAnnot_GetUnrotatedRect: [["number", "number"], "boolean"],
  EPDFAnnot_GetVerticalAlignment: [["number"], "number"],
  EPDFAnnot_HasAppearanceStream: [["number", "number"], "boolean"],
  EPDFAnnot_SetAction: [["number", "number"], "boolean"],
  EPDFAnnot_SetAPMatrix: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetAppearanceFromPage: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetBorderDashPattern: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetBorderEffect: [["number", "number"], "boolean"],
  EPDFAnnot_SetBorderStyle: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetCalloutLine: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetColor: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_SetDefaultAppearance: [["number", "number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_SetExtendedRotation: [["number", "number"], "boolean"],
  EPDFAnnot_SetFormFieldName: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetFormFieldOptions: [["number", "number", "number", "number"], "boolean"],
  EPDFAnnot_SetFormFieldValue: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetIntent: [["number", "string"], "boolean"],
  EPDFAnnot_SetLine: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetLineEndings: [["number", "number", "number"], "boolean"],
  EPDFAnnot_SetLinkedAnnot: [["number", "string", "number"], "boolean"],
  EPDFAnnot_SetMKColor: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_SetName: [["number", "number"], "boolean"],
  EPDFAnnot_SetNumberValue: [["number", "string", "number"], "boolean"],
  EPDFAnnot_SetOpacity: [["number", "number"], "boolean"],
  EPDFAnnot_SetOverlayText: [["number", "number"], "boolean"],
  EPDFAnnot_SetOverlayTextRepeat: [["number", "boolean"], "boolean"],
  EPDFAnnot_SetRectangleDifferences: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFAnnot_SetReplyType: [["number", "number"], "boolean"],
  EPDFAnnot_SetRotate: [["number", "number"], "boolean"],
  EPDFAnnot_SetTextAlignment: [["number", "number"], "boolean"],
  EPDFAnnot_SetUnrotatedRect: [["number", "number"], "boolean"],
  EPDFAnnot_SetVerticalAlignment: [["number", "number"], "boolean"],
  EPDFAnnot_SetVertices: [["number", "number", "number"], "boolean"],
  EPDFAnnot_ShareFormField: [["number", "number", "number"], "boolean"],
  EPDFAnnot_UpdateAppearanceToRect: [["number", "number"], "boolean"],
  EPDFAttachment_GetDescription: [["number", "number", "number"], "number"],
  EPDFAttachment_GetIntegerValue: [["number", "string", "number"], "boolean"],
  EPDFAttachment_SetDescription: [["number", "number"], "boolean"],
  EPDFAttachment_SetSubtype: [["number", "string"], "boolean"],
  EPDFBookmark_AppendChild: [["number", "number", "number"], "number"],
  EPDFBookmark_Clear: [["number"], "boolean"],
  EPDFBookmark_ClearTarget: [["number"], "boolean"],
  EPDFBookmark_Create: [["number", "number"], "number"],
  EPDFBookmark_Delete: [["number", "number"], "boolean"],
  EPDFBookmark_InsertAfter: [["number", "number", "number", "number"], "number"],
  EPDFBookmark_SetAction: [["number", "number", "number"], "boolean"],
  EPDFBookmark_SetDest: [["number", "number", "number"], "boolean"],
  EPDFBookmark_SetTitle: [["number", "number"], "boolean"],
  EPDFCatalog_GetLanguage: [["number", "number", "number"], "number"],
  EPDFDest_CreateRemoteView: [["number", "number", "number", "number", "number"], "number"],
  EPDFDest_CreateRemoteXYZ: [["number", "number", "boolean", "number", "boolean", "number", "boolean", "number"], "number"],
  EPDFDest_CreateView: [["number", "number", "number", "number"], "number"],
  EPDFDest_CreateXYZ: [["number", "boolean", "number", "boolean", "number", "boolean", "number"], "number"],
  EPDFDoc_GetPageObjectNumberByIndex: [["number", "number"], "number"],
  EPDFDoc_LoadPageByObjectNumber: [["number", "number"], "number"],
  EPDFImageObj_SetJpeg: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFImageObj_SetPng: [["number", "number", "number", "number", "number"], "boolean"],
  EPDFNamedDest_Remove: [["number", "string"], "boolean"],
  EPDFNamedDest_SetDest: [["number", "string", "number"], "boolean"],
  EPDFPage_ApplyRedactions: [["number"], "boolean"],
  EPDFPage_CreateAnnot: [["number", "number"], "number"],
  EPDFPage_CreateFormField: [["number", "number", "number", "number"], "number"],
  EPDFPage_GetAnnotByName: [["number", "number"], "number"],
  EPDFPage_GetAnnotByObjectNumber: [["number", "number"], "number"],
  EPDFPage_GetAnnotCountRaw: [["number", "number"], "number"],
  EPDFPage_GetAnnotRaw: [["number", "number", "number"], "number"],
  EPDFPage_GetObjectNumber: [["number"], "number"],
  EPDFPage_MoveAnnots: [["number", "number", "number", "number"], "boolean"],
  EPDFPage_RemoveAnnot: [["number", "number"], "boolean"],
  EPDFPage_RemoveAnnotByName: [["number", "number"], "boolean"],
  EPDFPage_RemoveAnnotByObjectNumber: [["number", "number"], "boolean"],
  EPDFPage_RemoveAnnotRaw: [["number", "number", "number"], "boolean"],
  EPDFText_RedactInQuads: [["number", "number", "number", "boolean", "boolean"], "boolean"],
  EPDFText_RedactInRect: [["number", "number", "boolean", "boolean"], "boolean"],
  FORM_CanRedo: [["number", "number"], "boolean"],
  FORM_CanUndo: [["number", "number"], "boolean"],
  FORM_DoDocumentAAction: [["number", "number"], null],
  FORM_DoDocumentJSAction: [["number"], null],
  FORM_DoDocumentOpenAction: [["number"], null],
  FORM_DoPageAAction: [["number", "number", "number"], null],
  FORM_ForceToKillFocus: [["number"], "boolean"],
  FORM_GetFocusedAnnot: [["number", "number", "number"], "boolean"],
  FORM_GetFocusedText: [["number", "number", "number", "number"], "number"],
  FORM_GetSelectedText: [["number", "number", "number", "number"], "number"],
  FORM_IsIndexSelected: [["number", "number", "number"], "boolean"],
  FORM_OnAfterLoadPage: [["number", "number"], null],
  FORM_OnBeforeClosePage: [["number", "number"], null],
  FORM_OnChar: [["number", "number", "number", "number"], "boolean"],
  FORM_OnFocus: [["number", "number", "number", "number", "number"], "boolean"],
  FORM_OnKeyDown: [["number", "number", "number", "number"], "boolean"],
  FORM_OnKeyUp: [["number", "number", "number", "number"], "boolean"],
  FORM_OnLButtonDoubleClick: [["number", "number", "number", "number", "number"], "boolean"],
  FORM_OnLButtonDown: [["number", "number", "number", "number", "number"], "boolean"],
  FORM_OnLButtonUp: [["number", "number", "number", "number", "number"], "boolean"],
  FORM_OnMouseMove: [["number", "number", "number", "number", "number"], "boolean"],
  FORM_OnMouseWheel: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FORM_OnRButtonDown: [["number", "number", "number", "number", "number"], "boolean"],
  FORM_OnRButtonUp: [["number", "number", "number", "number", "number"], "boolean"],
  FORM_Redo: [["number", "number"], "boolean"],
  FORM_ReplaceAndKeepSelection: [["number", "number", "number"], null],
  FORM_ReplaceSelection: [["number", "number", "number"], null],
  FORM_SelectAllText: [["number", "number"], "boolean"],
  FORM_SetFocusedAnnot: [["number", "number"], "boolean"],
  FORM_SetIndexSelected: [["number", "number", "number", "boolean"], "boolean"],
  FORM_Undo: [["number", "number"], "boolean"],
  FPDF_AddInstalledFont: [["number", "number", "number"], null],
  FPDF_CloseDocument: [["number"], null],
  FPDF_ClosePage: [["number"], null],
  FPDF_CloseXObject: [["number"], null],
  FPDF_CopyViewerPreferences: [["number", "number"], "boolean"],
  FPDF_CountNamedDests: [["number"], "number"],
  FPDF_CreateClipPath: [["number", "number", "number", "number"], "number"],
  FPDF_CreateNewDocument: [[], "number"],
  FPDF_DestroyClipPath: [["number"], null],
  FPDF_DestroyLibrary: [[], null],
  FPDF_DeviceToPage: [["number", "number", "number", "number", "number", "number", "number", "number", "number", "number"], "boolean"],
  FPDF_DocumentHasValidCrossReferenceTable: [["number"], "boolean"],
  FPDF_FFLDraw: [["number", "number", "number", "number", "number", "number", "number", "number", "number"], null],
  FPDF_FreeDefaultSystemFontInfo: [["number"], null],
  FPDF_GetDefaultSystemFontInfo: [[], "number"],
  FPDF_GetDefaultTTFMap: [[], "number"],
  FPDF_GetDefaultTTFMapCount: [[], "number"],
  FPDF_GetDefaultTTFMapEntry: [["number"], "number"],
  FPDF_GetDocPermissions: [["number"], "number"],
  FPDF_GetDocUserPermissions: [["number"], "number"],
  FPDF_GetFileIdentifier: [["number", "number", "number", "number"], "number"],
  FPDF_GetFileVersion: [["number", "number"], "boolean"],
  FPDF_GetFormType: [["number"], "number"],
  FPDF_GetLastError: [[], "number"],
  FPDF_GetMetaText: [["number", "string", "number", "number"], "number"],
  FPDF_GetNamedDest: [["number", "number", "number", "number"], "number"],
  FPDF_GetNamedDestByName: [["number", "string"], "number"],
  FPDF_GetPageAAction: [["number", "number"], "number"],
  FPDF_GetPageBoundingBox: [["number", "number"], "boolean"],
  FPDF_GetPageCount: [["number"], "number"],
  FPDF_GetPageHeight: [["number"], "number"],
  FPDF_GetPageHeightF: [["number"], "number"],
  FPDF_GetPageLabel: [["number", "number", "number", "number"], "number"],
  FPDF_GetPageSizeByIndex: [["number", "number", "number", "number"], "number"],
  FPDF_GetPageSizeByIndexF: [["number", "number", "number"], "boolean"],
  FPDF_GetPageWidth: [["number"], "number"],
  FPDF_GetPageWidthF: [["number"], "number"],
  FPDF_GetSecurityHandlerRevision: [["number"], "number"],
  FPDF_GetSignatureCount: [["number"], "number"],
  FPDF_GetSignatureObject: [["number", "number"], "number"],
  FPDF_GetTrailerEnds: [["number", "number", "number"], "number"],
  FPDF_GetXFAPacketContent: [["number", "number", "number", "number", "number"], "boolean"],
  FPDF_GetXFAPacketCount: [["number"], "number"],
  FPDF_GetXFAPacketName: [["number", "number", "number", "number"], "number"],
  FPDF_ImportNPagesToOne: [["number", "number", "number", "number", "number"], "number"],
  FPDF_ImportPages: [["number", "number", "string", "number"], "boolean"],
  FPDF_ImportPagesByIndex: [["number", "number", "number", "number", "number"], "boolean"],
  FPDF_InitLibrary: [[], null],
  FPDF_InitLibraryWithConfig: [["number"], null],
  FPDF_LoadCustomDocument: [["number", "string"], "number"],
  FPDF_LoadDocument: [["number", "string"], "number"],
  FPDF_LoadMemDocument: [["number", "number", "string"], "number"],
  FPDF_LoadMemDocument64: [["number", "number", "string"], "number"],
  FPDF_LoadPage: [["number", "number"], "number"],
  FPDF_LoadXFA: [["number"], "boolean"],
  FPDF_MovePages: [["number", "number", "number", "number"], "boolean"],
  FPDF_NewFormObjectFromXObject: [["number"], "number"],
  FPDF_NewXObjectFromPage: [["number", "number", "number"], "number"],
  FPDF_PageToDevice: [["number", "number", "number", "number", "number", "number", "number", "number", "number", "number"], "boolean"],
  FPDF_RemoveFormFieldHighlight: [["number"], null],
  FPDF_RenderPage_Close: [["number"], null],
  FPDF_RenderPage_Continue: [["number", "number"], "number"],
  FPDF_RenderPageBitmap: [["number", "number", "number", "number", "number", "number", "number", "number"], null],
  FPDF_RenderPageBitmap_Start: [["number", "number", "number", "number", "number", "number", "number", "number", "number"], "number"],
  FPDF_RenderPageBitmapWithColorScheme_Start: [["number", "number", "number", "number", "number", "number", "number", "number", "number", "number"], "number"],
  FPDF_RenderPageBitmapWithMatrix: [["number", "number", "number", "number", "number"], null],
  FPDF_SaveAsCopy: [["number", "number", "number"], "boolean"],
  FPDF_SaveWithVersion: [["number", "number", "number", "number"], "boolean"],
  FPDF_SetFormFieldHighlightAlpha: [["number", "number"], null],
  FPDF_SetFormFieldHighlightColor: [["number", "number", "number"], null],
  FPDF_SetSandBoxPolicy: [["number", "boolean"], null],
  FPDF_SetSystemFontInfo: [["number"], null],
  FPDF_StructElement_Attr_CountChildren: [["number"], "number"],
  FPDF_StructElement_Attr_GetBlobValue: [["number", "number", "number", "number"], "boolean"],
  FPDF_StructElement_Attr_GetBooleanValue: [["number", "number"], "boolean"],
  FPDF_StructElement_Attr_GetChildAtIndex: [["number", "number"], "number"],
  FPDF_StructElement_Attr_GetCount: [["number"], "number"],
  FPDF_StructElement_Attr_GetName: [["number", "number", "number", "number", "number"], "boolean"],
  FPDF_StructElement_Attr_GetNumberValue: [["number", "number"], "boolean"],
  FPDF_StructElement_Attr_GetStringValue: [["number", "number", "number", "number"], "boolean"],
  FPDF_StructElement_Attr_GetType: [["number"], "number"],
  FPDF_StructElement_Attr_GetValue: [["number", "string"], "number"],
  FPDF_StructElement_CountChildren: [["number"], "number"],
  FPDF_StructElement_GetActualText: [["number", "number", "number"], "number"],
  FPDF_StructElement_GetAltText: [["number", "number", "number"], "number"],
  FPDF_StructElement_GetAttributeAtIndex: [["number", "number"], "number"],
  FPDF_StructElement_GetAttributeCount: [["number"], "number"],
  FPDF_StructElement_GetChildAtIndex: [["number", "number"], "number"],
  FPDF_StructElement_GetChildMarkedContentID: [["number", "number"], "number"],
  FPDF_StructElement_GetID: [["number", "number", "number"], "number"],
  FPDF_StructElement_GetLang: [["number", "number", "number"], "number"],
  FPDF_StructElement_GetMarkedContentID: [["number"], "number"],
  FPDF_StructElement_GetMarkedContentIdAtIndex: [["number", "number"], "number"],
  FPDF_StructElement_GetMarkedContentIdCount: [["number"], "number"],
  FPDF_StructElement_GetObjType: [["number", "number", "number"], "number"],
  FPDF_StructElement_GetParent: [["number"], "number"],
  FPDF_StructElement_GetStringAttribute: [["number", "string", "number", "number"], "number"],
  FPDF_StructElement_GetTitle: [["number", "number", "number"], "number"],
  FPDF_StructElement_GetType: [["number", "number", "number"], "number"],
  FPDF_StructTree_Close: [["number"], null],
  FPDF_StructTree_CountChildren: [["number"], "number"],
  FPDF_StructTree_GetChildAtIndex: [["number", "number"], "number"],
  FPDF_StructTree_GetForPage: [["number"], "number"],
  FPDF_VIEWERREF_GetDuplex: [["number"], "number"],
  FPDF_VIEWERREF_GetName: [["number", "string", "number", "number"], "number"],
  FPDF_VIEWERREF_GetNumCopies: [["number"], "number"],
  FPDF_VIEWERREF_GetPrintPageRange: [["number"], "number"],
  FPDF_VIEWERREF_GetPrintPageRangeCount: [["number"], "number"],
  FPDF_VIEWERREF_GetPrintPageRangeElement: [["number", "number"], "number"],
  FPDF_VIEWERREF_GetPrintScaling: [["number"], "boolean"],
  FPDFAction_GetDest: [["number", "number"], "number"],
  FPDFAction_GetFilePath: [["number", "number", "number"], "number"],
  FPDFAction_GetType: [["number"], "number"],
  FPDFAction_GetURIPath: [["number", "number", "number", "number"], "number"],
  FPDFAnnot_AddFileAttachment: [["number", "number"], "number"],
  FPDFAnnot_AddInkStroke: [["number", "number", "number"], "number"],
  FPDFAnnot_AppendAttachmentPoints: [["number", "number"], "boolean"],
  FPDFAnnot_AppendObject: [["number", "number"], "boolean"],
  FPDFAnnot_CountAttachmentPoints: [["number"], "number"],
  FPDFAnnot_GetAP: [["number", "number", "number", "number"], "number"],
  FPDFAnnot_GetAttachmentPoints: [["number", "number", "number"], "boolean"],
  FPDFAnnot_GetBorder: [["number", "number", "number", "number"], "boolean"],
  FPDFAnnot_GetColor: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFAnnot_GetFileAttachment: [["number"], "number"],
  FPDFAnnot_GetFlags: [["number"], "number"],
  FPDFAnnot_GetFocusableSubtypes: [["number", "number", "number"], "boolean"],
  FPDFAnnot_GetFocusableSubtypesCount: [["number"], "number"],
  FPDFAnnot_GetFontColor: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFAnnot_GetFontSize: [["number", "number", "number"], "boolean"],
  FPDFAnnot_GetFormAdditionalActionJavaScript: [["number", "number", "number", "number", "number"], "number"],
  FPDFAnnot_GetFormControlCount: [["number", "number"], "number"],
  FPDFAnnot_GetFormControlIndex: [["number", "number"], "number"],
  FPDFAnnot_GetFormFieldAlternateName: [["number", "number", "number", "number"], "number"],
  FPDFAnnot_GetFormFieldAtPoint: [["number", "number", "number"], "number"],
  FPDFAnnot_GetFormFieldExportValue: [["number", "number", "number", "number"], "number"],
  FPDFAnnot_GetFormFieldFlags: [["number", "number"], "number"],
  FPDFAnnot_GetFormFieldName: [["number", "number", "number", "number"], "number"],
  FPDFAnnot_GetFormFieldType: [["number", "number"], "number"],
  FPDFAnnot_GetFormFieldValue: [["number", "number", "number", "number"], "number"],
  FPDFAnnot_GetInkListCount: [["number"], "number"],
  FPDFAnnot_GetInkListPath: [["number", "number", "number", "number"], "number"],
  FPDFAnnot_GetLine: [["number", "number", "number"], "boolean"],
  FPDFAnnot_GetLink: [["number"], "number"],
  FPDFAnnot_GetLinkedAnnot: [["number", "string"], "number"],
  FPDFAnnot_GetNumberValue: [["number", "string", "number"], "boolean"],
  FPDFAnnot_GetObject: [["number", "number"], "number"],
  FPDFAnnot_GetObjectCount: [["number"], "number"],
  FPDFAnnot_GetOptionCount: [["number", "number"], "number"],
  FPDFAnnot_GetOptionLabel: [["number", "number", "number", "number", "number"], "number"],
  FPDFAnnot_GetRect: [["number", "number"], "boolean"],
  FPDFAnnot_GetStringValue: [["number", "string", "number", "number"], "number"],
  FPDFAnnot_GetSubtype: [["number"], "number"],
  FPDFAnnot_GetValueType: [["number", "string"], "number"],
  FPDFAnnot_GetVertices: [["number", "number", "number"], "number"],
  FPDFAnnot_HasAttachmentPoints: [["number"], "boolean"],
  FPDFAnnot_HasKey: [["number", "string"], "boolean"],
  FPDFAnnot_IsChecked: [["number", "number"], "boolean"],
  FPDFAnnot_IsObjectSupportedSubtype: [["number"], "boolean"],
  FPDFAnnot_IsOptionSelected: [["number", "number", "number"], "boolean"],
  FPDFAnnot_IsSupportedSubtype: [["number"], "boolean"],
  FPDFAnnot_RemoveInkList: [["number"], "boolean"],
  FPDFAnnot_RemoveObject: [["number", "number"], "boolean"],
  FPDFAnnot_SetAP: [["number", "number", "number"], "boolean"],
  FPDFAnnot_SetAttachmentPoints: [["number", "number", "number"], "boolean"],
  FPDFAnnot_SetBorder: [["number", "number", "number", "number"], "boolean"],
  FPDFAnnot_SetColor: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFAnnot_SetFlags: [["number", "number"], "boolean"],
  FPDFAnnot_SetFocusableSubtypes: [["number", "number", "number"], "boolean"],
  FPDFAnnot_SetFontColor: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFAnnot_SetFormFieldFlags: [["number", "number", "number"], "boolean"],
  FPDFAnnot_SetRect: [["number", "number"], "boolean"],
  FPDFAnnot_SetStringValue: [["number", "string", "number"], "boolean"],
  FPDFAnnot_SetURI: [["number", "number"], "boolean"],
  FPDFAnnot_UpdateObject: [["number", "number"], "boolean"],
  FPDFAttachment_GetFile: [["number", "number", "number", "number"], "boolean"],
  FPDFAttachment_GetName: [["number", "number", "number"], "number"],
  FPDFAttachment_GetStringValue: [["number", "string", "number", "number"], "number"],
  FPDFAttachment_GetSubtype: [["number", "number", "number"], "number"],
  FPDFAttachment_GetValueType: [["number", "string"], "number"],
  FPDFAttachment_HasKey: [["number", "string"], "boolean"],
  FPDFAttachment_SetFile: [["number", "number", "number", "number"], "boolean"],
  FPDFAttachment_SetStringValue: [["number", "string", "number"], "boolean"],
  FPDFAvail_Create: [["number", "number"], "number"],
  FPDFAvail_Destroy: [["number"], null],
  FPDFAvail_GetDocument: [["number", "string"], "number"],
  FPDFAvail_GetFirstPageNum: [["number"], "number"],
  FPDFAvail_IsDocAvail: [["number", "number"], "number"],
  FPDFAvail_IsFormAvail: [["number", "number"], "number"],
  FPDFAvail_IsLinearized: [["number"], "number"],
  FPDFAvail_IsPageAvail: [["number", "number", "number"], "number"],
  FPDFBitmap_Create: [["number", "number", "number"], "number"],
  FPDFBitmap_CreateEx: [["number", "number", "number", "number", "number"], "number"],
  FPDFBitmap_Destroy: [["number"], null],
  FPDFBitmap_FillRect: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFBitmap_GetBuffer: [["number"], "number"],
  FPDFBitmap_GetFormat: [["number"], "number"],
  FPDFBitmap_GetHeight: [["number"], "number"],
  FPDFBitmap_GetStride: [["number"], "number"],
  FPDFBitmap_GetWidth: [["number"], "number"],
  FPDFBookmark_Find: [["number", "number"], "number"],
  FPDFBookmark_GetAction: [["number"], "number"],
  FPDFBookmark_GetCount: [["number"], "number"],
  FPDFBookmark_GetDest: [["number", "number"], "number"],
  FPDFBookmark_GetFirstChild: [["number", "number"], "number"],
  FPDFBookmark_GetNextSibling: [["number", "number"], "number"],
  FPDFBookmark_GetTitle: [["number", "number", "number"], "number"],
  FPDFCatalog_GetLanguage: [["number", "number", "number"], "number"],
  FPDFCatalog_IsTagged: [["number"], "boolean"],
  FPDFCatalog_SetLanguage: [["number", "number"], "boolean"],
  FPDFClipPath_CountPaths: [["number"], "number"],
  FPDFClipPath_CountPathSegments: [["number", "number"], "number"],
  FPDFClipPath_GetPathSegment: [["number", "number", "number"], "number"],
  FPDFDest_GetDestPageIndex: [["number", "number"], "number"],
  FPDFDest_GetLocationInPage: [["number", "number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFDest_GetView: [["number", "number", "number"], "number"],
  FPDFDoc_AddAttachment: [["number", "number"], "number"],
  FPDFDoc_CloseJavaScriptAction: [["number"], null],
  FPDFDoc_DeleteAttachment: [["number", "number"], "boolean"],
  FPDFDOC_ExitFormFillEnvironment: [["number"], null],
  FPDFDoc_GetAttachment: [["number", "number"], "number"],
  FPDFDoc_GetAttachmentCount: [["number"], "number"],
  FPDFDoc_GetJavaScriptAction: [["number", "number"], "number"],
  FPDFDoc_GetJavaScriptActionCount: [["number"], "number"],
  FPDFDoc_GetPageMode: [["number"], "number"],
  FPDFDOC_InitFormFillEnvironment: [["number", "number"], "number"],
  FPDFFont_Close: [["number"], null],
  FPDFFont_GetAscent: [["number", "number", "number"], "boolean"],
  FPDFFont_GetBaseFontName: [["number", "number", "number"], "number"],
  FPDFFont_GetDescent: [["number", "number", "number"], "boolean"],
  FPDFFont_GetFamilyName: [["number", "number", "number"], "number"],
  FPDFFont_GetFlags: [["number"], "number"],
  FPDFFont_GetFontData: [["number", "number", "number", "number"], "boolean"],
  FPDFFont_GetGlyphPath: [["number", "number", "number"], "number"],
  FPDFFont_GetGlyphWidth: [["number", "number", "number", "number"], "boolean"],
  FPDFFont_GetIsEmbedded: [["number"], "number"],
  FPDFFont_GetItalicAngle: [["number", "number"], "boolean"],
  FPDFFont_GetWeight: [["number"], "number"],
  FPDFFormObj_CountObjects: [["number"], "number"],
  FPDFFormObj_GetObject: [["number", "number"], "number"],
  FPDFFormObj_RemoveObject: [["number", "number"], "boolean"],
  FPDFGlyphPath_CountGlyphSegments: [["number"], "number"],
  FPDFGlyphPath_GetGlyphPathSegment: [["number", "number"], "number"],
  FPDFImageObj_GetBitmap: [["number"], "number"],
  FPDFImageObj_GetIccProfileDataDecoded: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFImageObj_GetImageDataDecoded: [["number", "number", "number"], "number"],
  FPDFImageObj_GetImageDataRaw: [["number", "number", "number"], "number"],
  FPDFImageObj_GetImageFilter: [["number", "number", "number", "number"], "number"],
  FPDFImageObj_GetImageFilterCount: [["number"], "number"],
  FPDFImageObj_GetImageMetadata: [["number", "number", "number"], "boolean"],
  FPDFImageObj_GetImagePixelSize: [["number", "number", "number"], "boolean"],
  FPDFImageObj_GetRenderedBitmap: [["number", "number", "number"], "number"],
  FPDFImageObj_LoadJpegFile: [["number", "number", "number", "number"], "boolean"],
  FPDFImageObj_LoadJpegFileInline: [["number", "number", "number", "number"], "boolean"],
  FPDFImageObj_SetBitmap: [["number", "number", "number", "number"], "boolean"],
  FPDFImageObj_SetMatrix: [["number", "number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFJavaScriptAction_GetName: [["number", "number", "number"], "number"],
  FPDFJavaScriptAction_GetScript: [["number", "number", "number"], "number"],
  FPDFLink_CloseWebLinks: [["number"], null],
  FPDFLink_CountQuadPoints: [["number"], "number"],
  FPDFLink_CountRects: [["number", "number"], "number"],
  FPDFLink_CountWebLinks: [["number"], "number"],
  FPDFLink_Enumerate: [["number", "number", "number"], "boolean"],
  FPDFLink_GetAction: [["number"], "number"],
  FPDFLink_GetAnnot: [["number", "number"], "number"],
  FPDFLink_GetAnnotRect: [["number", "number"], "boolean"],
  FPDFLink_GetDest: [["number", "number"], "number"],
  FPDFLink_GetLinkAtPoint: [["number", "number", "number"], "number"],
  FPDFLink_GetLinkZOrderAtPoint: [["number", "number", "number"], "number"],
  FPDFLink_GetQuadPoints: [["number", "number", "number"], "boolean"],
  FPDFLink_GetRect: [["number", "number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFLink_GetTextRange: [["number", "number", "number", "number"], "boolean"],
  FPDFLink_GetURL: [["number", "number", "number", "number"], "number"],
  FPDFLink_LoadWebLinks: [["number"], "number"],
  FPDFPage_CloseAnnot: [["number"], null],
  FPDFPage_CountObjects: [["number"], "number"],
  FPDFPage_CreateAnnot: [["number", "number"], "number"],
  FPDFPage_Delete: [["number", "number"], null],
  FPDFPage_Flatten: [["number", "number"], "number"],
  FPDFPage_FormFieldZOrderAtPoint: [["number", "number", "number", "number"], "number"],
  FPDFPage_GenerateContent: [["number"], "boolean"],
  FPDFPage_GetAnnot: [["number", "number"], "number"],
  FPDFPage_GetAnnotCount: [["number"], "number"],
  FPDFPage_GetAnnotIndex: [["number", "number"], "number"],
  FPDFPage_GetArtBox: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPage_GetBleedBox: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPage_GetCropBox: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPage_GetDecodedThumbnailData: [["number", "number", "number"], "number"],
  FPDFPage_GetMediaBox: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPage_GetObject: [["number", "number"], "number"],
  FPDFPage_GetRawThumbnailData: [["number", "number", "number"], "number"],
  FPDFPage_GetRotation: [["number"], "number"],
  FPDFPage_GetThumbnailAsBitmap: [["number"], "number"],
  FPDFPage_GetTrimBox: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPage_HasFormFieldAtPoint: [["number", "number", "number", "number"], "number"],
  FPDFPage_HasTransparency: [["number"], "boolean"],
  FPDFPage_InsertClipPath: [["number", "number"], null],
  FPDFPage_InsertObject: [["number", "number"], null],
  FPDFPage_InsertObjectAtIndex: [["number", "number", "number"], "boolean"],
  FPDFPage_New: [["number", "number", "number", "number"], "number"],
  FPDFPage_RemoveAnnot: [["number", "number"], "boolean"],
  FPDFPage_RemoveObject: [["number", "number"], "boolean"],
  FPDFPage_SetArtBox: [["number", "number", "number", "number", "number"], null],
  FPDFPage_SetBleedBox: [["number", "number", "number", "number", "number"], null],
  FPDFPage_SetCropBox: [["number", "number", "number", "number", "number"], null],
  FPDFPage_SetMediaBox: [["number", "number", "number", "number", "number"], null],
  FPDFPage_SetRotation: [["number", "number"], null],
  FPDFPage_SetTrimBox: [["number", "number", "number", "number", "number"], null],
  FPDFPage_TransformAnnots: [["number", "number", "number", "number", "number", "number", "number"], null],
  FPDFPage_TransFormWithClip: [["number", "number", "number"], "boolean"],
  FPDFPageObj_AddMark: [["number", "string"], "number"],
  FPDFPageObj_CountMarks: [["number"], "number"],
  FPDFPageObj_CreateNewPath: [["number", "number"], "number"],
  FPDFPageObj_CreateNewRect: [["number", "number", "number", "number"], "number"],
  FPDFPageObj_CreateTextObj: [["number", "number", "number"], "number"],
  FPDFPageObj_Destroy: [["number"], null],
  FPDFPageObj_GetBounds: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPageObj_GetClipPath: [["number"], "number"],
  FPDFPageObj_GetDashArray: [["number", "number", "number"], "boolean"],
  FPDFPageObj_GetDashCount: [["number"], "number"],
  FPDFPageObj_GetDashPhase: [["number", "number"], "boolean"],
  FPDFPageObj_GetFillColor: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPageObj_GetIsActive: [["number", "number"], "boolean"],
  FPDFPageObj_GetLineCap: [["number"], "number"],
  FPDFPageObj_GetLineJoin: [["number"], "number"],
  FPDFPageObj_GetMark: [["number", "number"], "number"],
  FPDFPageObj_GetMarkedContentID: [["number"], "number"],
  FPDFPageObj_GetMatrix: [["number", "number"], "boolean"],
  FPDFPageObj_GetRotatedBounds: [["number", "number"], "boolean"],
  FPDFPageObj_GetStrokeColor: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPageObj_GetStrokeWidth: [["number", "number"], "boolean"],
  FPDFPageObj_GetType: [["number"], "number"],
  FPDFPageObj_HasTransparency: [["number"], "boolean"],
  FPDFPageObj_NewImageObj: [["number"], "number"],
  FPDFPageObj_NewTextObj: [["number", "string", "number"], "number"],
  FPDFPageObj_RemoveMark: [["number", "number"], "boolean"],
  FPDFPageObj_SetBlendMode: [["number", "string"], null],
  FPDFPageObj_SetDashArray: [["number", "number", "number", "number"], "boolean"],
  FPDFPageObj_SetDashPhase: [["number", "number"], "boolean"],
  FPDFPageObj_SetFillColor: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPageObj_SetIsActive: [["number", "boolean"], "boolean"],
  FPDFPageObj_SetLineCap: [["number", "number"], "boolean"],
  FPDFPageObj_SetLineJoin: [["number", "number"], "boolean"],
  FPDFPageObj_SetMatrix: [["number", "number"], "boolean"],
  FPDFPageObj_SetStrokeColor: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPageObj_SetStrokeWidth: [["number", "number"], "boolean"],
  FPDFPageObj_Transform: [["number", "number", "number", "number", "number", "number", "number"], null],
  FPDFPageObj_TransformClipPath: [["number", "number", "number", "number", "number", "number", "number"], null],
  FPDFPageObj_TransformF: [["number", "number"], "boolean"],
  FPDFPageObjMark_CountParams: [["number"], "number"],
  FPDFPageObjMark_GetName: [["number", "number", "number", "number"], "boolean"],
  FPDFPageObjMark_GetParamBlobValue: [["number", "string", "number", "number", "number"], "boolean"],
  FPDFPageObjMark_GetParamFloatValue: [["number", "string", "number"], "boolean"],
  FPDFPageObjMark_GetParamIntValue: [["number", "string", "number"], "boolean"],
  FPDFPageObjMark_GetParamKey: [["number", "number", "number", "number", "number"], "boolean"],
  FPDFPageObjMark_GetParamStringValue: [["number", "string", "number", "number", "number"], "boolean"],
  FPDFPageObjMark_GetParamValueType: [["number", "string"], "number"],
  FPDFPageObjMark_RemoveParam: [["number", "number", "string"], "boolean"],
  FPDFPageObjMark_SetBlobParam: [["number", "number", "number", "string", "number", "number"], "boolean"],
  FPDFPageObjMark_SetFloatParam: [["number", "number", "number", "string", "number"], "boolean"],
  FPDFPageObjMark_SetIntParam: [["number", "number", "number", "string", "number"], "boolean"],
  FPDFPageObjMark_SetStringParam: [["number", "number", "number", "string", "string"], "boolean"],
  FPDFPath_BezierTo: [["number", "number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFPath_Close: [["number"], "boolean"],
  FPDFPath_CountSegments: [["number"], "number"],
  FPDFPath_GetDrawMode: [["number", "number", "number"], "boolean"],
  FPDFPath_GetPathSegment: [["number", "number"], "number"],
  FPDFPath_LineTo: [["number", "number", "number"], "boolean"],
  FPDFPath_MoveTo: [["number", "number", "number"], "boolean"],
  FPDFPath_SetDrawMode: [["number", "number", "boolean"], "boolean"],
  FPDFPathSegment_GetClose: [["number"], "boolean"],
  FPDFPathSegment_GetPoint: [["number", "number", "number"], "boolean"],
  FPDFPathSegment_GetType: [["number"], "number"],
  FPDFSignatureObj_GetByteRange: [["number", "number", "number"], "number"],
  FPDFSignatureObj_GetContents: [["number", "number", "number"], "number"],
  FPDFSignatureObj_GetDocMDPPermission: [["number"], "number"],
  FPDFSignatureObj_GetReason: [["number", "number", "number"], "number"],
  FPDFSignatureObj_GetSubFilter: [["number", "number", "number"], "number"],
  FPDFSignatureObj_GetTime: [["number", "number", "number"], "number"],
  FPDFText_ClosePage: [["number"], null],
  FPDFText_CountChars: [["number"], "number"],
  FPDFText_CountRects: [["number", "number", "number"], "number"],
  FPDFText_FindClose: [["number"], null],
  FPDFText_FindNext: [["number"], "boolean"],
  FPDFText_FindPrev: [["number"], "boolean"],
  FPDFText_FindStart: [["number", "number", "number", "number"], "number"],
  FPDFText_GetBoundedText: [["number", "number", "number", "number", "number", "number", "number"], "number"],
  FPDFText_GetCharAngle: [["number", "number"], "number"],
  FPDFText_GetCharBox: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFText_GetCharIndexAtPos: [["number", "number", "number", "number", "number"], "number"],
  FPDFText_GetCharIndexFromTextIndex: [["number", "number"], "number"],
  FPDFText_GetCharOrigin: [["number", "number", "number", "number"], "boolean"],
  FPDFText_GetFillColor: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFText_GetFontInfo: [["number", "number", "number", "number", "number"], "number"],
  FPDFText_GetFontSize: [["number", "number"], "number"],
  FPDFText_GetFontWeight: [["number", "number"], "number"],
  FPDFText_GetLooseCharBox: [["number", "number", "number"], "boolean"],
  FPDFText_GetMatrix: [["number", "number", "number"], "boolean"],
  FPDFText_GetRect: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFText_GetSchCount: [["number"], "number"],
  FPDFText_GetSchResultIndex: [["number"], "number"],
  FPDFText_GetStrokeColor: [["number", "number", "number", "number", "number", "number"], "boolean"],
  FPDFText_GetText: [["number", "number", "number", "number"], "number"],
  FPDFText_GetTextIndexFromCharIndex: [["number", "number"], "number"],
  FPDFText_GetTextObject: [["number", "number"], "number"],
  FPDFText_GetUnicode: [["number", "number"], "number"],
  FPDFText_HasUnicodeMapError: [["number", "number"], "number"],
  FPDFText_IsGenerated: [["number", "number"], "number"],
  FPDFText_IsHyphen: [["number", "number"], "number"],
  FPDFText_LoadCidType2Font: [["number", "number", "number", "string", "number", "number"], "number"],
  FPDFText_LoadFont: [["number", "number", "number", "number", "boolean"], "number"],
  FPDFText_LoadPage: [["number"], "number"],
  FPDFText_LoadStandardFont: [["number", "string"], "number"],
  FPDFText_SetCharcodes: [["number", "number", "number"], "boolean"],
  FPDFText_SetText: [["number", "number"], "boolean"],
  FPDFTextObj_GetFont: [["number"], "number"],
  FPDFTextObj_GetFontSize: [["number", "number"], "boolean"],
  FPDFTextObj_GetRenderedBitmap: [["number", "number", "number", "number"], "number"],
  FPDFTextObj_GetText: [["number", "number", "number", "number"], "number"],
  FPDFTextObj_GetTextRenderMode: [["number"], "number"],
  FPDFTextObj_SetTextRenderMode: [["number", "number"], "boolean"],
  PDFiumExt_CloseFileWriter: [["number"], null],
  PDFiumExt_CloseFormFillInfo: [["number"], null],
  PDFiumExt_ExitFormFillEnvironment: [["number"], null],
  PDFiumExt_GetFileWriterData: [["number", "number", "number"], "number"],
  PDFiumExt_GetFileWriterSize: [["number"], "number"],
  PDFiumExt_Init: [[], null],
  PDFiumExt_InitFormFillEnvironment: [["number", "number"], "number"],
  PDFiumExt_OpenFileWriter: [[], "number"],
  PDFiumExt_OpenFormFillInfo: [[], "number"],
  PDFiumExt_SaveAsCopy: [["number", "number"], "number"]
};
async function createWrappedModule(pdfium) {
  const module = {
    pdfium
  };
  for (const key in functions) {
    const ident = key;
    const args = functions[ident][0];
    const ret = functions[ident][1];
    module[ident] = pdfium.cwrap(key, ret, args);
  }
  return module;
}
async function init(moduleOverrides) {
  const pdfium = await createPdfium(moduleOverrides);
  return createWrappedModule(pdfium);
}

// src/pdfium/runtime.ts
async function callbackSlot(pdf, args, callback) {
  const type = [1, 96, args, ...Array(args).fill(127), 1, 127];
  const binary = new Uint8Array([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    1,
    type.length,
    ...type,
    2,
    7,
    1,
    1,
    101,
    1,
    102,
    0,
    0,
    7,
    5,
    1,
    1,
    102,
    0,
    0
  ]);
  const result = await WebAssembly.instantiate(binary, { e: { f: callback } });
  return pdf.pdfium.addFunction(result.instance.exports.f);
}
async function createPdfiumRuntime(wasm, heapBudget) {
  if (typeof WebAssembly === "undefined")
    throw new EbookError("unsupported", "当前环境无法加载 PDFium WebAssembly");
  let api;
  try {
    if (wasm instanceof WebAssembly.Module) {
      api = await new Promise((resolve, reject) => {
        init({
          instantiateWasm(imports, receive) {
            WebAssembly.instantiate(wasm, imports).then((instance) => receive(instance, wasm)).catch(reject);
            return {};
          }
        }).then(resolve, reject);
      });
    } else
      api = await init(
        typeof wasm === "string" ? { locateFile: () => wasm } : {
          wasmBinary: wasm.byteOffset === 0 && wasm.byteLength === wasm.buffer.byteLength ? wasm.buffer : wasm.slice().buffer
        }
      );
  } catch (e) {
    throw new EbookError("unsupported", "PDFium 加载失败：" + String(e), e);
  }
  const m = api.pdfium, heap = () => m.HEAPU8, view = () => new DataView(heap().buffer);
  const alloc = (n) => {
    limit(n > 0 && n <= heapBudget, "PDF 引擎内存超过预算");
    const p = m.wasmExports.malloc(n);
    if (p && heap().byteLength > heapBudget) {
      m.wasmExports.free(p);
      throw new EbookError("budget-exceeded", "PDFium 内存不足");
    }
    limit(p > 0, "PDFium 内存不足");
    return p;
  };
  const free = (p) => {
    if (p) m.wasmExports.free(p);
  };
  return { api, heap, view, alloc, free };
}

// src/pdfium/page.ts
var LITTLE_ENDIAN = new Uint8Array(new Uint32Array([16909060]).buffer)[0] === 4;
function createPageReader(runtime, scratch, invoke, maxPixels, maxEngineBytes = Infinity) {
  const { api, heap, view, alloc, free } = runtime;
  const raw = api.pdfium.wasmExports;
  const rawPageToDevice = raw.FPDF_PageToDevice;
  const rawTextLoadPage = raw.FPDFText_LoadPage;
  const rawTextClosePage = raw.FPDFText_ClosePage;
  const rawCountChars = raw.FPDFText_CountChars;
  const rawGetUnicode = raw.FPDFText_GetUnicode;
  const rawGetCharBox = raw.FPDFText_GetCharBox;
  const rawGetWidth = raw.FPDF_GetPageWidth;
  const rawGetHeight = raw.FPDF_GetPageHeight;
  const rawBitmapCreate = raw.FPDFBitmap_Create;
  const rawBitmapFillRect = raw.FPDFBitmap_FillRect;
  const rawRenderBitmap = raw.FPDF_RenderPageBitmap;
  const rawBitmapStride = raw.FPDFBitmap_GetStride;
  const rawBitmapBuffer = raw.FPDFBitmap_GetBuffer;
  const rawBitmapDestroy = raw.FPDFBitmap_Destroy;
  const rawLinkEnum = raw.FPDFLink_Enumerate;
  const rawLinkAction = raw.FPDFLink_GetAction;
  const rawLinkDest = raw.FPDFLink_GetDest;
  const rawActionDest = raw.FPDFAction_GetDest;
  const rawDestPageIndex = raw.FPDFDest_GetDestPageIndex;
  const rawActionType = raw.FPDFAction_GetType;
  const rawActionUriPath = raw.FPDFAction_GetURIPath;
  const rawLinkAnnotRect = raw.FPDFLink_GetAnnotRect;
  function rectWith(page, dv, left, bottom, right, top) {
    const resolution = 1e5;
    rawPageToDevice(
      page,
      0,
      0,
      resolution,
      resolution,
      0,
      left,
      bottom,
      scratch + 40,
      scratch + 44
    );
    const x1 = dv.getInt32(scratch + 40, true) / resolution;
    const y1 = dv.getInt32(scratch + 44, true) / resolution;
    rawPageToDevice(
      page,
      0,
      0,
      resolution,
      resolution,
      0,
      right,
      top,
      scratch + 40,
      scratch + 44
    );
    const x2 = dv.getInt32(scratch + 40, true) / resolution;
    const y2 = dv.getInt32(scratch + 44, true) / resolution;
    return {
      x: x1 < x2 ? x1 : x2,
      y: y1 < y2 ? y1 : y2,
      width: Math.abs(x1 - x2),
      height: Math.abs(y1 - y2)
    };
  }
  async function readText(page, geometry2) {
    const blocks3 = [];
    const textPage = await invoke(() => rawTextLoadPage(page));
    if (!textPage) return { runs: [], blocks: blocks3 };
    try {
      let flush2 = function() {
        if (!text) return;
        if (!geometry2) {
          blocks3.push({ offset: blocks3.length, text });
          text = "";
          return;
        }
        let x2 = 1, y = 1, r = 0, b = 0;
        for (let k = 0; k < boxes.length; k++) {
          const box = boxes[k];
          if (box.x < x2) x2 = box.x;
          if (box.y < y) y = box.y;
          const bx = box.x + box.width;
          const by = box.y + box.height;
          if (bx > r) r = bx;
          if (by > b) b = by;
        }
        runs.push({
          text,
          charBoxes: boxes,
          x: x2,
          y,
          width: r > x2 ? r - x2 : 0,
          height: b > y ? b - y : 0
        });
        boxes = [];
        text = "";
      };
      var flush = flush2;
      const n = rawCountChars(textPage);
      limit(n <= 25e4, "PDF 单页文字过多");
      const runs = [];
      let boxes = [], text = "";
      if (!geometry2) {
        for (let i2 = 0; i2 < n; i2++) {
          const code = rawGetUnicode(textPage, i2);
          if (code === 10 || code === 13) {
            if (text) {
              blocks3.push({ offset: blocks3.length, text });
              text = "";
            }
            continue;
          }
          if (!code || code > 1114111) continue;
          text += code <= 65535 ? String.fromCharCode(code) : String.fromCodePoint(code);
        }
        if (text) blocks3.push({ offset: blocks3.length, text });
        return { runs, blocks: blocks3 };
      }
      let dv = view();
      for (let i2 = 0; i2 < n; i2++) {
        const code = rawGetUnicode(textPage, i2);
        if (code === 10 || code === 13) {
          flush2();
          continue;
        }
        if (!code || code > 1114111) continue;
        if (!rawGetCharBox(
          textPage,
          i2,
          scratch,
          scratch + 8,
          scratch + 16,
          scratch + 24
        ))
          continue;
        const curBuf = heap().buffer;
        if (dv.buffer !== curBuf) dv = new DataView(curBuf);
        const box = rectWith(
          page,
          dv,
          dv.getFloat64(scratch, true),
          dv.getFloat64(scratch + 16, true),
          dv.getFloat64(scratch + 8, true),
          dv.getFloat64(scratch + 24, true)
        );
        if (code <= 65535) {
          text += String.fromCharCode(code);
          boxes.push(box);
        } else {
          text += String.fromCodePoint(code);
          boxes.push(box, box);
        }
      }
      flush2();
      return { runs, blocks: blocks3 };
    } finally {
      rawTextClosePage(textPage);
    }
  }
  async function links(page, doc) {
    const out = [];
    view().setInt32(scratch, 0, true);
    while (out.length < 4096 && await invoke(() => rawLinkEnum(page, scratch, scratch + 4))) {
      const link = view().getUint32(scratch + 4, true), action = await invoke(() => rawLinkAction(link));
      const dest = await invoke(() => rawLinkDest(doc, link)) || action && await invoke(() => rawActionDest(doc, action));
      let target;
      if (dest)
        target = {
          kind: "page",
          page: await invoke(() => rawDestPageIndex(doc, dest)) + 1
        };
      else if (action && await invoke(() => rawActionType(action)) === 3) {
        const n = await invoke(() => rawActionUriPath(doc, action, 0, 0));
        if (n > 0 && n < 8192) {
          const p = alloc(n);
          try {
            await invoke(() => rawActionUriPath(doc, action, p, n));
            const url = utf8.decode(heap().subarray(p, p + n - 1));
            if (/^(https?:\/\/|mailto:)/i.test(url))
              target = { kind: "external", url };
          } finally {
            free(p);
          }
        }
      }
      if (target && await invoke(() => rawLinkAnnotRect(link, scratch + 8))) {
        const v = view();
        out.push({
          target,
          rect: rectWith(
            page,
            v,
            v.getFloat32(scratch + 8, true),
            v.getFloat32(scratch + 20, true),
            v.getFloat32(scratch + 16, true),
            v.getFloat32(scratch + 12, true)
          )
        });
      }
    }
    return out;
  }
  function fillRgba(ptr, stride, width, height, rgba) {
    const mem = heap();
    const byteOffset = mem.byteOffset + ptr;
    if (LITTLE_ENDIAN && (byteOffset & 3) === 0 && (stride & 3) === 0) {
      const src32 = new Uint32Array(
        mem.buffer,
        byteOffset,
        (stride >>> 2) * height
      );
      const dst32 = new Uint32Array(
        rgba.buffer,
        rgba.byteOffset,
        width * height
      );
      const row32 = stride >>> 2;
      if (row32 === width) {
        const total = width * height;
        for (let i2 = 0; i2 < total; i2++) {
          const px = src32[i2];
          dst32[i2] = (px & 255) << 16 | px & 65280 | px >>> 16 & 255 | 4278190080;
        }
      } else {
        for (let y = 0; y < height; y++) {
          const sBase = y * row32;
          const dBase = y * width;
          for (let x2 = 0; x2 < width; x2++) {
            const px = src32[sBase + x2];
            dst32[dBase + x2] = (px & 255) << 16 | px & 65280 | px >>> 16 & 255 | 4278190080;
          }
        }
      }
    } else {
      for (let y = 0; y < height; y++)
        for (let x2 = 0; x2 < width; x2++) {
          const a = ptr + y * stride + x2 * 4, b = (y * width + x2) * 4;
          rgba[b] = mem[a + 2];
          rgba[b + 1] = mem[a + 1];
          rgba[b + 2] = mem[a];
          rgba[b + 3] = 255;
        }
    }
  }
  async function render(page, o) {
    const w = rawGetWidth(page), h = rawGetHeight(page), clip = o.clip || { x: 0, y: 0, width: w, height: h };
    const width = Math.ceil(clip.width * o.scale), height = Math.ceil(clip.height * o.scale);
    limit(
      Number.isSafeInteger(width * height) && width > 0 && height > 0 && width * height <= maxPixels,
      "PDF 渲染像素超过预算"
    );
    const bitmap = rawBitmapCreate(width, height, 0);
    limit(bitmap, "PDF 位图内存不足");
    try {
      rawBitmapFillRect(bitmap, 0, 0, width, height, 4294967295);
      await invoke(
        () => rawRenderBitmap(
          bitmap,
          page,
          -Math.round(clip.x * o.scale),
          -Math.round(clip.y * o.scale),
          Math.ceil(w * o.scale),
          Math.ceil(h * o.scale),
          0,
          1
        )
      );
      const stride = rawBitmapStride(bitmap), ptr = rawBitmapBuffer(bitmap);
      const rgba = new Uint8ClampedArray(width * height * 4);
      fillRgba(ptr, stride, width, height, rgba);
      return { width, height, rgba };
    } finally {
      rawBitmapDestroy(bitmap);
    }
  }
  let scratchRgba;
  async function renderScratch(page, o) {
    const w = rawGetWidth(page), h = rawGetHeight(page), clip = o.clip || { x: 0, y: 0, width: w, height: h };
    const width = Math.ceil(clip.width * o.scale), height = Math.ceil(clip.height * o.scale);
    limit(
      Number.isSafeInteger(width * height) && width > 0 && height > 0 && width * height <= maxPixels,
      "PDF 渲染像素超过预算"
    );
    const bitmap = rawBitmapCreate(width, height, 0);
    limit(bitmap, "PDF 位图内存不足");
    let rgba;
    let exclusive = false;
    try {
      rawBitmapFillRect(bitmap, 0, 0, width, height, 4294967295);
      await invoke(
        () => rawRenderBitmap(
          bitmap,
          page,
          -Math.round(clip.x * o.scale),
          -Math.round(clip.y * o.scale),
          Math.ceil(w * o.scale),
          Math.ceil(h * o.scale),
          0,
          1
        )
      );
      const stride = rawBitmapStride(bitmap), ptr = rawBitmapBuffer(bitmap);
      const need = width * height * 4;
      const scratchBudget = Math.min(
        16 * 1024 * 1024,
        Math.max(0, maxEngineBytes - heap().byteLength)
      );
      if (scratchRgba && scratchRgba.byteLength > scratchBudget)
        scratchRgba = void 0;
      if (need <= scratchBudget) {
        if (!scratchRgba || scratchRgba.length < need || scratchRgba.length > Math.max(need * 4, 2 * 1024 * 1024))
          scratchRgba = new Uint8ClampedArray(need);
        rgba = scratchRgba.length === need ? scratchRgba : scratchRgba.subarray(0, need);
      } else {
        rgba = new Uint8ClampedArray(need);
        exclusive = true;
      }
      fillRgba(ptr, stride, width, height, rgba);
    } finally {
      rawBitmapDestroy(bitmap);
    }
    return { raster: { width, height, rgba }, exclusive };
  }
  function scratchBytes() {
    return scratchRgba?.byteLength ?? 0;
  }
  function releaseScratch() {
    scratchRgba = void 0;
  }
  async function layer(page) {
    return { runs: (await readText(page, true)).runs };
  }
  async function plainText(page) {
    return { blocks: (await readText(page, false)).blocks };
  }
  return {
    layer,
    plainText,
    links,
    render,
    renderScratch,
    scratchBytes,
    releaseScratch
  };
}

// src/pdfium/document.ts
var utf16le = new TextDecoder("utf-16le");
async function openPdf(reader, fileName, wasm, signal) {
  const runtime = await createPdfiumRuntime(
    wasm,
    reader.budgets.pdfEngineBytes
  );
  const { api, heap, view, alloc, free } = runtime;
  const raw = api.pdfium.wasmExports;
  let filePtr = 0, access = 0, doc = 0, slot = 0, scratch = 0, closed = false, destroyed = false, inWasm = 0;
  let stack = 0, ranges, queue = Promise.resolve();
  const maxStagedCanvasBytes = Math.min(
    16 * MiB,
    Math.max(4 * MiB, Math.floor(reader.budgets.pdfEngineBytes / 2))
  );
  let stagedCanvasBytes = 0, lastCanvasBytes = 0, stagingActive = false;
  const canvasWaiters = /* @__PURE__ */ new Set();
  const activeClosers = /* @__PURE__ */ new Set();
  function registerClose(fn) {
    activeClosers.add(fn);
    return () => {
      activeClosers.delete(fn);
    };
  }
  function wakeCanvasWaiters() {
    for (const wake of Array.from(canvasWaiters)) wake();
  }
  async function waitForCanvasBudget(s) {
    while (stagingActive || stagedCanvasBytes > 0 && stagedCanvasBytes + lastCanvasBytes > maxStagedCanvasBytes) {
      check(s);
      requireData(!closed, "PDF 已关闭");
      await new Promise((resolve, reject) => {
        const done = () => {
          canvasWaiters.delete(onWake);
          s?.removeEventListener("abort", onAbort);
          unregister();
        };
        const onWake = () => {
          done();
          resolve();
        };
        const onAbort = () => {
          done();
          reject(new EbookError("aborted", "操作已取消"));
        };
        const onClose = () => {
          done();
          reject(new EbookError("corrupted", "PDF 已关闭"));
        };
        const unregister = registerClose(onClose);
        canvasWaiters.add(onWake);
        s?.addEventListener("abort", onAbort, { once: true });
      });
    }
  }
  const small = reader.size <= reader.budgets.pdfFullLoadMaxBytes;
  const windowBytes = Math.min(32 * MiB, reader.budgets.pdfEngineBytes / 8);
  const rotate = !small && reader.size > 2 * windowBytes;
  let windowStart = 0;
  async function loadDocument() {
    doc = await invoke(
      () => small ? api.FPDF_LoadMemDocument(filePtr, reader.size, "") : api.FPDF_LoadCustomDocument(access, "")
    );
    if (!doc)
      throw new EbookError(
        api.FPDF_GetLastError() === 4 ? "drm" : "corrupted",
        "PDFium 无法打开文档"
      );
    windowStart = reader.readBytes;
  }
  let releasePageScratch;
  let getScratchBytes = () => 0;
  function assertEngineBudget() {
    if (heap().byteLength + getScratchBytes() > reader.budgets.pdfEngineBytes)
      releasePageScratch?.();
    limit(
      heap().byteLength + getScratchBytes() <= reader.budgets.pdfEngineBytes,
      "PDF 引擎内存超过预算"
    );
  }
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    releasePageScratch?.();
    if (doc) {
      api.FPDF_CloseDocument(doc);
      doc = 0;
    }
    if (slot) {
      api.pdfium.removeFunction(slot);
      slot = 0;
    }
    if (filePtr) {
      free(filePtr);
      filePtr = 0;
    }
    if (access) {
      free(access);
      access = 0;
    }
    if (scratch) {
      free(scratch);
      scratch = 0;
    }
    if (stack) {
      free(stack);
      stack = 0;
    }
    api.FPDF_DestroyLibrary();
  }
  function close() {
    if (closed) return;
    closed = true;
    ranges?.close();
    for (const fn of Array.from(activeClosers)) fn();
    activeClosers.clear();
    if (inWasm === 0) destroy();
  }
  const invoke = (call) => ranges ? ranges.invoke(call) : Promise.resolve(call());
  function operation(action, s) {
    const task = queue.then(async () => {
      check(s);
      requireData(!closed, "PDF 已关闭");
      if (ranges) ranges.signal = s;
      inWasm++;
      try {
        const result = await action();
        requireData(!closed, "PDF 已关闭");
        assertEngineBudget();
        return result;
      } finally {
        inWasm--;
        if (closed && inWasm === 0) destroy();
      }
    });
    queue = task.then(
      () => {
      },
      () => {
      }
    );
    return task;
  }
  const strBufCap = 448;
  async function string16(get) {
    const buf = scratch + 64;
    const len = ranges ? await ranges.invoke(() => get(buf, strBufCap)) : get(buf, strBufCap);
    if (len < 2 || len > MiB) return "";
    if (len <= strBufCap)
      return utf16le.decode(heap().subarray(buf, buf + len - 2));
    const p = alloc(len);
    try {
      if (ranges) await ranges.invoke(() => get(p, len));
      else get(p, len);
      return utf16le.decode(heap().subarray(p, p + len - 2));
    } finally {
      free(p);
    }
  }
  async function withPage(idx, fn) {
    if (rotate && doc && reader.readBytes - windowStart >= windowBytes) {
      api.FPDF_CloseDocument(doc);
      doc = 0;
    }
    if (!doc) await loadDocument();
    const p = ranges ? await ranges.invoke(() => raw.FPDF_LoadPage(doc, idx - 1)) : raw.FPDF_LoadPage(doc, idx - 1);
    requireData(p, "无法读取 PDF 第 " + idx + " 页");
    try {
      return await fn(p);
    } finally {
      if (!destroyed) raw.FPDF_ClosePage(p);
    }
  }
  function pageOp(idx, fn, s) {
    return operation(() => withPage(idx, fn), s);
  }
  try {
    api.FPDF_InitLibrary();
    scratch = alloc(64 + strBufCap);
    if (small) {
      filePtr = alloc(reader.size);
      const block = Math.max(
        1,
        Math.min(MiB, reader.budgets.sourceInFlightBytes)
      );
      for (let offset = 0; offset < reader.size; offset += block) {
        const chunk = await reader.read(
          offset,
          Math.min(block, reader.size - offset),
          signal
        );
        heap().set(chunk, filePtr + offset);
      }
    } else {
      stack = alloc(256 * KiB);
      ranges = new PdfRanges(reader, heap, stack, api, rotate);
      ranges.signal = signal;
      slot = await callbackSlot(api, 4, ranges.read);
      access = alloc(12);
      const v = view();
      v.setUint32(access, reader.size, true);
      v.setUint32(access + 4, slot, true);
      v.setUint32(access + 8, 0, true);
    }
    await loadDocument();
    const {
      layer,
      plainText,
      links,
      render,
      renderScratch,
      scratchBytes,
      releaseScratch
    } = createPageReader(
      runtime,
      scratch,
      invoke,
      reader.budgets.pdfRenderPixels,
      reader.budgets.pdfEngineBytes
    );
    releasePageScratch = releaseScratch;
    getScratchBytes = scratchBytes;
    const header = await operation(async () => {
      const count = await invoke(() => api.FPDF_GetPageCount(doc));
      requireData(count, "PDF 没有页面");
      limit(count <= 1e5, "PDF 页数超过上限");
      const get = (key) => string16((p, n) => api.FPDF_GetMetaText(doc, key, p, n));
      const seen = /* @__PURE__ */ new Set();
      async function tree(parent, depth) {
        const out = [];
        if (depth > 48) return out;
        for (let b = await invoke(
          () => api.FPDFBookmark_GetFirstChild(doc, parent)
        ); b && !seen.has(b); b = await invoke(() => api.FPDFBookmark_GetNextSibling(doc, b))) {
          seen.add(b);
          limit(seen.size <= 2e4, "PDF 书签过多");
          const dest = await invoke(() => api.FPDFBookmark_GetDest(doc, b)), children = await tree(b, depth + 1);
          if (dest || children.length)
            out.push({
              id: "bookmark-" + seen.size + "-" + b,
              label: await string16(
                (p, n) => api.FPDFBookmark_GetTitle(b, p, n)
              ),
              target: dest ? {
                kind: "page",
                page: await invoke(
                  () => api.FPDFDest_GetDestPageIndex(doc, dest)
                ) + 1
              } : children[0].target,
              children
            });
        }
        return out;
      }
      const toc = await tree(0, 0);
      let seq = 0;
      function stable(nodes2) {
        return nodes2.map((n) => ({
          ...n,
          id: "b" + seq++,
          children: stable([...n.children])
        }));
      }
      const printedPages = [];
      const rawPageLabel = raw.FPDF_GetPageLabel;
      const strBuf = scratch + 64;
      for (let i2 = 0; i2 < count; i2++) {
        let label3 = "";
        const len = ranges ? await ranges.invoke(() => rawPageLabel(doc, i2, strBuf, strBufCap)) : rawPageLabel(doc, i2, strBuf, strBufCap);
        if (len >= 2 && len <= MiB) {
          if (len <= strBufCap)
            label3 = utf16le.decode(heap().subarray(strBuf, strBuf + len - 2));
          else {
            const p = alloc(len);
            try {
              if (ranges) await ranges.invoke(() => rawPageLabel(doc, i2, p, len));
              else rawPageLabel(doc, i2, p, len);
              label3 = utf16le.decode(heap().subarray(p, p + len - 2));
            } finally {
              free(p);
            }
          }
        }
        if (label3)
          printedPages.push({
            label: label3,
            target: { kind: "page", page: i2 + 1 }
          });
      }
      return {
        count,
        title: await get("Title"),
        author: await get("Author"),
        description: await get("Subject"),
        toc: stable(toc),
        printedPages
      };
    }, signal);
    const units = Array.from({ length: header.count }, (_, i2) => ({
      id: "p@" + (i2 + 1),
      start: { kind: "page", page: i2 + 1 },
      size: 1,
      fixed: true
    }));
    const chapters = [];
    const flatten = (list, depth) => {
      for (const n of list) {
        chapters.push({ title: n.label, depth, start: n.target });
        flatten([...n.children], depth + 1);
      }
    };
    flatten(header.toc, 1);
    return {
      format: "pdf",
      metadata: {
        ...meta(header.title || fileName),
        authors: header.author ? [header.author] : [],
        description: header.description || void 0
      },
      rendition: { ...flow, layout: "fixed" },
      toc: header.toc,
      chapters,
      units,
      printedPages: header.printedPages,
      async *parts(unit, s) {
        const point = unit.start;
        requireData(point.kind === "page", "PDF 页码无效");
        yield await pageOp(
          point.page,
          async (p) => {
            const text = await plainText(p);
            return {
              start: point,
              end: point,
              content: {
                kind: "fixed-page",
                width: raw.FPDF_GetPageWidth(p),
                height: raw.FPDF_GetPageHeight(p),
                hasText: !!text.blocks.length,
                links: await links(p, doc)
              },
              text
            };
          },
          s
        );
      },
      layer: (idx, s) => pageOp(idx, layer, s),
      raster: (idx, o, s) => pageOp(idx, (p) => render(p, o), s),
      rasterBlob: async (idx, o, s) => {
        await waitForCanvasBudget(s);
        stagingActive = true;
        let staged;
        try {
          staged = await operation(async () => {
            const rendered2 = await withPage(idx, (p) => renderScratch(p, o));
            check(s);
            requireData(!closed, "PDF 已关闭");
            assertEngineBudget();
            const out = stageBitmap(rendered2.raster, rendered2.exclusive);
            if (out.bytes > 0) {
              stagedCanvasBytes += out.bytes;
              lastCanvasBytes = out.bytes;
            }
            return out;
          }, s);
        } finally {
          stagingActive = false;
          wakeCanvasWaiters();
        }
        let released = false;
        const releaseBudget = () => {
          if (released) return;
          released = true;
          releaseStagedBitmap(staged);
          if (staged.bytes > 0) {
            stagedCanvasBytes -= staged.bytes;
            wakeCanvasWaiters();
          }
        };
        if (s?.aborted || closed) {
          releaseBudget();
          check(s);
          requireData(!closed, "PDF 已关闭");
        }
        try {
          return await encodeStagedBitmap(staged, s, registerClose);
        } catch (e) {
          releaseBudget();
          if (s?.aborted || closed) throw e;
          const raster = await pageOp(idx, (p) => render(p, o), s);
          check(s);
          requireData(!closed, "PDF 已关闭");
          return bmpBlob(raster);
        } finally {
          releaseBudget();
        }
      },
      heapBytes: () => heap().byteLength + getScratchBytes(),
      close
    };
  } catch (e) {
    close();
    throw e;
  }
}

// src/node.ts
var marker = "@hamsterbase/ebook:worker";
if (parentPort && workerData === marker) {
  workerService(
    parentPort,
    async (reader, title, signal) => {
      const name = reader.size > reader.budgets.pdfFullLoadMaxBytes ? "pdfium-range.wasm" : "pdfium.wasm";
      const bytes2 = await readFile(new URL(name, import.meta.url), { signal });
      return openPdf(
        reader,
        title,
        await WebAssembly.compile(new Uint8Array(bytes2)),
        signal
      );
    }
  );
  parentPort.start();
}
var Worker = class extends EventTarget {
  constructor() {
    super();
    this.thread = new Thread(new URL(import.meta.url), {
      workerData: marker,
      execArgv: []
    });
    this.thread.on(
      "message",
      (data) => this.dispatchEvent(new MessageEvent("message", { data }))
    );
    this.thread.on("error", (e) => this.onerror?.(e));
  }
  postMessage(data, transfer = []) {
    this.thread.postMessage(data, transfer);
  }
  terminate() {
    void this.thread.terminate();
  }
};

// src/client/chinese-data.ts
var chineseData = {
  pairs: "㐷傌㐹㑶㐽偑㑇㑳㑈倲㑔㑯㑩儸㓥劏㔉劚㖊噚㖞喎㘎㘚㚯㜄㛀媰㛣㜏㛤孋㟆㠏㟥嵾㡎幓㤘㥮㤽懤㥪慺㧏掆㧐㩳㧑撝㧟擓㧰擽㨫㩜㭎棡㭏椲㭤樢㭴樫㱩殰㱮殨㲿瀇㳔濧㳕灡㳠澾㳡濄㴋潚㶉鸂㶶燶㶽煱㺍獱㻅璯䀥䁻䁖瞜䂵碽䃅磾䅉稏䅟穇䇲筴䉤籔䌶䊷䌷紬䌸縳䌹絅䌺䋙䌻䋚䌼綐䌾䋻䌿䋹䍀繿䍁繸䍠䍦䎬䎱䏝膞䓓薵䓕薳䓖藭䓨罃䗖螮䙌䙡䜣訢䜤鿁䜧䜀䜩讌䝙貙䞍䝼䞐賰䟢躎䥺釾䥽鏺䥾䥱䦂䥇䦃鐯䦅鐥䦶䦛䦷䦟䯄騧䯅䯀䲝䱽䲟鮣䲠鰆䲡鰌䲢鰧䲣䱷䴓鳾䴔鵁䴕鴷䴖鶄䴗鶪䴘鷉䴙鸊䶮龑万萬与與丑醜专專业業丛叢东東丝絲丢丟两兩严嚴丧喪个個丰豐临臨为為丽麗举舉么麼义義乌烏乐樂乔喬习習乡鄉书書买買乱亂争爭于於亏虧云雲亘亙亚亞产產亩畝亲親亵褻亸嚲亿億仅僅仆僕从從仑侖仓倉仪儀们們价價众眾优優伙夥会會伛傴伞傘伟偉传傳伡俥伣俔伤傷伥倀伦倫伧傖伪偽伫佇体體余餘佣傭佥僉侠俠侣侶侥僥侦偵侧側侨僑侩儈侪儕侬儂俣俁俦儔俨儼俩倆俪儷俫倈俭儉债債倾傾偬傯偻僂偾僨偿償傤儎傥儻傧儐储儲傩儺儿兒兑兌兖兗党黨兰蘭关關兴興兹茲养養兽獸冁囅内內冈岡册冊写寫军軍农農冯馮冲衝决決况況冻凍净淨凄悽准準凉涼减減凑湊凛凜几幾凤鳳凫鳧凭憑凯凱凶兇击擊凿鑿刍芻划劃刘劉则則刚剛创創删刪别別刬剗刭剄刹剎刽劊刾㓨刿劌剀剴剂劑剐剮剑劍剥剝剧劇劝勸办辦务務劢勱动動励勵劲勁劳勞势勢勋勳勚勩匀勻匦匭匮匱区區医醫华華协協单單卖賣占佔卢盧卤滷卧臥卫衛却卻卺巹厂廠厅廳历歷厉厲压壓厌厭厍厙厐龎厕廁厘釐厢廂厣厴厦廈厨廚厩廄厮廝县縣叁叄参參叆靉叇靆双雙发發变變叙敘叠疊台臺叶葉号號叹嘆叽嘰吁籲后後吓嚇吕呂吗嗎吨噸听聽启啟吴吳呐吶呒嘸呓囈呕嘔呖嚦呗唄员員呙咼呛嗆呜嗚咏詠咙嚨咛嚀咝噝咤吒咨諮咸鹹响響哑啞哒噠哓嘵哔嗶哕噦哗譁哙噲哜嚌哝噥哟喲唛嘜唝嗊唠嘮唡啢唢嗩唤喚啧嘖啬嗇啭囀啮齧啯嘓啰囉啴嘽啸嘯喷噴喽嘍喾嚳嗫囁嗳噯嘘噓嘤嚶嘱囑噜嚕嚣囂团團园園囱囪围圍囵圇国國图圖圆圓圣聖圹壙场場坏壞块塊坚堅坛壇坜壢坝壩坞塢坟墳坠墜垄壟垅壠垆壚垒壘垦墾垩堊垫墊垭埡垯墶垱壋垲塏垴堖埘塒埙壎埚堝堑塹堕墮塆壪墙牆壮壯声聲壳殼壶壺壸壼处處备備复復够夠头頭夸誇夹夾夺奪奁奩奂奐奋奮奖獎奥奧妆妝妇婦妈媽妩嫵妪嫗妫媯姗姍姹奼娄婁娅婭娆嬈娇嬌娈孌娱娛娲媧娴嫻婳嫿婴嬰婵嬋婶嬸媪媼媭嬃嫒嬡嫔嬪嫱嬙嬷嬤孙孫学學孪孿宁寧宝寶实實宠寵审審宪憲宫宮宽寬宾賓寝寢对對寻尋导導寿壽将將尔爾尘塵尝嘗尧堯尴尷尸屍尽盡层層屃屓屉屜届屆属屬屡屢屦屨屿嶼岁歲岂豈岖嶇岗崗岘峴岚嵐岛島岩巖岭嶺岳嶽岽崬岿巋峃嶨峄嶧峡峽峣嶢峤嶠峥崢峦巒崂嶗崃崍崄嶮崭嶄嵘嶸嵚嶔嵝嶁巅巔巩鞏巯巰币幣帅帥师師帏幃帐帳帘簾帜幟带帶帧幀帮幫帱幬帻幘帼幗幂冪干幹并並广廣庄莊庆慶庐廬庑廡库庫应應庙廟庞龐废廢庼廎廪廩开開异異弃棄弑弒张張弥彌弪弳弯彎弹彈强強归歸当當录錄彟彠彦彥彨彲彻徹征徵径徑徕徠忆憶忏懺忧憂忾愾怀懷态態怂慫怃憮怄慪怅悵怆愴怜憐总總怼懟怿懌恋戀恒恆恳懇恶惡恸慟恹懨恺愷恻惻恼惱恽惲悦悅悫愨悬懸悭慳悮悞悯憫惊驚惧懼惨慘惩懲惫憊惬愜惭慚惮憚惯慣愠慍愤憤愦憒愿願慑懾慭憖懑懣懒懶懔懍戆戇戋戔戏戲戗戧战戰戬戩戯戱户戶扑撲执執扩擴扪捫扫掃扬揚扰擾抚撫抛拋抟摶抠摳抡掄抢搶护護报報担擔拟擬拢攏拣揀拥擁拦攔拧擰拨撥择擇挂掛挚摯挛攣挜掗挝撾挞撻挟挾挠撓挡擋挢撟挣掙挤擠挥揮挦撏捝挩捞撈损損捡撿换換捣搗据據掳擄掴摑掷擲掸撣掺摻掼摜揽攬揾搵揿撳搀攙搁擱搂摟搄揯搅攪携攜摄攝摅攄摆擺摇搖摈擯摊攤撄攖撑撐撵攆撷擷撸擼撺攛擜㩵擞擻攒攢敌敵敚敓敛斂敩斆数數斋齋斓斕斗鬥斩斬断斷无無旧舊时時旷曠旸暘昙曇昼晝昽曨显顯晋晉晒曬晓曉晔曄晕暈晖暉暂暫暧曖术術朴樸机機杀殺杂雜权權杠槓条條来來杨楊杩榪杰傑极極构構枞樅枢樞枣棗枥櫪枧梘枨棖枪槍枫楓枭梟柜櫃柠檸柽檉栀梔栅柵标標栈棧栉櫛栊櫳栋棟栌櫨栎櫟栏欄树樹栖棲样樣栾欒桠椏桡橈桢楨档檔桤榿桥橋桦樺桧檜桨槳桩樁桪樳梦夢梼檮梾棶梿槤检檢棁梲棂欞椁槨椝槼椟櫝椠槧椢槶椤欏椫樿椭橢椮槮楼樓榄欖榅榲榇櫬榈櫚榉櫸榝樧槚檟槛檻槟檳槠櫧横橫樯檣樱櫻橥櫫橱櫥橹櫓橼櫞檩檁欢歡欤歟欧歐歼殲殁歿殇殤残殘殒殞殓殮殚殫殡殯殴毆毁毀毂轂毕畢毙斃毡氈毵毿氇氌气氣氢氫氩氬氲氳汇匯汉漢汤湯汹洶沄澐沟溝没沒沣灃沤漚沥瀝沦淪沧滄沨渢沩溈沪滬泞濘泪淚泶澩泷瀧泸瀘泺濼泻瀉泼潑泽澤泾涇洁潔洒灑洼窪浃浹浅淺浆漿浇澆浈湞浉溮浊濁测測浍澮济濟浏瀏浐滻浑渾浒滸浓濃浔潯浕濜涂塗涌湧涚涗涛濤涝澇涞淶涟漣涠潿涡渦涢溳涣渙涤滌润潤涧澗涨漲涩澀淀澱渊淵渌淥渍漬渎瀆渐漸渑澠渔漁渗滲温溫游遊湾灣湿溼溁濚溃潰溅濺溆漵溇漊滗潷滚滾滞滯滟灩滠灄满滿滢瀅滤濾滥濫滦灤滨濱滩灘滪澦潆瀠潇瀟潋瀲潍濰潜潛潴瀦澛瀂澜瀾濑瀨濒瀕灏灝灭滅灯燈灵靈灾災灿燦炀煬炉爐炖燉炜煒炝熗点點炼煉炽熾烁爍烂爛烃烴烛燭烟煙烦煩烧燒烨燁烩燴烫燙烬燼热熱焕煥焖燜焘燾煴熅熏燻爱愛爷爺牍牘牦犛牵牽牺犧犊犢状狀犷獷犸獁犹猶狈狽狝獮狞獰独獨狭狹狮獅狯獪狰猙狱獄狲猻猃獫猎獵猕獼猡玀猪豬猫貓猬蝟献獻獭獺玑璣玙璵玚瑒玛瑪玮瑋环環现現玱瑲玺璽珐琺珑瓏珰璫珲琿琎璡琏璉琐瑣琼瓊瑶瑤瑷璦瑸璸璎瓔瓒瓚瓮甕瓯甌电電画畫畅暢畴疇疖癤疗療疟瘧疠癘疡瘍疬癧疭瘲疮瘡疯瘋疱皰疴痾痈癰痉痙痒癢痖瘂痨癆痪瘓痫癇瘅癉瘆瘮瘗瘞瘘瘻瘪癟瘫癱瘾癮瘿癭癞癩癣癬癫癲皑皚皱皺皲皸盏盞盐鹽监監盖蓋盗盜盘盤眍瞘眦眥眬矓睁睜睐睞睑瞼瞆瞶瞒瞞瞩矚矫矯矶磯矾礬矿礦砀碭码碼砖磚砗硨砚硯砜碸砺礪砻礱砾礫础礎硁硜硕碩硖硤硗磽硙磑硚礄确確硵磠碍礙碛磧碜磣碱鹼礼禮祃禡祎禕祢禰祯禎祷禱祸禍禀稟禄祿禅禪离離秃禿秆稈种種积積称稱秽穢秾穠税稅稣穌稳穩穑穡穞穭穷窮窃竊窍竅窎窵窑窯窜竄窝窩窥窺窦竇窭窶竖豎竞競笃篤笋筍笔筆笕筧笺箋笼籠笾籩筑築筚篳筛篩筜簹筝箏筹籌筼篔签籤筿篠简簡箓籙箦簀箧篋箨籜箩籮箪簞箫簫篑簣篓簍篮籃篯籛篱籬簖籪籁籟籴糴类類籼秈粜糶粝糲粤粵粪糞粮糧糁糝糇餱糍餈紧緊絷縶纟糹纠糾纡紆红紅纣紂纤纖纥紇约約级級纨紈纩纊纪紀纫紉纬緯纭紜纮紘纯純纰紕纱紗纲綱纳納纴紝纵縱纶綸纷紛纸紙纹紋纺紡纻紵纼紖纽紐纾紓线線绀紺绁紲绂紱练練组組绅紳细細织織终終绉縐绊絆绋紼绌絀绍紹绎繹经經绐紿绑綁绒絨结結绔絝绕繞绖絰绗絎绘繪给給绚絢绛絳络絡绝絕绞絞统統绠綆绡綃绢絹绣繡绤綌绥綏绦絛继繼绨綈绩績绪緒绫綾绬緓续續绮綺绯緋绰綽绱鞝绲緄绳繩维維绵綿绶綬绷繃绸綢绹綯绺綹绻綣综綜绽綻绾綰绿綠缀綴缁緇缂緙缃緗缄緘缅緬缆纜缇緹缈緲缉緝缊縕缋繢缌緦缍綞缎緞缏緶缑緱缒縋缓緩缔締缕縷编編缗緡缘緣缙縉缚縛缛縟缜縝缝縫缞縗缟縞缠纏缡縭缢縊缣縑缤繽缥縹缦縵缧縲缨纓缩縮缪繆缫繅缬纈缭繚缮繕缯繒缰韁缱繾缲繰缳繯缴繳缵纘罂罌网網罗羅罚罰罢罷罴羆羁羈羟羥羡羨翘翹翙翽翚翬耢耮耧耬耸聳耻恥聂聶聋聾职職聍聹联聯聩聵聪聰肃肅肠腸肤膚肮骯肴餚肾腎肿腫胀脹胁脅胆膽胜勝胧朧胨腖胪臚胫脛胶膠脉脈脍膾脏髒脐臍脑腦脓膿脔臠脚腳脱脫脶腡脸臉腊臘腌醃腘膕腻膩腼靦腽膃腾騰膑臏膻羶臜臢舆輿舣艤舰艦舱艙舻艫艰艱艳豔艺藝节節芈羋芗薌芜蕪芦蘆苁蓯苇葦苈藶苋莧苌萇苍蒼苎苧苏蘇苧薴苹蘋范範茎莖茏蘢茑蔦茔塋茕煢茧繭荆荊荐薦荙薘荚莢荛蕘荜蓽荝萴荞蕎荟薈荠薺荡蕩荣榮荤葷荥滎荦犖荧熒荨蕁荩藎荪蓀荫蔭荬蕒荭葒荮葤药藥莅蒞莱萊莲蓮莳蒔莴萵莶薟获獲莸蕕莹瑩莺鶯莼蓴萚蘀萝蘿萤螢营營萦縈萧蕭萨薩葱蔥蒀蒕蒇蕆蒉蕢蒋蔣蒌蔞蒏醟蓝藍蓟薊蓠蘺蓣蕷蓥鎣蓦驀蔂虆蔷薔蔹蘞蔺藺蔼藹蕰薀蕲蘄蕴蘊薮藪藓蘚蘖櫱虏虜虑慮虚虛虫蟲虬虯虮蟣虱蝨虽雖虾蝦虿蠆蚀蝕蚁蟻蚂螞蚃蠁蚕蠶蚝蠔蚬蜆蛊蠱蛎蠣蛏蟶蛮蠻蛰蟄蛱蛺蛲蟯蛳螄蛴蠐蜕蛻蜗蝸蜡蠟蝇蠅蝈蟈蝉蟬蝎蠍蝼螻蝾蠑螀螿螨蟎蟏蠨衅釁衔銜补補衬襯衮袞袄襖袅嫋袆褘袜襪袭襲袯襏装裝裆襠裈褌裢褳裣襝裤褲裥襉褛褸褴襤襕襴见見观觀觃覎规規觅覓视視觇覘览覽觉覺觊覬觋覡觌覿觍覥觎覦觏覯觐覲觑覷觞觴触觸觯觶訚誾詟讋誉譽誊謄讠訁计計订訂讣訃认認讥譏讦訐讧訌讨討让讓讪訕讫訖训訓议議讯訊记記讱訒讲講讳諱讴謳讵詎讶訝讷訥许許讹訛论論讻訩讼訟讽諷设設访訪诀訣证證诂詁诃訶评評诅詛识識诇詗诈詐诉訴诊診诋詆诌謅词詞诎詘诏詔诐詖译譯诒詒诓誆诔誄试試诖詿诗詩诘詰诙詼诚誠诛誅诜詵话話诞誕诟詬诠詮诡詭询詢诣詣诤諍该該详詳诧詫诨諢诩詡诪譸诫誡诬誣语語诮誚误誤诰誥诱誘诲誨诳誑说說诵誦诶誒请請诸諸诹諏诺諾读讀诼諑诽誹课課诿諉谀諛谁誰谂諗调調谄諂谅諒谆諄谇誶谈談谉讅谊誼谋謀谌諶谍諜谎謊谏諫谐諧谑謔谒謁谓謂谔諤谕諭谖諼谗讒谙諳谚諺谛諦谜謎谝諞谞諝谟謨谠讜谡謖谢謝谣謠谤謗谥諡谦謙谧謐谨謹谩謾谪謫谫譾谬謬谭譚谮譖谯譙谰讕谱譜谲譎谳讞谴譴谵譫谶讖豮豶贝貝贞貞负負贠貟贡貢财財责責贤賢败敗账賬货貨质質贩販贪貪贫貧贬貶购購贮貯贯貫贰貳贱賤贲賁贳貰贴貼贵貴贶貺贷貸贸貿费費贺賀贻貽贼賊贽贄贾賈贿賄赀貲赁賃赂賂赃贓资資赅賅赆贐赇賕赈賑赉賚赊賒赋賦赌賭赍齎赎贖赏賞赐賜赑贔赒賙赓賡赔賠赕賧赖賴赗賵赘贅赙賻赚賺赛賽赜賾赝贗赞贊赟贇赠贈赡贍赢贏赣贛赪赬赵趙赶趕趋趨趱趲趸躉跃躍跄蹌跖蹠跞躒践踐跶躂跷蹺跸蹕跹躚跻躋踌躊踪蹤踬躓踯躑蹑躡蹒蹣蹰躕蹿躥躏躪躜躦躯軀车車轧軋轨軌轩軒轪軑轫軔转轉轭軛轮輪软軟轰轟轱軲轲軻轳轤轴軸轵軹轶軼轷軤轸軫轹轢轺軺轻輕轼軾载載轾輊轿轎辀輈辁輇辂輅较較辄輒辅輔辆輛辇輦辈輩辉輝辊輥辋輞辌輬辍輟辎輜辏輳辐輻辑輯辒轀输輸辔轡辕轅辖轄辗輾辘轆辙轍辚轔辞辭辟闢辩辯辫辮边邊辽遼达達迁遷过過迈邁运運还還这這进進远遠违違连連迟遲迩邇迹跡适適选選逊遜递遞逦邐逻邏遗遺遥遙邓鄧邝鄺邬鄔邮郵邹鄒邺鄴邻鄰郁鬱郏郟郐鄶郑鄭郓鄆郦酈郧鄖郸鄲酂酇酝醞酦醱酱醬酽釅酾釃酿釀采採释釋里裡鉴鑑銮鑾錾鏨钅釒钆釓钇釔针針钉釘钊釗钋釙钌釕钍釷钎釺钏釧钐釤钑鈒钒釩钓釣钔鍆钕釹钖鍚钗釵钘鈃钙鈣钚鈈钛鈦钝鈍钞鈔钟鍾钠鈉钡鋇钢鋼钣鈑钤鈐钥鑰钦欽钧鈞钨鎢钩鉤钪鈧钫鈁钬鈥钭鈄钮鈕钯鈀钰鈺钱錢钲鉦钳鉗钴鈷钵缽钶鈳钷鉕钸鈽钹鈸钺鉞钻鑽钼鉬钽鉭钾鉀钿鈿铀鈾铁鐵铂鉑铃鈴铄鑠铅鉛铆鉚铇鉋铈鈰铉鉉铊鉈铋鉍铌鈮铍鈹铎鐸铏鉶铐銬铑銠铒鉺铓鋩铔錏铕銪铖鋮铗鋏铘鋣铙鐃铚銍铛鐺铜銅铝鋁铞銱铟銦铠鎧铡鍘铢銖铣銑铤鋌铥銩铦銛铧鏵铨銓铩鎩铪鉿铫銚铬鉻铭銘铮錚铯銫铰鉸铱銥铲鏟铳銃铴鐋铵銨银銀铷銣铸鑄铹鐒铺鋪铻鋙铼錸铽鋱链鏈铿鏗销銷锁鎖锂鋰锃鋥锄鋤锅鍋锆鋯锇鋨锈鏽锉銼锊鋝锋鋒锌鋅锍鋶锎鐦锏鐧锐銳锑銻锒鋃锓鋟锔鋦锕錒锖錆锗鍺锘鍩错錯锚錨锛錛锜錡锝鍀锞錁锟錕锠錩锡錫锢錮锣鑼锤錘锥錐锦錦锧鑕锨鍁锩錈锪鍃锫錇锬錟锭錠键鍵锯鋸锰錳锱錙锲鍥锳鍈锴鍇锵鏘锶鍶锷鍔锸鍤锹鍬锻鍛锼鎪锽鍠锾鍰锿鎄镀鍍镁鎂镂鏤镃鎡镄鐨镅鎇镆鏌镇鎮镈鎛镉鎘镊鑷镋钂镌鐫镍鎳镎鎿镏鎦镐鎬镑鎊镒鎰镓鎵镔鑌镕鎔镖鏢镗鏜镘鏝镙鏍镚鏰镛鏞镜鏡镝鏑镞鏃镠鏐镡鐔镢钁镣鐐镤鏷镥鑥镦鐓镧鑭镨鐠镩鑹镪鏹镫鐙镬鑊镭鐳镮鐶镯鐲镰鐮镱鐿镲鑔镳鑣镴鑞镵鑱镶鑲长長门門闩閂闪閃闫閆闬閈闭閉问問闯闖闰閏闱闈闲閒闳閎间間闵閔闶閌闷悶闸閘闹鬧闺閨闻聞闼闥闽閩闾閭闿闓阀閥阁閣阂閡阃閫阄鬮阅閱阆閬阇闍阈閾阉閹阊閶阋鬩阌閿阍閽阎閻阏閼阐闡阑闌阒闃阓闠阔闊阕闋阖闔阗闐阘闒阙闕阚闞阛闤队隊阳陽阴陰阵陣阶階际際陆陸陇隴陈陳陉陘陕陝陦隯陧隉陨隕险險随隨隐隱隶隸隽雋难難雇僱雏雛雠讎雳靂雾霧霁霽霉黴霡霢霭靄靓靚靔靝静靜靥靨鞑韃鞒鞽鞯韉鞲韝韦韋韧韌韨韍韩韓韪韙韫韞韬韜韵韻页頁顶頂顷頃顸頇项項顺順须須顼頊顽頑顾顧顿頓颀頎颁頒颂頌颃頏预預颅顱领領颇頗颈頸颉頡颊頰颋頲颌頜颍潁颎熲颏頦颐頤频頻颒頮颓頹颔頷颕頴颖穎颗顆题題颙顒颚顎颛顓颜顏额額颞顳颟顢颠顛颡顙颢顥颣纇颤顫颥顬颦顰颧顴风風飏颺飐颭飑颮飒颯飓颶飔颸飕颼飖颻飗飀飘飄飙飆飚飈飞飛飨饗餍饜饣飠饤飣饥飢饦飥饧餳饨飩饩餼饪飪饫飫饬飭饭飯饮飲饯餞饰飾饱飽饲飼饳飿饴飴饵餌饶饒饷餉饸餄饹餎饺餃饻餏饼餅饽餑饾餖饿餓馁餒馂餕馃餜馄餛馅餡馆館馇餷馈饋馉餶馊餿馋饞馌饁馍饃馎餺馏餾馐饈馑饉馒饅馓饊馔饌馕饢马馬驭馭驮馱驯馴驰馳驱驅驲馹驳駁驴驢驵駔驶駛驷駟驸駙驹駒驺騶驻駐驼駝驽駑驾駕驿驛骀駘骁驍骂罵骃駰骄驕骅驊骆駱骇駭骈駢骉驫骊驪骋騁验驗骍騂骎駸骏駿骐騏骑騎骒騍骓騅骔騌骕驌骖驂骗騙骘騭骙騤骚騷骛騖骜驁骝騮骞騫骟騸骠驃骡騾骢驄骣驏骤驟骥驥骦驦骧驤髅髏髋髖髌髕鬓鬢鬶鬹魇魘魉魎鱼魚鱽魛鱾魢鱿魷鲀魨鲁魯鲂魴鲃䰾鲄魺鲅鮁鲆鮃鲈鱸鲉鮋鲊鮓鲋鮒鲌鮊鲍鮑鲎鱟鲏鮍鲐鮐鲑鮭鲒鮚鲓鮳鲔鮪鲕鮞鲖鮦鲗鰂鲘鮜鲙鱠鲚鱭鲛鮫鲜鮮鲝鮺鲞鯗鲟鱘鲠鯁鲡鱺鲢鰱鲣鰹鲤鯉鲥鰣鲦鰷鲧鯀鲨鯊鲩鯇鲪鮶鲫鯽鲬鯒鲭鯖鲮鯪鲯鯕鲰鯫鲱鯡鲲鯤鲳鯧鲴鯝鲵鯢鲶鯰鲷鯛鲸鯨鲹鰺鲺鯴鲻鯔鲼鱝鲽鰈鲾鰏鲿鱨鳀鯷鳁鰮鳂鰃鳃鰓鳄鱷鳅鰍鳆鰒鳇鰉鳈鰁鳉鱂鳊鯿鳋鰠鳌鰲鳍鰭鳎鰨鳏鰥鳐鰩鳑鰟鳒鰜鳓鰳鳔鰾鳕鱈鳖鱉鳗鰻鳘鰵鳙鱅鳚䲁鳛鰼鳜鱖鳝鱔鳞鱗鳟鱒鳠鱯鳡鱤鳢鱧鳣鱣鳤䲘鸟鳥鸠鳩鸡雞鸢鳶鸣鳴鸤鳲鸥鷗鸦鴉鸧鶬鸨鴇鸩鴆鸪鴣鸫鶇鸬鸕鸭鴨鸮鴞鸯鴦鸰鴒鸱鴟鸲鴝鸳鴛鸴鷽鸵鴕鸶鷥鸷鷙鸸鴯鸹鴰鸺鵂鸻鴴鸼鵃鸽鴿鸾鸞鸿鴻鹀鵐鹁鵓鹂鸝鹃鵑鹄鵠鹅鵝鹆鵒鹇鷳鹈鵜鹉鵡鹊鵲鹋鶓鹌鵪鹍鵾鹎鵯鹏鵬鹐鵮鹑鶉鹒鶊鹓鵷鹔鷫鹕鶘鹖鶡鹗鶚鹘鶻鹙鶖鹚鷀鹛鶥鹜鶩鹝鷊鹞鷂鹟鶲鹠鶹鹡鶺鹢鷁鹣鶼鹤鶴鹥鷖鹦鸚鹧鷓鹨鷚鹩鷯鹪鷦鹫鷲鹬鷸鹭鷺鹮䴉鹯鸇鹰鷹鹱鸌鹲鸏鹳鸛鹴鸘鹾鹺麦麥麸麩黄黃黉黌黡黶黩黷黪黲黾黽鼋黿鼌鼂鼍鼉鼹鼴齐齊齑齏齿齒龀齔龁齕龂齗龃齟龄齡龅齙龆齠龇齜龈齦龉齬龊齪龋齲龌齷龙龍龚龔龛龕龟龜鿎䃮鿏䥑鿒鿓鿔鎶",
  toTraditional: "㓰劃㳽瀰䌽綵䙓襬䦆钁䩄靦侭儘昵暱渖瀋稆穭緼縕縆緪缐線腭顎藴蘊讬託谘諮輼轀迳逕醖醞钜鉅锺鍾镟鏇馀餘鲇鯰麹麴麺麵麽麼",
  toSimplified: "乾干佈布併并侷局係系俬私倖幸傢家僞伪儁俊儘尽冑胄凈净剋克剷铲劄札勛勋卹恤卽即厠厕厤历唸念啓启喫吃嘩哗噁恶噹当嚐尝嚙啮嚥咽嚮向囌苏垻坝埰采塚冢塤埙墰坛墻墙壜坛奬奖姦奸嫺娴嬀妫孃娘寀采峯峰崑昆崙仑嵗岁幷并廕荫弔吊彆别彔录彙汇彫雕彿佛慄栗慤悫慼戚慾欲懞蒙扞捍拚拼挱挲捨舍捱挨捲卷搧扇摺折擡抬擣捣敎教旂旗旣既昇升曆历曏向朮术枴拐柺拐査查桿杆棊棋榘矩榦干樑梁檯台欅榉歎叹殭僵殻壳氂牦氾泛汎泛汙污沖冲泝溯洩泄淒凄淩凌滙汇潙沩濕湿濛蒙瀋沈瀰弥灕漓灧滟燬毁爲为牀床牴抵獃呆琱雕璿璇産产畵画痠酸瘺瘘癒愈癡痴癥症皁皂盃杯盪荡眞真睏困矇蒙硃朱碕埼祕秘禦御稜棱穀谷穫获竈灶竪竖箇个箚札簑蓑簽签糉粽糰团紮扎絃弦絶绝綉绣綑捆綫线綳绷綵彩緑绿緔绱緻致緼缊縧绦縴纤繫系繮缰纍累纔才罈坛罎坛羣群翫玩脣唇脩修臟脏舖铺舘馆艷艳菴庵菸烟葯药蒐搜蒓莼蓆席蔔卜蔘参蕓芸薑姜薹苔藴蕴衆众衊蔑衕同衚胡袷夹裊袅裏里製制複复襇裥襬摆覈核託托註注証证誌志説说謚谥謡谣謭谫譟噪譭毁讚赞谿溪貍狸賫赍贋赝贜赃踰逾踴踊蹟迹輓挽輼辒迴回逕径週周遡溯遶绕醖酝醣糖釦扣鈅钥鈎钩鈡钟鉅巨鉆钻鉢钵鉳锫銹锈鋭锐録录錶表錼镎鍅钫鍊炼鍼针鎌镰鎚锤鎭镇鎲镋鎸镌鏇旋鐘钟鐝镢鑒鉴閑闲閤合閲阅闆板闇暗陞升隻只霑沾鞦秋韆千頽颓顔颜颱台颳刮飱飧餬糊餵喂饑饥駡骂髮发鬆松鬍胡鬚须鬨哄鮎鲇鮝鲞鰐鳄鰛鳁鳬凫鵰雕鶿鹚鷄鸡鷴鹇鹵卤麪面麫面麯曲麴曲麵面麽么鼕冬齣出齶腭"
};

// src/media-style.ts
var paperPage = `
  [data-pdf-page] { background-color: var(--hb-image-paper); }
  [data-pdf-tile] { mix-blend-mode: multiply; }
`;
var darkPage = `
  #port { background: var(--hb-image-paper, Canvas); }
  :root {
    color-scheme: dark;
    background: Canvas;
    color: CanvasText;
  }
  @supports (background-color: color-mix(in srgb, Highlight 45%, transparent)) {
    [data-hb-char] span::selection {
      color: transparent;
      background-color: color-mix(in srgb, Highlight 45%, transparent);
    }
  }
  #overlay:not(:empty) { mix-blend-mode: screen; }
  #overlay [data-style=highlight] { opacity: .3; }
  /* Black disappears under screen blending. Lift only dark annotation colors. */
  @supports (color: hsl(from red h s l)) {
    #overlay [data-style=highlight] {
      background-color: hsl(from var(--mark-color, #ffda40) h s max(l, 50));
    }
    #overlay [data-style=underline] {
      border-bottom-color: hsl(from var(--mark-color, #b4811e) h s max(l, 50));
    }
  }
`;
function imageFilter(mode, contrast, target) {
  requireData(
    mode === "original" || mode === "paper" || mode === "dark",
    "未知" + target + "配色模式"
  );
  requireData(
    Number.isFinite(contrast) && contrast >= 1 && contrast <= 3,
    target + "对比度应为 1 到 3 之间的数值"
  );
  const dark = mode === "dark";
  if (!dark && contrast === 1) return "";
  const boost = contrast > 1 ? `brightness(${contrast}) ` : "";
  return dark ? `invert(1) hue-rotate(180deg) ${boost}contrast(.86)` : `invert(1) ${boost}invert(1)`;
}
function prepareFixedImages(content) {
  const images = content.querySelectorAll("img, svg:not(svg svg)");
  if (!images.length) return;
  for (const image of images) image.setAttribute("part", "hb-image");
  content.insertAdjacentHTML(
    "afterend",
    `<svg aria-hidden="true" width="0" height="0" style="position:absolute">
      <filter id="hb-image-paper" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feFlood flood-color="var(--hb-image-paper, white)" result="paper"/>
        <feComposite in="SourceGraphic" in2="paper" operator="arithmetic" k1="1"/>
      </filter>
      <filter id="hb-image-edges" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feMorphology in="SourceAlpha" operator="erode" radius="2" result="inside"/>
        <feComposite in="SourceGraphic" in2="inside" operator="in"/>
        <feComposite in2="SourceGraphic" operator="arithmetic" k2=".6" k3=".4"/>
        <feComposite in2="SourceAlpha" operator="atop"/>
      </filter>
    </svg>`
  );
}
function imageStyle(mode = "original", contrast = 1) {
  const filter = imageFilter(mode, contrast, "图片");
  if (!filter && mode !== "paper") return "";
  const images = "article img, article svg:not(svg svg)";
  const mixed = "article.fixed > div::part(hb-image)";
  if (mode === "paper")
    return `
      article.fixed:has(> img) { background-color: var(--hb-image-paper); }
      ${images} {
        ${filter ? `filter: ${filter};` : ""}
        mix-blend-mode: multiply;
      }
      ${mixed} { filter: ${filter} url(#hb-image-paper); }`;
  if (mode === "dark")
    return `
      article.fixed > img { background-color: white; }
      ${images} { filter: ${filter}; }
      ${mixed} { filter: ${filter} url(#hb-image-edges); }`;
  return `
    ${images}, ${mixed} { filter: ${filter}; }`;
}
function pdfStyle(display, colorMode = "original", background, contrast = 1) {
  const dark = colorMode === "dark";
  const seam = `
    content: "";
    position: absolute;
    pointer-events: none;
    ${dark ? "background: currentColor; opacity: .25;" : "background: #1d21182e;"}`;
  const dividers = {
    scroll: `
      #pages { padding-block: 12px; }
      article.fixed {
        box-shadow: ${dark ? "0 0 0 1px color-mix(in srgb, currentColor 18%, transparent)" : "0 0 0 1px #1d211818, 0 1px 4px #1d211812"};
      }
      article.fixed + article.fixed {
        margin-top: 12px;
      }`,
    single: "",
    double: `
      #pages:has(> article.fixed + article.fixed)::after {
        ${seam}
        grid-column: 2;
        inset-block: 0;
        inset-inline-start: 0;
        width: 1px;
      }`
  };
  const page = { original: "", paper: paperPage, dark: darkPage };
  const filter = imageFilter(colorMode, contrast, "PDF");
  const tiles = filter ? `[data-pdf-tile] { filter: ${filter}; }` : "";
  return {
    background: colorMode === "original" ? void 0 : background,
    // 原色 PDF 不给原页着色，整屏翻页时页外仍要保留纸张色。
    turnBackground: background,
    cssText: page[colorMode] + tiles + dividers[display]
  };
}

// src/view/typography.ts
var prettyWrapLimit = 128;
function proseLanguage(p, text) {
  const lang = p.closest("[lang]")?.getAttribute("lang") || "";
  if (/^(zh|zho|chi)(?:[-_]|$)/i.test(lang)) return "zh";
  if (/^(en|eng)(?:[-_]|$)/i.test(lang)) return "en";
  if (lang && !/^und$/i.test(lang)) return "";
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text))
    return "";
  if (new RegExp("\\p{Script=Han}", "u").test(text)) return "zh";
  return /[a-z]{2}/i.test(text) && !/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\s]/u.test(text) ? "en" : "";
}
function chapterMarkers(article, info, chapters) {
  const markers = /* @__PURE__ */ new Map();
  const { start } = info;
  if (start.kind !== "entry") return markers;
  const anchors = article.querySelectorAll("[data-hb-id]");
  if (!anchors.length) return markers;
  const titles = /* @__PURE__ */ new Map();
  for (const { start: target, title } of chapters) {
    if (target.kind === "entry" && target.href === start.href && target.fragment)
      titles.set(target.fragment, title.trim());
  }
  for (const el of anchors) {
    const title = titles.get(el.dataset.hbId);
    if (title !== void 0) markers.set(el.closest("p") || el, title);
  }
  return markers;
}
function prepareParagraphs(article, info, chapters) {
  const markers = chapterMarkers(article, info, chapters);
  let opening = info.breakBefore && (info.start.kind === "entry" || info.unit === 0);
  const blocks3 = article.querySelectorAll(
    "p,h1,h2,h3,h4,h5,h6,[data-hb-id]"
  );
  for (const p of blocks3) {
    const title = markers.get(p);
    if (title !== void 0 || /^H[1-6]$/.test(p.tagName)) opening = true;
    if (p.tagName !== "P") continue;
    if (p.closest(
      "blockquote,pre,figure,li,td,th,aside,[data-hb-align],[data-hb-role=footnote]"
    ) || p.querySelector("img,svg,br,code,math"))
      continue;
    const text = p.textContent || "";
    const trimmed = text.trim();
    if (!trimmed || trimmed === title) continue;
    const prefix = /^[\s\u00a0\u3000]+/.exec(text)?.[0] || "";
    const alreadyIndented = /[\u3000\u00a0]/.test(prefix);
    const lang = proseLanguage(p, text);
    p.dataset.prose = lang;
    if (lang) {
      if (!p.matches(":lang(" + lang + ")")) p.lang = lang;
      if (text.length <= prettyWrapLimit) p.dataset.pretty = "";
    }
    if (!alreadyIndented && (lang === "zh" || lang === "en" && !opening))
      p.dataset.indent = "";
    opening = false;
    if (alreadyIndented) {
      const walker = article.ownerDocument.createTreeWalker(p, 4);
      let remaining = prefix.length;
      const nodes2 = [];
      while (remaining > 0) {
        const node = walker.nextNode();
        if (!node) break;
        nodes2.push(node);
        remaining -= node.length;
      }
      remaining = prefix.length;
      for (const node of nodes2) {
        const length = Math.min(node.length, remaining);
        if (length < node.length) node.splitText(length);
        const span = article.ownerDocument.createElement("span");
        span.dataset.publisherIndent = "";
        node.replaceWith(span);
        span.append(node);
        remaining -= length;
      }
    }
  }
}

// src/view/chinese.ts
var originals = /* @__PURE__ */ new WeakMap();
var converted = /* @__PURE__ */ new WeakSet();
var edges = /* @__PURE__ */ new WeakMap();
var fragments = /* @__PURE__ */ new WeakSet();
function splitSource(node, offset) {
  const tail = node.splitText(offset);
  fragments.add(tail);
  const text = originals.get(node);
  if (text !== void 0) {
    originals.set(node, text.slice(0, offset));
    originals.set(tail, text.slice(offset));
  }
  const edge = edges.get(node);
  if (edge) {
    edges.set(tail, { ...edge, before: "" });
    edge.after = "";
  }
  return tail;
}
function rejoinSource(parent) {
  for (const tail of Array.from(parent.childNodes)) {
    const head = tail.previousSibling;
    if (!fragments.has(tail) || head?.nodeType !== 3) continue;
    if (originals.has(head) || originals.has(tail))
      originals.set(head, sourceText(head) + sourceText(tail));
    const edge = edges.get(head);
    if (edge) edge.after = edges.get(tail)?.after ?? "";
    head.appendData(tail.data);
    tail.remove();
  }
}
var generated = "[data-translation],[data-pdf-translation]";
function sourceText(root, range, display = false) {
  const filter = root.nodeType === 1 && !!root.querySelector(generated);
  if (!filter && (display || !converted.has(root.ownerDocument)))
    return range ? range.toString() : root.textContent || "";
  function read4(node) {
    const value = (!display ? originals.get(node) : void 0) ?? node.textContent ?? "";
    return range ? value.slice(
      node === range.startContainer ? range.startOffset : 0,
      node === range.endContainer ? range.endOffset : void 0
    ) : value;
  }
  if (root.nodeType === 3) return read4(root);
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    if ((!range || range.intersectsNode(node)) && (!filter || !node.parentElement?.closest(generated)))
      text += read4(node);
  return text;
}
function trimSource(node, index, side, language) {
  if (node.nodeType !== 3) return;
  const text = sourceText(node);
  const before = side === "before";
  const el = node.parentElement;
  const convert = eligible(el, text, language);
  let adjacent = text.charAt(before ? index - 1 : index);
  const block = el.closest("[data-hb-o],article");
  if (convert && !adjacent && block) {
    const walker = node.ownerDocument.createTreeWalker(block, 4);
    walker.currentNode = node;
    const next = before ? walker.previousNode() : walker.nextNode();
    if (next && next.parentElement.closest("[data-hb-o],article") === block) {
      const value = sourceText(next);
      if (eligible(next.parentElement, value, language))
        adjacent = value.charAt(before ? value.length - 1 : 0);
    }
  }
  edges.set(node, {
    before: before ? adjacent : "",
    after: before ? "" : adjacent,
    eligible: convert
  });
  if (originals.has(node))
    originals.set(node, before ? text.slice(index) : text.slice(0, index));
}
function eligible(el, text, language) {
  if (!/[\u3400-\u9fff]/.test(text) || el.closest("pre,code,svg,math,rt,rp," + generated))
    return false;
  const lang = el.closest("[lang]")?.getAttribute("lang") || language;
  if (lang && !/^und$/i.test(lang))
    return /^(zh|cmn|yue)(?:$|[-_])/i.test(lang);
  return !/[\u3040-\u30ff\uac00-\ud7af]/.test(text);
}
async function prepareChinese(articles, book, script, signal) {
  const nodes2 = [];
  const texts = [];
  const restore = !script || script === "original";
  const language = book.index.metadata.language;
  for (const article of articles) {
    if (article.className !== "flow") continue;
    const walker = article.ownerDocument.createTreeWalker(article, 4);
    let previous;
    let node;
    while (node = walker.nextNode()) {
      const original = originals.get(node);
      if (restore && original === void 0) continue;
      const text = original ?? node.data;
      const el = node.parentElement;
      const edge = edges.get(node);
      if (!restore && !(edge?.eligible ?? eligible(el, text, language))) {
        previous = void 0;
        continue;
      }
      const block = el.closest("[data-hb-o]") || article;
      if (previous !== block) texts.push("");
      previous = block;
      const run = texts.length - 1;
      if (edge) texts[run] += edge.before;
      nodes2.push({ node, text, run, start: texts[run].length });
      texts[run] += text;
      if (edge) texts[run] += edge.after;
    }
  }
  const display = restore || !texts.length ? texts : await book.convertChinese(texts, script, signal);
  return () => {
    const sel = articles[0]?.ownerDocument.getSelection();
    const anchor = sel?.anchorNode, focus = sel?.focusNode;
    const anchorOffset = sel?.anchorOffset, focusOffset = sel?.focusOffset;
    let moved = false;
    for (const { node, text, run, start } of nodes2) {
      const value = display[run].slice(start, start + text.length);
      if (value === text) originals.delete(node);
      else {
        originals.set(node, text);
        converted.add(node.ownerDocument);
      }
      if (node.data === value) continue;
      moved ||= node === anchor || node === focus;
      node.data = value;
    }
    if (moved && anchor && focus)
      sel.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
  };
}

// src/view/frame.ts
function hostRect(frame, rect) {
  const box = frame.getBoundingClientRect();
  const sx = box.width / frame.clientWidth;
  const sy = box.height / frame.clientHeight;
  return {
    left: box.left + rect.left * sx,
    top: box.top + rect.top * sy,
    width: rect.width * sx,
    height: rect.height * sy
  };
}
function fitPageSurface(container, frame, notes, port, paginated) {
  const css = container.ownerDocument.defaultView.getComputedStyle(container);
  const top = paginated ? parseFloat(css.paddingTop) : 0;
  const right = paginated ? parseFloat(css.paddingRight) : 0;
  const bottom = paginated ? parseFloat(css.paddingBottom) : 0;
  const left = paginated ? parseFloat(css.paddingLeft) : 0;
  Object.assign(frame.style, {
    position: "absolute",
    left: -left + "px",
    top: -top + "px",
    width: `calc(100% + ${left + right}px)`,
    height: `calc(100% + ${top + bottom}px)`
  });
  notes.style.inset = `${-top}px ${-right}px ${-bottom}px ${-left}px`;
  port.toggleAttribute("data-turn-container", paginated);
  Object.assign(port.style, {
    position: "absolute",
    inset: `${top}px ${right}px ${bottom}px ${left}px`,
    width: "auto",
    height: "auto"
  });
}
function applyFrameStyle(doc, style) {
  const root = doc.documentElement;
  const attributes = style.rootAttributes || {};
  for (const attr of Array.from(root.attributes))
    if (/^data-|^lang$|^dir$/.test(attr.name) && !(attr.name in attributes))
      root.removeAttribute(attr.name);
  for (const [k, v] of Object.entries(attributes))
    if (/^(?:data-[\w-]+|lang|dir)$/.test(k) && root.getAttribute(k) !== v)
      root.setAttribute(k, v);
  const theme = doc.getElementById("theme");
  const css = (style.cssText || "") + (style.imageCss || "");
  if (theme.textContent !== css) theme.textContent = css;
}
function supportsFrameEvents(target) {
  let delivered = false;
  const probe = () => {
    delivered = true;
  };
  target.addEventListener("ebook-probe", probe);
  target.dispatchEvent(new Event("ebook-probe"));
  target.removeEventListener("ebook-probe", probe);
  return delivered;
}
var layoutVersion = 5;
var geometry = `
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;overflow:hidden}
#port{position:relative;width:100%;height:100%;overflow:auto;overflow-anchor:none;scrollbar-width:none}
#port::-webkit-scrollbar{display:none}
[data-pdf-translation]{scrollbar-color:color-mix(in srgb,currentColor 42%,transparent) transparent;scrollbar-width:thin}
#port[data-touch-selection],#port[data-touch-selection] *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none;-webkit-user-drag:none}
[data-selection-handle]{position:absolute;display:grid;place-items:center;width:44px;height:44px;transform:translate(-50%,-50%);pointer-events:auto;touch-action:none;-webkit-touch-callout:none}
[data-selection-handle]::after{content:"";width:var(--grip-size);height:var(--grip-size);border-radius:0 50% 50% 50%;background:currentColor;opacity:.9}
[data-selection-handle][data-left]::after{border-radius:50% 0 50% 50%}
[data-selection-handle][data-above]::after{transform:scaleY(-1)}
[data-adjusting] > [data-selection-handle]{pointer-events:none}
[data-selection-lens]{position:absolute;inset:0 auto auto 0;overflow:hidden;border-radius:50%;box-shadow:0 2px 10px #0004;outline:1px solid color-mix(in srgb,currentColor 30%,transparent)}
[data-selection-lens]::after{content:"";position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:1.5px;height:var(--caret-height,0px);background:currentColor}
#pages{position:relative}
article{display:flow-root;position:relative;overflow-wrap:anywhere}
article.fixed{margin:0 auto;flex:none;overflow:hidden}
img,svg{max-width:100%}
article [data-hb-href],article [data-hb-ext]{cursor:pointer}
article [data-hb-align=center]{text-align:center}
article [data-hb-align=right]{text-align:right}
#overlay{position:fixed;inset:0;pointer-events:none;overflow:hidden}
#overlay i{position:absolute;pointer-events:none}
#overlay [data-style=underline]{border-bottom:2px solid var(--mark-color,#b4811e)}
#overlay [data-style=wavy]::after{content:"";position:absolute;inset:auto 0 -2px;height:5px;background:var(--mark-color,#b4811e);--wave:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='5'%3E%3Cpath d='M0 2.5Q4 -.7 8 2.5T16 2.5' fill='none' stroke='black' stroke-width='1.6'/%3E%3C/svg%3E");-webkit-mask:var(--wave) repeat-x;mask:var(--wave) repeat-x}
#overlay [data-style=highlight]{background:var(--mark-color,#ffda40);opacity:.45;border-radius:2px}
#pages.flow-pages{column-fill:auto;overflow:visible;position:relative}
#pages [data-text-piece]{display:contents}
#pages.flow-pages [data-reflow-skip]{display:none!important}
#pages.scroll-flow [data-reflow-skip]{content-visibility:auto;contain-intrinsic-size:auto var(--reflow-estimate,1em)}
#pages.flow-pages article.flow{display:block;position:static;padding:0!important}
.flow p{margin-block:0 var(--paragraph-spacing,0.6em)}
article.flow p[data-prose=en],article.flow p[data-prose=zh]{text-align:var(--prose-align,justify);widows:2;orphans:2}
article.flow p[data-prose=en]{-webkit-hyphens:auto;hyphens:auto}
article.flow p[data-prose=zh]{line-break:strict;text-spacing-trim:trim-start;text-autospace:ideograph-alpha ideograph-numeric}
#pages:not([data-reflow-preview]) .flow p[data-pretty]{text-wrap-style:pretty}
/* WebKit 的 pretty 会把中文短段落提前折行，两端对齐时字距过大。 */
@supports (font:-apple-system-body){
  #pages .flow p[data-pretty][data-prose=zh]{text-wrap-style:auto}
}
article.flow:not([data-custom-indent]) p[data-prose=en]{--paragraph-indent:1.5em}
.flow p[data-indent],.flow[data-custom-indent] p[data-prose]{text-indent:var(--paragraph-indent,2em)}
.flow[data-custom-indent] [data-publisher-indent]{display:none}
#pages .flow p[data-continued],#pages .flow p[data-hb-continued]{text-indent:0}
#pages [data-join-wrapper],#pages.flow-pages article.flow[data-join-wrapper]{display:contents}
article.flow p[data-join-end],article.flow p[data-join-start]{display:inline;margin:0}
article.flow p[data-join-end][data-indent]:not([data-join-start]):not([data-continued]):not([data-hb-continued])::before,.flow[data-custom-indent] p[data-join-end][data-prose]:not([data-join-start]):not([data-continued]):not([data-hb-continued])::before{content:"";display:inline-block;width:var(--paragraph-indent,2em)}
article.flow p[data-join-start]:not([data-join-end])::after{content:"";display:block;margin-block-end:var(--paragraph-spacing,.6em)}
.scroll-flow article.flow{padding:0!important}

article.flow h1,article.flow h2,article.flow h3,article.flow h4,article.flow h5,article.flow h6{break-after:avoid}
article.flow img,article.flow svg{max-width:100%;max-height:var(--page-content-height,90vh);object-fit:contain}
article.flow img:not([data-hb-h]){height:auto}
#pages.flow-pages [data-media-page]{break-before:column;break-after:column}
#pages.flow-pages [data-media-page] img,#pages.flow-pages [data-media-page] svg{display:block;margin:auto;max-height:var(--page-content-height);width:auto;height:auto}
article.flow{line-break:auto;overflow-wrap:break-word}

[data-translation=translated]{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
[data-translation=translated][data-mode=bilingual]{margin-block-start:.25em;opacity:.82}
.translation-progress{position:fixed;overflow:hidden;pointer-events:none;display:grid;place-content:center}
.translation-progress span{width:32px;height:32px;background:Canvas;border:3px solid transparent;border-color:color-mix(in srgb,currentColor 25%,Canvas);border-top-color:currentColor;border-radius:50%;box-shadow:0 0 0 6px Canvas}
@media(prefers-reduced-motion:no-preference){
  .translation-progress{background:linear-gradient(110deg,transparent 35%,color-mix(in srgb,currentColor 7%,transparent),transparent 65%) 100% 0/250% 100%;animation:translate-sweep 1.8s ease-in-out infinite}
  .translation-progress span{animation:translate-spin .8s linear infinite}
}
@keyframes translate-sweep{to{background-position:0 0}}
@keyframes translate-spin{to{transform:rotate(1turn)}}
[data-translation=failed]{position:absolute;display:inline-grid;place-content:center;margin-inline-start:.2em;margin-block-start:.5em;margin-block-start:calc(.5lh - .375em);width:.75em;height:.75em;border:0;background:transparent;padding:0;cursor:pointer;color:#c24032}
[data-retry]{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;margin:0}
[data-translation=failed]:focus-within{outline:2px solid currentColor}
[data-translation=failed]::before{content:"↻";font:17px/1 system-ui}
[data-pdf-translation]{position:absolute;inset:0 0 0 auto;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere;padding:1em;background:Canvas;border-left:1px solid color-mix(in srgb,currentColor 18%,transparent)}
article [data-pdf-tile]{position:absolute;max-width:none;pointer-events:none;user-select:none}
article [data-hb-char]{display:contents;user-select:text}
article [data-hb-char]>span{position:absolute;white-space:pre;pointer-events:auto;color:transparent;line-height:1;transform-origin:0 0;font-family:sans-serif}
article [data-link]{position:absolute;cursor:pointer}
`;
function createReadingFrame(container, css, signal, interactive2 = false) {
  const frame = container.ownerDocument.createElement("iframe");
  frame.title = "电子书正文";
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.style.cssText = "display:block;border:0;width:100%;height:100%";
  const frameUrl = URL.createObjectURL(
    new Blob(
      [
        `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; base-uri 'none'; form-action 'none'; img-src blob: data:; style-src 'unsafe-inline'; font-src blob: data:"><style>` + geometry + '</style><style id="theme">' + css.replace(/</g, "\\3c ") + '</style></head><body><main id="port"><div id="pages"></div></main><div id="overlay"></div></body></html>'
      ],
      { type: "text/html" }
    )
  );
  const loaded = new Promise((resolve, reject) => {
    frame.onload = () => {
      if (interactive2 && !signal.aborted && frame.contentDocument && !frame.sandbox.contains("allow-scripts") && !supportsFrameEvents(frame.contentDocument)) {
        frame.sandbox.add("allow-scripts");
        frame.src = frameUrl;
        return;
      }
      frame.onload = null;
      resolve();
    };
    frame.onerror = () => reject(new EbookError("unsupported", "阅读沙箱加载失败"));
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
  frame.src = frameUrl;
  const surface = container.ownerDocument.createElement("div");
  surface.style.cssText = "position:relative;display:block;width:100%;height:100%";
  const notes = container.ownerDocument.createElement("div");
  notes.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none";
  surface.append(frame, notes);
  container.append(surface);
  return { surface, notes, frame, frameUrl, loaded };
}

// src/view/selection.ts
function elementOf(node) {
  return node?.nodeType === 1 ? node : node?.parentElement || null;
}
function originalRangeText(range) {
  return sourceText(range.commonAncestorContainer, range, true);
}
function boundaryText(node, offset, root) {
  if (node === root && offset === 0) return 0;
  if (node.nodeType === 3 && node.parentNode === root && !node.previousSibling)
    return offset;
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return originalRangeText(range).length;
}
function pointAt(node, offset, shards) {
  const el = elementOf(node);
  const host = el?.getRootNode()?.host;
  const section = (host ?? el)?.closest("[data-shard]");
  const shardId = section?.dataset.shard;
  const idx = shardId ? shardIndexById(shards, shardId) : -1;
  const info = idx >= 0 ? shards[idx] : void 0;
  if (!info || !section || !el) return;
  const block = el.closest("[data-hb-o],[data-hb-char]") || host?.shadowRoot?.lastElementChild || section;
  const translation = el.closest("[data-translation=translated]");
  if (translation && info.start.kind !== "page") {
    const char2 = boundaryText(node, offset, translation);
    const length = sourceText(block).length;
    const source2 = {
      ...info.start,
      offset: Number(block.dataset.hbO ?? offsetOf(info.start)),
      char: Number(block.dataset.hbBase || 0) + (translation.dataset.mode === "translated" ? Math.floor(
        length * char2 / Math.max(1, translation.textContent?.length || 0)
      ) : length),
      translationChar: char2 + Number(translation.dataset.base || 0)
    };
    return { v: 1, source: source2 };
  }
  const char = boundaryText(node, offset, block), text = sourceText(block), quote = {
    text: text.slice(char, char + 24),
    before: text.slice(Math.max(0, char - 24), char),
    after: text.slice(char + 24, char + 48)
  };
  const source = info.start.kind === "page" ? { ...info.start, char: Number(block.dataset.hbChar || 0) + char } : {
    ...info.start,
    offset: Number(block.dataset.hbO ?? offsetOf(info.start)),
    char: char + Number(block.dataset.hbBase || 0)
  };
  return { v: 1, source, text: quote };
}
function readSelection(doc, shards) {
  const sel = doc.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  return readRange(sel.getRangeAt(0), shards);
}
function readRange(range, shards) {
  if (elementOf(range.startContainer)?.closest(generated) || elementOf(range.endContainer)?.closest(generated))
    return;
  const displayText = originalRangeText(range);
  if (!displayText.trim()) return;
  const start = pointAt(range.startContainer, range.startOffset, shards), end = pointAt(range.endContainer, range.endOffset, shards);
  if (!start || !end) return;
  const text = sourceText(range.commonAncestorContainer, range);
  return {
    range: { start, end },
    text,
    ...displayText === text ? {} : { displayText }
  };
}
function watchSelection(frame, nativeEvents, read4, emit, touch) {
  const doc = frame.contentDocument;
  const win = frame.ownerDocument.defaultView;
  let pending = 0;
  let previous;
  function current() {
    const custom = touch?.();
    if (custom) return custom;
    const selection = read4();
    if (!selection) return;
    const bounds = doc.getSelection().getRangeAt(0).getBoundingClientRect();
    const left = Math.max(0, bounds.left);
    const top = Math.max(0, bounds.top);
    const right = Math.min(frame.clientWidth, bounds.right);
    const bottom = Math.min(frame.clientHeight, bounds.bottom);
    if (right <= left || bottom <= top) return;
    return {
      ...selection,
      rect: hostRect(frame, {
        left,
        top,
        width: right - left,
        height: bottom - top
      })
    };
  }
  function refresh() {
    if (pending) return;
    pending = win.requestAnimationFrame(() => {
      pending = 0;
      const next = current();
      if (JSON.stringify(previous) === JSON.stringify(next)) return;
      previous = next;
      emit(next);
    });
  }
  let timer;
  if (nativeEvents) {
    doc.addEventListener("selectionchange", refresh);
  } else {
    let anchor = null, focus = null;
    let pressed = false;
    let start = 0, end = 0;
    timer = win.setInterval(() => {
      const sel = doc.getSelection();
      const active = frame.matches(":active");
      if (!sel || pressed === active && anchor === sel.anchorNode && focus === sel.focusNode && start === sel.anchorOffset && end === sel.focusOffset)
        return;
      pressed = active;
      anchor = sel.anchorNode;
      focus = sel.focusNode;
      start = sel.anchorOffset;
      end = sel.focusOffset;
      refresh();
    }, 80);
  }
  win.addEventListener("scroll", refresh, true);
  win.addEventListener("resize", refresh);
  refresh();
  return {
    refresh,
    dispose() {
      doc.removeEventListener("selectionchange", refresh);
      win.removeEventListener("scroll", refresh, true);
      win.removeEventListener("resize", refresh);
      win.clearInterval(timer);
      win.cancelAnimationFrame(pending);
    }
  };
}
var offsetIndexCache = /* @__PURE__ */ new WeakMap();
function getOffsetIndex(section, attr) {
  const version = section.dataset.hbTrimVer;
  const cached = offsetIndexCache.get(section);
  if (cached && cached.attr === attr && cached.version === version)
    return cached;
  const list = section.querySelectorAll("[" + attr + "]");
  const offsets = new Array(list.length);
  const elements = new Array(list.length);
  let monotonic = true;
  let prev = -Infinity;
  for (let i2 = 0; i2 < list.length; i2++) {
    const node = list[i2];
    const n = Number(node.getAttribute(attr));
    if (Number.isNaN(n) || n < prev) monotonic = false;
    prev = n;
    offsets[i2] = n;
    elements[i2] = node;
  }
  const entry = { attr, version, offsets, elements, monotonic };
  offsetIndexCache.set(section, entry);
  return entry;
}
function domPoint(section, loc) {
  const p = loc.source, pdf = p.kind === "page", attr = pdf ? "data-hb-char" : "data-hb-o", offset = pdf ? p.char || 0 : p.offset;
  let el = section;
  let elOff = 0;
  const idx = getOffsetIndex(section, attr);
  const { offsets, elements, monotonic } = idx;
  if (offsets.length) {
    if (monotonic) {
      if (offsets[0] <= offset) {
        let lo = 0, hi = offsets.length;
        while (lo < hi) {
          const mid = lo + hi >>> 1;
          if (offsets[mid] <= offset) lo = mid + 1;
          else hi = mid;
        }
        if (lo > 0) {
          el = elements[lo - 1];
          elOff = offsets[lo - 1];
        }
      }
    } else {
      let best = -Infinity;
      for (let i2 = 0; i2 < offsets.length; i2++) {
        const n2 = offsets[i2];
        if (n2 > offset) continue;
        if (el === section || n2 >= best) {
          el = elements[i2];
          best = n2;
          elOff = n2;
        }
      }
    }
  }
  let n = pdf ? offset - (el === section ? Number(el.getAttribute(attr) || 0) : elOff) : Math.max(
    0,
    (p.char || 0) - Number(el.getAttribute("data-hb-base") || 0)
  );
  const translation = el.querySelector(
    ":scope > [data-translation=translated]"
  );
  const translatedOffset = p.kind === "page" ? void 0 : p.translationChar;
  if (translation?.firstChild && (translation.dataset.mode === "translated" || translatedOffset !== void 0)) {
    const length = translation.textContent?.length || 0;
    const index = translatedOffset === void 0 ? Math.floor(length * n / Math.max(1, sourceText(el).length)) : translatedOffset - Number(translation.dataset.base || 0);
    return {
      node: translation.firstChild,
      index: Math.max(0, Math.min(index, length))
    };
  }
  const quote = loc.text;
  if (quote?.text) {
    const text = sourceText(el);
    if (text.slice(n, n + quote.text.length) !== quote.text) {
      const match = text.indexOf(quote.before + quote.text);
      if (match >= 0) n = match + quote.before.length;
      else {
        const i2 = text.indexOf(quote.text);
        if (i2 >= 0) n = i2;
      }
    }
  }
  if (el.childNodes.length === 1 && el.firstChild.nodeType === 3) {
    const t = el.firstChild;
    return { node: t, index: n <= t.length ? Math.max(0, n) : t.length };
  }
  const walker = section.ownerDocument.createTreeWalker(el, 4);
  let node, last;
  while (node = walker.nextNode()) {
    if (node.parentElement?.closest(generated)) continue;
    last = node;
    const len = node.length;
    if (n <= len) return { node, index: Math.max(0, n) };
    n -= len;
  }
  if (last) return { node: last, index: last.length };
  return { node: el, index: 0 };
}

// src/view/flow-preview.ts
function prepareLongText(article) {
  const doc = article.ownerDocument, walker = doc.createTreeWalker(article, 4);
  const long = [];
  let node;
  while (node = walker.nextNode())
    if (node.length > 4096 && !node.parentElement?.closest("svg,pre,code"))
      long.push(node);
  for (const text of long) {
    const fragment = doc.createDocumentFragment();
    for (let from = 0; from < text.length; ) {
      let end = Math.min(from + 1024, text.length);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text.data[end - 1]))
        end--;
      const span = doc.createElement("span");
      span.dataset.textPiece = "";
      span.textContent = text.data.slice(from, end);
      fragment.append(span);
      from = end;
    }
    text.replaceWith(fragment);
  }
}
function boundary(root, caret2, count, forward) {
  const walker = root.ownerDocument.createTreeWalker(root, 5);
  walker.currentNode = caret2;
  let node = caret2, edge = caret2;
  while (node && count > 0) {
    if (node.nodeType === 3) {
      count -= node.length;
      edge = node;
    } else if (/^(IMG|SVG|HR)$/i.test(node.nodeName)) {
      count -= 512;
      edge = node;
    }
    node = forward ? walker.nextNode() : walker.previousNode();
  }
  return edge;
}
function outside(root, edge, forward, result) {
  let el = elementOf(edge)?.closest(
    "[data-text-piece],[data-hb-o],article"
  );
  while (el && el !== root && root.contains(el)) {
    let sibling = forward ? el.nextElementSibling : el.previousElementSibling;
    while (sibling) {
      if (!sibling.hasAttribute("data-spacer"))
        result.add(sibling);
      sibling = forward ? sibling.nextElementSibling : sibling.previousElementSibling;
    }
    el = el.parentElement;
  }
}
var FlowPreview = class {
  constructor(pages2) {
    this.pages = pages2;
    this.hidden = /* @__PURE__ */ new Set();
    this.capacity = 0;
  }
  get active() {
    return !!this.caret;
  }
  focus(section, at, width, height, style, scroll) {
    const caret2 = this.at === at && this.caret && section.contains(this.caret) ? this.caret : domPoint(section, at)?.node;
    if (!caret2) return;
    const font = style.fontSize?.endsWith("px") ? parseFloat(style.fontSize) : 16;
    const capacity = Math.max(
      512,
      Math.ceil(width * height / (Math.max(1, font) ** 2 * 0.6))
    );
    if (this.caret === caret2 && this.capacity >= capacity && this.capacity <= capacity * 3)
      return;
    this.clear();
    this.pages.dataset.reflowPreview = "";
    this.at = at;
    this.caret = caret2;
    this.capacity = Math.ceil(capacity * 1.3);
    let first = boundary(this.pages, caret2, this.capacity, false);
    let last = boundary(this.pages, caret2, this.capacity * 2, true);
    const selection = this.pages.ownerDocument.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed) {
      const r = selection.getRangeAt(0);
      if (this.pages.contains(r.commonAncestorContainer)) {
        if (first.compareDocumentPosition(r.startContainer) & Node.DOCUMENT_POSITION_PRECEDING)
          first = r.startContainer;
        if (last.compareDocumentPosition(r.endContainer) & Node.DOCUMENT_POSITION_FOLLOWING)
          last = r.endContainer;
      }
    }
    outside(this.pages, first, false, this.hidden);
    outside(this.pages, last, true, this.hidden);
    if (scroll) {
      const heights = Array.from(
        this.hidden,
        (el) => el.getBoundingClientRect().height
      );
      let i2 = 0;
      for (const el of this.hidden) {
        const h = heights[i2++];
        if (h > 0) el.style.setProperty("--reflow-estimate", h + "px");
      }
    }
    for (const el of this.hidden) el.dataset.reflowSkip = "";
  }
  clear() {
    delete this.pages.dataset.reflowPreview;
    for (const el of this.hidden) {
      delete el.dataset.reflowSkip;
      el.style.removeProperty("--reflow-estimate");
    }
    this.hidden.clear();
    this.caret = void 0;
    this.at = void 0;
  }
  /** Restore distant paragraphs in document order. In a long CSS column flow,
   * revealing the entire prefix in one layout can stall the next input event. */
  async restorePages(signal, align) {
    const pending = Array.from(this.hidden).sort(
      (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1
    );
    this.capacity = 0;
    const sliceChars = 6e3;
    let chars = 0, started = performance.now();
    while (pending.length && !signal.aborted) {
      const el = pending.pop();
      const length = el.textContent?.length || 0;
      if (length > sliceChars && el.childElementCount) {
        for (let i2 = el.children.length - 1; i2 >= 0; i2--) {
          const child = el.children[i2];
          child.dataset.reflowSkip = "";
          this.hidden.add(child);
          pending.push(child);
        }
      } else chars += length + 32;
      delete el.dataset.reflowSkip;
      this.hidden.delete(el);
      if (pending.length && (chars >= sliceChars || performance.now() - started >= 6)) {
        align();
        await new Promise((resolve) => setTimeout(resolve, 0));
        chars = 0;
        started = performance.now();
      }
    }
    if (!signal.aborted) this.clear();
  }
};

// src/view/pdf-layout.ts
var fullPage = { x: 0, y: 0, width: 1, height: 1 };
function fitMode(options, mode) {
  return options.fit ?? (mode === "paginated" ? "page" : "width");
}
function pdfLayoutKey(options, mode) {
  const rect = ({ x: x2, y, width, height }) => [x2, y, width, height];
  const crop = options.crop ?? fullPage;
  return JSON.stringify([
    fitMode(options, mode),
    options.prerenderPages ?? 2,
    rect(options.oddCrop ?? crop),
    rect(options.evenCrop ?? crop)
  ]);
}
function validatePdfLayout(options) {
  requireData(
    options.fit === void 0 || options.fit === "page" || options.fit === "width",
    "未知 PDF 页面适配方式"
  );
  const count = options.prerenderPages ?? 2;
  requireData(
    Number.isInteger(count) && count >= 0 && count <= 4,
    "PDF 预渲染页数应为 0 到 4 的整数"
  );
  for (const crop of [options.crop, options.oddCrop, options.evenCrop]) {
    if (!crop) continue;
    requireData(
      [crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) && crop.x >= 0 && crop.y >= 0 && crop.width > 0 && crop.height > 0 && crop.x + crop.width <= 1 + 1e-9 && crop.y + crop.height <= 1 + 1e-9,
      "PDF 裁切框必须位于原页内"
    );
  }
  return options;
}
function pdfGeometry(page, source, viewport, options, mode, zoom) {
  const crop = (page % 2 ? options.oddCrop : options.evenCrop) ?? options.crop ?? fullPage;
  const widthFit = viewport.width / (source.width * crop.width);
  const fit = fitMode(options, mode);
  const scale = zoom * (fit === "width" ? widthFit : Math.min(widthFit, viewport.height / (source.height * crop.height)));
  const width = source.width * scale, height = source.height * scale;
  return {
    scale,
    width,
    height,
    clipWidth: width * crop.width,
    clipHeight: height * crop.height,
    left: -width * crop.x,
    top: -height * crop.y
  };
}

// src/view/pdf-tiles.ts
function pdfTiles(book, id, el, port, size, budgets, account) {
  const shown = /* @__PURE__ */ new Map();
  let disposed = false, decoding = 0;
  function release(tile) {
    tile.image.remove();
    URL.revokeObjectURL(tile.url);
    account(-tile.bytes);
  }
  const available = budgets.viewDecodedImageBytes / Math.max(1, Math.min(5, budgets.viewMountedShards));
  let page;
  function fit(geometry2) {
    page = geometry2;
    Object.assign(el.style, {
      left: page.left + "px",
      top: page.top + "px",
      transform: "scale(" + page.scale + ")"
    });
  }
  async function refresh(signal, mode = "visible") {
    const prepare = mode === "prepare";
    if (disposed || signal.aborted || !prepare && !el.isConnected) return;
    const viewport = port.getBoundingClientRect();
    const actual = el.isConnected ? el.parentElement.getBoundingClientRect() : void 0;
    const visible = actual && Math.min(actual.bottom, viewport.bottom) - Math.max(actual.top, viewport.top) >= 0.5 && Math.min(actual.right, viewport.right) - Math.max(actual.left, viewport.left) >= 0.5;
    if (mode === "retain" && !visible) return;
    const snap = (n) => Math.abs(n) < 0.5 ? 0 : n;
    const dx = prepare ? 0 : snap(viewport.left - actual.left);
    const dy = prepare ? 0 : snap(viewport.top - actual.top);
    const { scale } = page;
    const screenArea = Math.max(
      1,
      Math.min(page.width, viewport.width) * Math.min(page.height, viewport.height)
    );
    const density = Math.min(
      2,
      window.devicePixelRatio || 1,
      Math.sqrt(available / (screenArea * 32))
    );
    const pixels = scale * density;
    const edge = Math.min(
      1024,
      Math.floor(Math.sqrt(Math.min(budgets.pdfRenderPixels, available / 8))) - 1
    );
    limit(edge >= 1 && pixels > 0, "PDF 显示预算不足");
    const extent = (pageLength, viewportLength) => pageLength <= viewportLength + 0.01 ? edge : Math.min(
      edge,
      Math.max(1, Math.ceil(viewportLength * density / 2))
    );
    const fullW = Math.ceil(size.width * pixels);
    const fullH = Math.ceil(size.height * pixels);
    const singleTile = page.width <= viewport.width + 0.01 && page.height <= viewport.height + 0.01 && fullW > 0 && fullH > 0 && fullW <= 2048 && fullH <= 2048 && fullW * fullH <= edge * edge;
    const tileW = singleTile ? Math.max(edge, fullW) : extent(page.width, viewport.width), tileH = singleTile ? Math.max(edge, fullH) : extent(page.height, viewport.height);
    const left = Math.max(dx, 0) - page.left;
    const top = Math.max(dy, 0) - page.top;
    const right = Math.min(dx + viewport.width, page.clipWidth) - page.left;
    const bottom = Math.min(dy + viewport.height, page.clipHeight) - page.top;
    const wanted = /* @__PURE__ */ new Map();
    if ((prepare || visible) && right > left && bottom > top) {
      for (let y = Math.floor(top * density / tileH); y < Math.ceil(bottom * density / tileH); y++) {
        for (let x2 = Math.floor(left * density / tileW); x2 < Math.ceil(right * density / tileW); x2++) {
          const a = Math.max(x2 * tileW / pixels, -page.left / scale, 0);
          const b = Math.max(y * tileH / pixels, -page.top / scale, 0);
          const w = Math.min(
            (x2 + 1) * tileW / pixels,
            (page.clipWidth - page.left) / scale,
            size.width
          ) - a;
          const h = Math.min(
            (y + 1) * tileH / pixels,
            (page.clipHeight - page.top) / scale,
            size.height
          ) - b;
          if (w > 0 && h > 0)
            wanted.set([pixels, a, b, w, h].join(","), {
              x: a,
              y: b,
              width: w,
              height: h
            });
        }
      }
    }
    const staged = /* @__PURE__ */ new Map();
    try {
      for (const [key, clip] of wanted) {
        if (shown.has(key)) continue;
        const blob = await book.renderPageBlob(
          id,
          { scale: pixels, clip },
          signal
        );
        if (disposed || signal.aborted) return;
        const image = el.ownerDocument.createElement("img");
        const tile = { image, url: URL.createObjectURL(blob), bytes: 0 };
        decoding++;
        staged.set(key, tile);
        image.dataset.pdfTile = key;
        image.alt = "";
        image.draggable = false;
        image.src = tile.url;
        await image.decode();
        tile.bytes = image.naturalWidth * image.naturalHeight * 4;
        account(tile.bytes);
        if (disposed || signal.aborted) return;
        Object.assign(image.style, {
          left: clip.x + "px",
          top: clip.y + "px",
          width: clip.width + "px",
          height: clip.height + "px"
        });
      }
      for (const [key, tile] of shown) {
        if (!(prepare && visible) && !wanted.has(key)) {
          release(tile);
          shown.delete(key);
        }
      }
      for (const [key, tile] of staged) {
        el.insertBefore(tile.image, el.firstChild);
        shown.set(key, tile);
      }
      decoding -= staged.size;
      staged.clear();
    } finally {
      decoding -= staged.size;
      for (const tile of staged.values()) release(tile);
    }
  }
  return {
    fit,
    refresh,
    get count() {
      return shown.size + decoding;
    },
    dispose() {
      disposed = true;
      for (const tile of shown.values()) release(tile);
      shown.clear();
    }
  };
}

// src/view/paragraphs.ts
function joinParagraphs(left, right) {
  const continuation = right.querySelector("p[data-hb-continued]");
  if (!continuation || right.querySelector("p") !== continuation) return;
  const paragraphs = left.querySelectorAll("p");
  const previous = paragraphs[paragraphs.length - 1];
  if (!previous) return;
  const tail = left.ownerDocument.createRange();
  tail.selectNodeContents(left);
  tail.setStartAfter(previous);
  if (tail.toString().trim()) return;
  previous.dataset.joinEnd = "";
  continuation.dataset.joinStart = "";
  for (const p of [previous, continuation]) {
    for (let wrapper = p.parentElement; wrapper; wrapper = wrapper.parentElement) {
      if (wrapper.hasAttribute("data-shard")) {
        wrapper.dataset.joinWrapper = "";
        break;
      }
      if (["DIV", "SECTION", "ARTICLE", "MAIN"].includes(wrapper.tagName))
        wrapper.dataset.joinWrapper = "";
    }
  }
}
function clearJoins(el) {
  delete el.dataset.joinWrapper;
  for (const n of el.querySelectorAll(
    "[data-join-start],[data-join-end],[data-join-wrapper]"
  )) {
    delete n.dataset.joinStart;
    delete n.dataset.joinEnd;
    delete n.dataset.joinWrapper;
  }
}
function sectionBounds(el) {
  if (!el.hasAttribute("data-join-wrapper")) return el.getBoundingClientRect();
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect();
}

// src/view/visible-range.ts
function visibleRect(el, viewport) {
  const r = el.getBoundingClientRect();
  const left = Math.max(r.left, viewport.left);
  const top = Math.max(r.top, viewport.top);
  const right = Math.min(r.right, viewport.right);
  const bottom = Math.min(r.bottom, viewport.bottom);
  if (right > left && bottom > top)
    return new DOMRect(left, top, right - left, bottom - top);
}
function placeLayer(layer, rect) {
  Object.assign(layer.style, {
    left: rect.left + "px",
    top: rect.top + "px",
    width: rect.width + "px",
    height: rect.height + "px"
  });
}
function visibleIn(viewport) {
  return (r) => r.width > 0 && r.height > 0 && r.left < viewport.right && r.right > viewport.left && r.top < viewport.bottom && r.bottom > viewport.top;
}
function visibleRange(port, pages2, shards) {
  const visible = visibleIn(port.getBoundingClientRect());
  const range = pages2.ownerDocument.createRange();
  let first, last;
  for (const el of pages2.querySelectorAll("article[data-shard]")) {
    if (!visible(sectionBounds(el))) continue;
    const source = shards.find((s) => s.id === el.dataset.shard)?.start;
    if (!source) continue;
    if (source.kind === "page") {
      first ??= source;
      last = { ...source, char: Number.MAX_SAFE_INTEGER };
      continue;
    }
    const walker = pages2.ownerDocument.createTreeWalker(el, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      if (!Array.from(range.getClientRects()).some(visible)) continue;
      const block = node.parentElement?.closest("[data-hb-o]");
      const point = {
        ...source,
        offset: Number(block?.dataset.hbO ?? source.offset)
      };
      first ??= point;
      last = { ...point, char: 1 };
    }
  }
  if (first && last) return { start: locator(first), end: locator(last) };
}

// src/events.ts
function events() {
  const set = /* @__PURE__ */ new Set();
  return {
    get size() {
      return set.size;
    },
    on(fn) {
      const listener = (value) => fn(value);
      set.add(listener);
      return {
        dispose() {
          set.delete(listener);
        }
      };
    },
    emit(v) {
      const snapshot = [...set];
      for (const fn of snapshot)
        if (set.has(fn)) {
          try {
            fn(v);
          } catch (error) {
            console.error(error);
          }
        }
    },
    clear() {
      set.clear();
    }
  };
}

// ../../node_modules/.pnpm/@noble+hashes@2.3.0/node_modules/@noble/hashes/_u64.js
var fromNumH = (n) => n / 2 ** 32 | 0;
var fromNumL = (n) => n >>> 0;
function setU64FromNum(view, byteOffset, n, isLE) {
  const h = fromNumH(n);
  const l = fromNumL(n);
  view.setUint32(byteOffset, isLE ? l : h, isLE);
  view.setUint32(byteOffset + 4, isLE ? h : l, isLE);
}

// ../../node_modules/.pnpm/@noble+hashes@2.3.0/node_modules/@noble/hashes/utils.js
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
var atitle = (title) => title ? `"${title}" ` : "";
function anumber(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
  return n;
}
function abytes(value, length, title = "") {
  if (isBytes(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber(length, "length");
  const bytes2 = isBytes(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes2 ? `length=${value.length}` : `type=${typeof value}`;
  const message = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes2)
    throw new TypeError(message);
  throw new RangeError(message);
}
var aobject = (value, label3) => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError((label3 === "object" ? "" : `"${label3}" `) + "expected object, got type=" + typeof value);
};
function aexists(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
function aoutput(out, instance) {
  abytes(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
function clean(...arrays) {
  for (let i2 = 0; i2 < arrays.length; i2++) {
    arrays[i2].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function rotr(word, shift2) {
  return word << 32 - shift2 | word >>> shift2;
}
var hasHexBuiltin = /* @__PURE__ */ (() => (
  // @ts-ignore
  typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
))();
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i2) => i2.toString(16).padStart(2, "0"));
function bytesToHex(bytes2) {
  abytes(bytes2);
  if (hasHexBuiltin)
    return bytes2.toHex();
  let hex = "";
  for (let i2 = 0; i2 < bytes2.length; i2++) {
    hex += hexes[bytes2[i2]];
  }
  return hex;
}
function checkOpts(defaults2, opts, title = "opts") {
  aobject(defaults2, "defaults");
  if (opts !== void 0)
    aobject(opts, title);
  const merged = Object.assign(defaults2, opts);
  return merged;
}
function createHasher(hashCons, info = {}) {
  if (typeof hashCons !== "function")
    throw new TypeError('"hashCons" expected function, got type=' + typeof hashCons);
  info = checkOpts({}, info, "info");
  const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.canXOF = tmp.canXOF;
  hashC.create = (opts) => hashCons(opts);
  Object.assign(hashC, info);
  return Object.freeze(hashC);
}
var oidNist = (suffix) => ({
  // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
  // Larger suffix values would need base-128 OID encoding and a different length byte.
  oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
});

// ../../node_modules/.pnpm/@noble+hashes@2.3.0/node_modules/@noble/hashes/_md.js
function Chi(a, b, c) {
  return a & b ^ ~a & c;
}
function Maj(a, b, c) {
  return a & b ^ a & c ^ b & c;
}
var HashMD = class {
  blockLen;
  outputLen;
  canXOF = false;
  padOffset;
  isLE;
  // For partial updates less than block size
  buffer;
  view;
  finished = false;
  length = 0;
  pos = 0;
  destroyed = false;
  constructor(blockLen, outputLen, padOffset, isLE) {
    this.blockLen = blockLen;
    this.outputLen = outputLen;
    this.padOffset = padOffset;
    this.isLE = isLE;
    this.buffer = new Uint8Array(blockLen);
    this.view = createView(this.buffer);
  }
  update(data) {
    aexists(this);
    abytes(data);
    const { view, buffer, blockLen } = this;
    const len = data.length;
    let processed = false;
    for (let pos = 0; pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      if (take === blockLen) {
        const dataView2 = createView(data);
        for (; blockLen <= len - pos; pos += blockLen)
          this.process(dataView2, pos);
        processed = true;
        continue;
      }
      buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
      this.pos += take;
      pos += take;
      if (this.pos === blockLen) {
        this.process(view, 0);
        this.pos = 0;
        processed = true;
      }
    }
    this.length += data.length;
    if (processed)
      this.roundClean();
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const { buffer, view, blockLen, isLE } = this;
    let { pos } = this;
    buffer[pos++] = 128;
    buffer.fill(0, pos);
    if (this.padOffset > blockLen - pos) {
      this.process(view, 0);
      buffer.fill(0);
    }
    setU64FromNum(view, blockLen - 8, this.length * 8, isLE);
    this.process(view, 0);
    this.roundClean();
    const oview = out === buffer ? view : createView(out);
    const len = this.outputLen;
    const outLen = len / 4;
    const state = this.get();
    if (len % 4 || outLen > state.length)
      throw new Error("invalid outputLen");
    for (let i2 = 0; i2 < outLen; i2++)
      oview.setUint32(4 * i2, state[i2], isLE);
  }
  digest() {
    const { buffer, outputLen } = this;
    this.digestInto(buffer);
    const res = buffer.slice(0, outputLen);
    this.destroy();
    return res;
  }
  _cloneIntoMeta(to) {
    const { buffer, length, finished, destroyed, pos } = this;
    to.destroyed = destroyed;
    to.finished = finished;
    to.length = length;
    to.pos = pos;
    if (pos)
      to.buffer.set(buffer);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
};
var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
  1779033703,
  3144134277,
  1013904242,
  2773480762,
  1359893119,
  2600822924,
  528734635,
  1541459225
]);

// ../../node_modules/.pnpm/@noble+hashes@2.3.0/node_modules/@noble/hashes/sha2.js
var SHA256_K = /* @__PURE__ */ Uint32Array.from([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
var SHA2_32B = class extends HashMD {
  // We cannot use array here since array allows indexing by variable
  // which means optimizer/compiler cannot use registers.
  // Numeric initializers matter: starting the fields as `undefined` changes
  // V8's field representation and makes sha256 3x slower (measured).
  A = 0;
  B = 0;
  C = 0;
  D = 0;
  E = 0;
  F = 0;
  G = 0;
  H = 0;
  constructor(outputLen, IV) {
    super(64, outputLen, 8, false);
    this.A = IV[0] | 0;
    this.B = IV[1] | 0;
    this.C = IV[2] | 0;
    this.D = IV[3] | 0;
    this.E = IV[4] | 0;
    this.F = IV[5] | 0;
    this.G = IV[6] | 0;
    this.H = IV[7] | 0;
  }
  get() {
    const { A, B, C, D, E, F, G, H } = this;
    return [A, B, C, D, E, F, G, H];
  }
  // prettier-ignore
  set(A, B, C, D, E, F, G, H) {
    this.A = A | 0;
    this.B = B | 0;
    this.C = C | 0;
    this.D = D | 0;
    this.E = E | 0;
    this.F = F | 0;
    this.G = G | 0;
    this.H = H | 0;
  }
  _cloneInto(to) {
    (to ||= new this.constructor()).set(...this.get());
    return this._cloneIntoMeta(to);
  }
  process(view, offset) {
    for (let i2 = 0; i2 < 16; i2++, offset += 4)
      SHA256_W[i2] = view.getUint32(offset, false);
    for (let i2 = 16; i2 < 64; i2++) {
      const W15 = SHA256_W[i2 - 15];
      const W2 = SHA256_W[i2 - 2];
      const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
      const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
      SHA256_W[i2] = s1 + SHA256_W[i2 - 7] + s0 + SHA256_W[i2 - 16] | 0;
    }
    let { A, B, C, D, E, F, G, H } = this;
    for (let i2 = 0; i2 < 64; i2++) {
      const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
      const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i2] + SHA256_W[i2] | 0;
      const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
      const T2 = sigma0 + Maj(A, B, C) | 0;
      H = G;
      G = F;
      F = E;
      E = D + T1 | 0;
      D = C;
      C = B;
      B = A;
      A = T1 + T2 | 0;
    }
    A = A + this.A | 0;
    B = B + this.B | 0;
    C = C + this.C | 0;
    D = D + this.D | 0;
    E = E + this.E | 0;
    F = F + this.F | 0;
    G = G + this.G | 0;
    H = H + this.H | 0;
    this.set(A, B, C, D, E, F, G, H);
  }
  roundClean() {
    clean(SHA256_W);
  }
  destroy() {
    this.destroyed = true;
    this.set(0, 0, 0, 0, 0, 0, 0, 0);
    clean(this.buffer);
  }
};
var _SHA256 = class extends SHA2_32B {
  constructor() {
    super(32, SHA256_IV);
  }
};
var sha256 = /* @__PURE__ */ createHasher(
  () => new _SHA256(),
  /* @__PURE__ */ oidNist(1)
);

// ../translation/src/batches.ts
function createTranslationBatches(blocks3, { maxCharacters = 4e3, maxBlocks = 30 } = {}) {
  if (![maxCharacters, maxBlocks].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new RangeError("翻译批次大小无效");
  const batches = [];
  let batch = [], size = 0;
  for (const { id, text } of blocks3) {
    if (!text.trim()) continue;
    const chars = Array.from(text);
    const parts = [];
    for (let start = 0; start < chars.length; ) {
      const limit2 = Math.min(start + maxCharacters, chars.length);
      let end = limit2;
      if (limit2 < chars.length) {
        while (end > start && !/[。！？.!?]/.test(chars[end - 1])) end--;
        if (end === start) end = limit2;
      }
      const part = chars.slice(start, end).join("");
      if (part.trim()) parts.push(part);
      start = end;
    }
    parts.forEach((value, index) => {
      const n = Array.from(value).length;
      if (batch.length >= maxBlocks || size + n > maxCharacters) {
        batch = [];
        size = 0;
      }
      if (!batch.length) batches.push(batch);
      batch.push({ id, text: value, index, count: parts.length });
      size += n;
    });
  }
  return batches;
}

// src/translation.ts
function translationId(p) {
  if (p.kind === "page") return "page:" + p.page + ":" + (p.char || 0);
  return (p.kind === "entry" ? "entry:" + p.href : "text") + ":" + p.offset;
}
function pdfParagraphs(layer) {
  const rows = [];
  let previous;
  let char = 0;
  for (const run of layer.runs) {
    const text = run.text.trim();
    const end = char + run.text.length;
    const last = rows[rows.length - 1];
    const glyph = run.width / Math.max(1, Array.from(text).length);
    if (text && previous && last && run.y > previous.y && run.y - previous.y < previous.height * 2 && previous.x - run.x <= glyph * 2.5 && run.x - previous.x <= glyph && Math.abs(run.height - previous.height) < previous.height * 0.35 && (!/[.!?。！？：:]$/.test(last.text) || previous.x + previous.width >= run.x + run.width - glyph)) {
      last.text += (/[-\u3000-\u9fff]$/.test(last.text) ? "" : " ") + text;
      last.end = end;
    } else if (text) rows.push({ text, char, end });
    char = end + 1;
    previous = text ? run : void 0;
  }
  return rows;
}
function chapterBounds(index, compare2, toc, at, id) {
  const flat = orderedToc(toc, compare2);
  const item = id !== void 0 ? flat.find((t) => t.id === id) : flat.filter((t) => compare2(t.target.source, at.source) <= 0).pop();
  requireData(id === void 0 || item, "章节不存在");
  const start = item?.target.source ?? index.shards[0].start;
  const end = flat.find((t) => compare2(t.target.source, start) > 0)?.target.source;
  return { start, end, title: item?.title };
}
async function translationContent(book, toc, at, options, signal) {
  check(signal);
  const index = book.index;
  const compare2 = sourceOrder(index);
  let start, end, title;
  let remaining = Infinity;
  if (options.scope === "after") {
    remaining = options.characters;
    requireData(
      Number.isSafeInteger(remaining) && remaining >= 0,
      "预读字数无效"
    );
    start = options.location.source;
  } else if (options.scope === "page") {
    const page = options.page ?? (at.source.kind === "page" ? at.source.page : 0);
    requireData(
      book.format === "pdf" && Number.isSafeInteger(page) && page > 0 && page <= index.shards.length,
      "请指定有效的 PDF 页码"
    );
    start = { kind: "page", page };
    end = { kind: "page", page: page + 1 };
    title = "第 " + page + " 页";
  } else if (options.scope === "range") {
    start = options.range.start.source;
    end = options.range.end.source;
    requireData(compare2(start, end) < 0, "翻译范围无效");
  } else {
    ({ start, end, title } = chapterBounds(
      index,
      compare2,
      toc,
      at,
      options.tocId
    ));
  }
  const blocks3 = [];
  const first = shardIndex(index.shards, start);
  requireData(first >= 0, "未找到翻译起点");
  for (let i2 = first; i2 < index.shards.length && remaining > 0; i2++) {
    let add2 = function(from, until, text, type) {
      const to = { ...from, char: until };
      if (remaining <= 0 || !text.trim() || compare2(to, start) <= 0 || end && compare2(from, end) >= 0)
        return;
      if (remaining !== Infinity) remaining -= Array.from(text.trim()).length;
      rows.push({
        id: translationId(from),
        text: text.trim(),
        type,
        language: index.metadata.language,
        range: { start: locator(from), end: locator(to) }
      });
    };
    var add = add2;
    check(signal);
    const shard = index.shards[i2], source = shard.start;
    if (end && compare2(source, end) >= 0) break;
    const rows = [];
    if (book.format === "pdf" && source.kind === "page") {
      const layer = await book.readTextLayer(shard.id, signal);
      for (const row of pdfParagraphs(layer))
        add2({ ...source, char: row.char }, row.end, row.text, "text");
    } else if (shard.kind === "flow" && source.kind !== "page") {
      const { blocks: parts } = await book.extractText(shard.id, signal);
      const grouped = /* @__PURE__ */ new Map();
      for (const part of parts)
        grouped.set(part.offset, (grouped.get(part.offset) ?? "") + part.text);
      for (const { offset, headingLevel } of parts) {
        const text = grouped.get(offset);
        if (!text) continue;
        grouped.delete(offset);
        add2(
          { ...source, offset, char: 0 },
          text.length,
          text,
          headingLevel ? "heading" : "paragraph"
        );
      }
    }
    check(signal);
    for (const row of rows)
      blocks3.push({ ...row, hash: bytesToHex(sha256(bytes.encode(row.text))) });
  }
  check(signal);
  const current = blocks3.find(
    (b) => compare2(b.range.end.source, at.source) > 0
  );
  return {
    title,
    blocks: blocks3,
    currentBlockId: current?.id,
    range: blocks3.length ? {
      start: blocks3[0].range.start,
      end: blocks3[blocks3.length - 1].range.end
    } : void 0
  };
}
function createTranslationBatches2(blocks3, options) {
  try {
    return createTranslationBatches(blocks3, options);
  } catch (error) {
    if (error instanceof RangeError)
      throw new EbookError("corrupted", error.message);
    throw error;
  }
}

// src/view/translations.ts
function translationAreas(port) {
  const blocks3 = port.querySelectorAll("[data-translating]");
  if (!blocks3.length) return [];
  const viewport = port.getBoundingClientRect();
  const visible = visibleIn(viewport);
  const areas = [];
  for (const block of blocks3) {
    const clip = block.querySelector("[data-pdf-clip]");
    if (clip) {
      const rect = visibleRect(clip, viewport);
      if (rect) areas.push(rect);
    } else if (Array.from(block.getClientRects()).some(visible)) {
      return [viewport];
    }
  }
  return areas;
}
var Translations = class {
  constructor() {
    this.mode = "original";
    this.states = /* @__PURE__ */ new Map();
    this.retry = events();
  }
  // Keep indicators outside the scaled pages and their animation copies.
  updateProgress(port) {
    const doc = port.ownerDocument;
    const layers = doc.querySelectorAll(
      "body > .translation-progress"
    );
    const areas = this.mode === "original" ? [] : translationAreas(port);
    areas.forEach((rect, i2) => {
      const el = layers[i2] ?? doc.createElement("div");
      if (!layers[i2]) {
        el.className = "translation-progress";
        el.setAttribute("role", "status");
        el.setAttribute("aria-label", "正在翻译");
        el.append(doc.createElement("span"));
        doc.body.append(el);
      }
      placeLayer(el, rect);
    });
    for (let i2 = areas.length; i2 < layers.length; i2++) layers[i2].remove();
  }
  // Script-disabled WebKit frames suppress even host click listeners. The
  // native checkbox still records activation by keyboard or pointer.
  watchRetries(doc, signal) {
    let timer;
    const stop = () => {
      clearInterval(timer);
      timer = void 0;
    };
    const observer = new MutationObserver((records) => {
      if (timer || !records.some((record) => record.addedNodes.length)) return;
      if (!doc.querySelector("[data-retry]")) return;
      if (signal.aborted) return;
      timer = setInterval(() => {
        if (doc.hidden) return;
        const inputs = doc.querySelectorAll("[data-retry]");
        if (!inputs.length) return stop();
        for (const input of inputs) {
          if (!input.checked) continue;
          input.checked = false;
          this.retry.emit(input.dataset.retry);
        }
      }, 120);
    });
    observer.observe(doc.body, { childList: true, subtree: true });
    signal.addEventListener(
      "abort",
      () => {
        observer.disconnect();
        stop();
      },
      { once: true }
    );
  }
  update(items) {
    let geometry2 = false;
    for (const { id, state } of items) {
      geometry2 ||= state.status === "translated" || this.states.get(id)?.status === "translated";
      this.states.set(id, state);
    }
    return geometry2;
  }
};
var rendered = /* @__PURE__ */ new WeakMap();
function hideOriginal(parent) {
  const keep = "img, svg, [data-hb-o]";
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === 1) {
      const el = node;
      if (el.matches(keep)) continue;
      if (el.querySelector(keep)) {
        hideOriginal(el);
        continue;
      }
    }
    const original = parent.ownerDocument.createElement("span");
    original.dataset.original = "";
    original.hidden = true;
    node.replaceWith(original);
    original.append(node);
  }
}
function decorate(block, id, state, mode) {
  const existing = block.querySelector(
    ":scope > [data-translation]"
  );
  if (state?.status === "translated") {
    const value = rendered.get(block);
    if (value?.mode === mode && value.text === state.text) return;
  } else if (existing && existing.dataset.translation === state?.status && existing.dataset.mode === mode)
    return;
  rendered.delete(block);
  existing?.remove();
  for (const wrapper of block.querySelectorAll("[data-original]")) {
    if (wrapper.closest("[data-hb-o]") === block)
      wrapper.replaceWith(...Array.from(wrapper.childNodes));
  }
  if (!state || mode === "original" || state.status === "pending" || state.status === "translating")
    return;
  const doc = block.ownerDocument;
  const el = doc.createElement("span");
  el.dataset.translation = state.status;
  el.dataset.mode = mode;
  if (state.status === "translated") {
    rendered.set(block, { mode, text: state.text });
    if (mode === "translated") hideOriginal(block);
    el.textContent = state.text;
    el.dir = "auto";
  } else {
    const input = doc.createElement("input");
    input.type = "checkbox";
    input.dataset.retry = id;
    input.title = "翻译失败，点击重试";
    input.setAttribute("role", "button");
    input.setAttribute("aria-label", "重新翻译此段");
    el.append(input);
  }
  block.append(el);
}
function flowTranslations(el, source, data) {
  let active = false;
  return () => {
    if (!active && data.mode === "original") return;
    active = data.mode !== "original";
    const seen = /* @__PURE__ */ new Set();
    const blocks3 = Array.from(el.querySelectorAll("[data-hb-o]"));
    for (const block of blocks3.reverse()) {
      const id = translationId({
        ...source,
        offset: Number(block.dataset.hbO)
      });
      if (seen.has(id)) continue;
      seen.add(id);
      const state = active ? data.states.get(id) : void 0;
      block.toggleAttribute(
        "data-translating",
        state?.status === "translating"
      );
      if (state || rendered.has(block) || block.querySelector(":scope > [data-translation]"))
        decorate(block, id, state, data.mode);
    }
    return seen;
  };
}
function pdfTranslations(el, page, layer, data) {
  let panel;
  let rows = [];
  return () => {
    if (data.mode === "original" || data.mode === "translated" && !layer?.runs.length) {
      panel?.remove();
      el.removeAttribute("data-translating");
      panel = void 0;
      rows = [];
      return;
    }
    if (!panel) {
      panel = el.ownerDocument.createElement("div");
      panel.className = "flow";
      panel.dataset.pdfTranslation = "";
      panel.setAttribute("aria-label", "本页译文");
      for (const { text, char } of layer ? pdfParagraphs(layer) : []) {
        const block = el.ownerDocument.createElement("p");
        block.dataset.prose = "";
        panel.append(block);
        rows.push({
          block,
          id: translationId({ kind: "page", page, char }),
          text
        });
      }
      if (!rows.length) panel.textContent = "本页没有可翻译的文字层";
      el.append(panel);
    }
    panel.style.width = data.mode === "bilingual" ? "50%" : "100%";
    let translating = false;
    for (const { block, id, text } of rows) {
      const state = data.states.get(id);
      translating ||= state?.status === "translating";
      const translated = state?.status === "translated";
      const value = translated ? state.text : text;
      if (block.firstChild?.textContent !== value || translated && block.childElementCount) {
        block.textContent = value;
        block.toggleAttribute(
          "data-indent",
          proseLanguage(block, value) === "zh"
        );
      }
      if (!translated) decorate(block, id, state, "bilingual");
    }
    el.toggleAttribute("data-translating", translating);
    return panel;
  };
}

// src/view/pdf-text.ts
function cover(boxes, start, end) {
  let x2 = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i2 = start; i2 < end; i2++) {
    const b = boxes[i2];
    x2 = Math.min(x2, b.x);
    y = Math.min(y, b.y);
    right = Math.max(right, b.x + b.width);
    bottom = Math.max(bottom, b.y + b.height);
  }
  return { x: x2, y, width: right - x2, height: bottom - y };
}
var measures = /* @__PURE__ */ new WeakMap();
function measureContext(doc) {
  let context = measures.get(doc);
  if (!context) {
    const canvas = doc.createElement("canvas");
    canvas.width = canvas.height = 1;
    context = canvas.getContext("2d") ?? void 0;
    if (context) measures.set(doc, context);
  }
  return context;
}
function appendPdfText(el, layer, width, height) {
  const doc = el.ownerDocument, context = measureContext(doc), frag = doc.createDocumentFragment();
  let lastFont = "";
  let char = 0;
  for (let r = 0; r < layer.runs.length; r++) {
    const run = layer.runs[r];
    const row = doc.createElement("span");
    row.dataset.hbChar = String(char);
    const boxes = run.charBoxes;
    let i2 = 0;
    const spanAt = (text, b) => {
      const span = doc.createElement("span"), size = Math.max(1, b.height * height);
      span.textContent = text;
      let css = "left:" + b.x * 100 + "%;top:" + b.y * 100 + "%;font-size:" + size + "px";
      if (context && b.width > 0) {
        const font = size + "px sans-serif";
        if (font !== lastFont) {
          context.font = font;
          lastFont = font;
        }
        const natural = context.measureText(text).width;
        if (natural > 0)
          css += ";transform:scaleX(" + b.width * width / natural + ")";
      }
      span.style.cssText = css;
      row.append(span);
    };
    if (boxes?.length === run.text.length) {
      let start = 0;
      for (const glyph of run.text) {
        const next = i2 + glyph.length;
        const b = boxes[i2], ahead = boxes[next];
        if (!ahead || /\s/.test(glyph) || next - start >= 16 || Math.abs(b.y - ahead.y) > Math.max(b.height, ahead.height) || Math.abs(b.x + b.width - ahead.x) > Math.max(0.01, 3 * b.width)) {
          spanAt(run.text.slice(start, next), cover(boxes, start, next));
          start = next;
        }
        i2 = next;
      }
    } else spanAt(run.text, run);
    frag.append(row);
    char += run.text.length + 1;
  }
  el.append(frag);
}

// src/view/section.ts
function releaseSection(s) {
  s.tiles?.dispose();
  s.el.remove();
  for (const image of s.el.querySelectorAll("img[src]"))
    image.removeAttribute("src");
  for (const { url } of s.resources.values()) URL.revokeObjectURL(url);
  s.resources.clear();
}
function applyReaderStyle(el, style, rendition) {
  const s = el.style;
  s.fontFamily = style.fontFamily || "";
  s.fontSize = style.fontSize || "";
  s.color = style.color || "";
  s.background = style.background || "";
  s.lineHeight = String(style.lineHeight ?? "");
  s.letterSpacing = style.letterSpacing || "";
  s.padding = style.padding || "";
  s.textAlign = style.textAlign || "";
  s.setProperty("--prose-align", style.textAlign || "");
  s.setProperty("--paragraph-spacing", style.paragraphSpacing || "");
  const indent = style.paragraphIndent ?? "auto";
  el.toggleAttribute("data-custom-indent", indent !== "auto");
  s.setProperty("--paragraph-indent", indent === "auto" ? "2em" : indent);
  s.writingMode = style.writingMode && style.writingMode !== "auto" ? style.writingMode : rendition.writingMode;
  s.direction = rendition.pageProgression;
}
function pdfRect(el, b) {
  Object.assign(el.style, {
    left: b.x * 100 + "%",
    top: b.y * 100 + "%",
    width: b.width * 100 + "%",
    height: b.height * 100 + "%"
  });
}
async function loadSection(info, options) {
  const { book, port, budgets, signal } = options;
  const doc = port.ownerDocument;
  const content = await book.readShard(info.id, signal), el = doc.createElement("article"), section = { el, resources: /* @__PURE__ */ new Map(), bytes: 0 };
  el.dataset.shard = info.id;
  async function url(id) {
    const cached = section.resources.get(id);
    if (cached) return cached.url;
    const r = await book.readResource(id, signal);
    const cost = r.width && r.height ? r.width * r.height * 4 : r.bytes.length;
    if (options.mountedBytes() + section.bytes + cost > budgets.viewDecodedImageBytes)
      throw new EbookError("budget-exceeded", "视图图片超过预算");
    section.bytes += cost;
    const data = r.bytes.buffer instanceof ArrayBuffer ? new Uint8Array(r.bytes.buffer, r.bytes.byteOffset, r.bytes.byteLength) : r.bytes.slice();
    const blob = new Blob([data], { type: r.mediaType });
    const u = URL.createObjectURL(blob);
    section.resources.set(id, {
      url: u,
      blob,
      width: r.width,
      height: r.height
    });
    return u;
  }
  try {
    if (content.kind === "flow" || content.kind === "fixed-html") {
      const fixed = content.kind === "fixed-html";
      el.className = fixed ? "fixed" : "flow";
      if (!fixed) {
        const translate = options.translations && info.start.kind !== "page" ? flowTranslations(el, info.start, options.translations) : void 0;
        section.fit = ({ style }) => {
          applyReaderStyle(el, style, book.index.rendition);
          section.translationIds = translate?.();
        };
      }
      let body = el;
      if (fixed) {
        body = doc.createElement("div");
        body.dataset.fixedHtml = "";
        body.style.cssText = "position:relative;transform-origin:0 0";
        el.append(body);
      }
      body.innerHTML = content.html;
      if (!content.html && content.diagnostics.length)
        body.textContent = content.diagnostics[0].message;
      if (content.kind === "flow") {
        const { metadata, chapters } = book.index;
        const language = content.lang || metadata.language;
        if (language) el.lang = language;
        if (content.dir) el.dir = content.dir;
        prepareParagraphs(el, info, chapters);
        prepareLongText(el);
        const script = options.style.chineseScript;
        if (script && script !== "original")
          (await prepareChinese([el], book, script, signal))();
      }
      for (const ref of content.resources) {
        try {
          await url(ref.id);
        } catch (e) {
          if (signal.aborted) throw e;
        }
      }
      for (const img of body.querySelectorAll("[data-hb-res]")) {
        const resource = section.resources.get(img.dataset.hbRes);
        if (!resource) continue;
        const { width, height, url: url2 } = resource;
        if (!fixed && width && height && img.localName === "img") {
          img.setAttribute("width", img.dataset.hbW || String(width));
          img.setAttribute("height", img.dataset.hbH || String(height));
        }
        img.setAttribute(img.localName === "image" ? "href" : "src", url2);
      }
      if (content.kind === "flow") {
        const hasMedia = content.resources.length > 0 || /<(?:img|svg)\b/i.test(content.html);
        if (hasMedia) {
          const media = body.querySelectorAll("img,svg");
          if (media.length === 1) {
            const w = doc.createTreeWalker(body, 4);
            let hasText = false, tn;
            while (tn = w.nextNode()) {
              if (tn.data.trim()) {
                hasText = true;
                break;
              }
            }
            section.mediaPage = !hasText;
            if (section.mediaPage) el.dataset.mediaPage = "";
          } else section.mediaPage = false;
        } else section.mediaPage = false;
      }
      if (content.kind === "fixed-html") {
        const replace2 = (v) => v.replace(
          /hb-res:\/\/([^")]+)/g,
          (_, id) => section.resources.get(decodeURIComponent(id))?.url || ""
        );
        const shadow = body.attachShadow({ mode: "open", clonable: true }), inner = doc.createElement("div");
        while (body.firstChild) inner.append(body.firstChild);
        for (const n of inner.querySelectorAll("[style]"))
          n.style.cssText = replace2(n.style.cssText);
        const sheet = doc.createElement("style");
        sheet.textContent = replace2(content.css) + "\n:host-context([data-touch-selection]) *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}";
        shadow.append(sheet, inner);
        prepareFixedImages(inner);
        section.textRoot = inner;
        Object.assign(body.style, {
          width: content.viewport.width + "px",
          height: content.viewport.height + "px"
        });
        section.fit = (layout2) => {
          const { scale, width, height } = pdfGeometry(
            1,
            content.viewport,
            {
              width: layout2.width / (layout2.doublePage ? 2 : 1),
              height: layout2.height
            },
            {},
            layout2.mode,
            layout2.zoom
          );
          body.style.transform = "scale(" + scale + ")";
          el.style.width = width + "px";
          el.style.height = height + "px";
        };
      }
    } else {
      el.className = "fixed";
      const isPdf = book.format === "pdf" && info.start.kind === "page";
      const number = info.start.kind === "page" ? info.start.page : 1;
      let translate;
      section.fit = (layout2) => {
        const paired = isPdf && options.translations?.mode === "bilingual";
        const geometry2 = pdfGeometry(
          number,
          content,
          {
            width: layout2.width / (layout2.doublePage || paired ? 2 : 1),
            height: layout2.height
          },
          isPdf ? layout2.pdfLayout : {},
          layout2.mode,
          layout2.zoom
        );
        el.style.width = geometry2.clipWidth * (paired ? 2 : 1) + "px";
        el.style.height = geometry2.clipHeight + "px";
        section.tiles?.fit(geometry2);
        const panel = translate?.();
        if (panel) applyReaderStyle(panel, layout2.style, book.index.rendition);
        if (section.pdfPage) {
          section.pdfPage.style.visibility = options.translations?.mode === "translated" && section.textLayer?.runs.length ? "hidden" : "";
          section.pdfPage.parentElement.style.width = geometry2.clipWidth + "px";
        }
      };
      if (content.image) {
        const img = doc.createElement("img");
        img.dataset.hbRes = content.image.id;
        img.alt = content.image.alt ?? "";
        img.src = await url(content.image.id);
        img.style.cssText = "width:100%;height:100%;object-fit:contain";
        el.append(img);
      } else {
        const page = doc.createElement("div");
        page.dataset.pdfPage = String(number);
        Object.assign(page.style, {
          position: "absolute",
          width: content.width + "px",
          height: content.height + "px",
          transformOrigin: "0 0"
        });
        const clip = doc.createElement("div");
        clip.dataset.pdfClip = "";
        clip.style.cssText = "position:absolute;inset:0 auto 0 0;overflow:hidden";
        clip.append(page);
        el.append(clip);
        section.pdfPage = page;
        section.tiles = pdfTiles(
          book,
          info.id,
          page,
          port,
          content,
          budgets,
          (n) => {
            section.bytes += n;
          }
        );
        if (content.hasText) {
          section.textLayer = await book.readTextLayer(info.id, signal);
          appendPdfText(page, section.textLayer, content.width, content.height);
        }
        if (options.translations)
          translate = pdfTranslations(
            el,
            number,
            section.textLayer,
            options.translations
          );
        for (const link of content.links || []) {
          const a = doc.createElement("a");
          a.dataset.link = JSON.stringify(link.target);
          a.tabIndex = 0;
          pdfRect(a, link.rect);
          page.append(a);
        }
      }
    }
    section.fit?.(options);
    return section;
  } catch (e) {
    releaseSection(section);
    throw e;
  }
}

// src/view/pdf-prerender.ts
var PdfPrerender = class {
  constructor(mounted, load, budget) {
    this.mounted = mounted;
    this.load = load;
    this.budget = budget;
    this.targets = /* @__PURE__ */ new Map();
    this.cache = /* @__PURE__ */ new Map();
    this.running = /* @__PURE__ */ new Set();
  }
  plan(shards, center, pair, count) {
    this.pause();
    this.targets.clear();
    const first = pair ? center - center % 2 : center;
    const last = pair ? first + 1 : first;
    for (let distance = 1; distance <= count && this.targets.size < count; distance++) {
      for (const i2 of [last + distance, first - distance]) {
        const info = shards[i2];
        if (info && this.targets.size < count) this.targets.set(info.id, info);
      }
    }
    for (const [id, section] of this.cache) {
      if (!this.targets.has(id)) {
        releaseSection(section);
        this.cache.delete(id);
      }
    }
  }
  has(id) {
    return this.targets.has(id);
  }
  take(id) {
    const section = this.cache.get(id);
    this.cache.delete(id);
    return section;
  }
  retain(id, section) {
    if (!this.has(id)) return releaseSection(section);
    section.el.remove();
    this.cache.set(id, section);
  }
  get detached() {
    return this.cache.values();
  }
  pause() {
    clearTimeout(this.timer);
    this.controller?.abort();
    this.controller = void 0;
  }
  clear() {
    this.pause();
    this.targets.clear();
    for (const section of this.cache.values()) releaseSection(section);
    this.cache.clear();
  }
  dispose() {
    this.clear();
    return Promise.all(this.running);
  }
  queue(jumped = false) {
    this.pause();
    if (!this.targets.size) return;
    this.timer = setTimeout(() => {
      this.controller = new AbortController();
      const work = this.fill(this.controller.signal);
      this.running.add(work);
      void work.finally(() => this.running.delete(work));
    }, jumped ? 300 : 32);
  }
  async fill(signal) {
    for (const [id, info] of this.targets) {
      if (signal.aborted) return;
      const current = this.mounted.get(id) ?? this.cache.get(id);
      let section;
      try {
        section = current ?? await this.load(info, signal);
        if (signal.aborted) return;
        await section.tiles?.refresh(signal, "prepare");
        if (signal.aborted) return;
        if (!current) {
          const used = [...this.mounted.values(), ...this.detached].reduce(
            (sum, s) => sum + s.bytes,
            0
          );
          if (used + section.bytes > this.budget) return;
          this.cache.set(id, section);
        }
        section = void 0;
      } catch {
      } finally {
        if (!current && section) releaseSection(section);
      }
    }
  }
};

// src/view/page-curl.ts
function curlGeometry(sheet, sign, vertical, spread) {
  const { width, height } = sheet.getBoundingClientRect();
  const w = vertical ? height : width;
  const h = vertical ? width : height;
  const span = spread ? w / 2 : w;
  const x2 = (u) => sign > 0 ? u : w - u;
  const px = (n) => Math.round(n * 100) / 100 + "px";
  const point = (u, v) => vertical ? px(v) + " " + px(x2(u)) : px(x2(u)) + " " + px(v);
  const matrix = (a, b, c, d, e, f) => "matrix(" + (vertical ? [d, c, b, a, f, e] : [a, b, c, d, e, f]).join(",") + ")";
  return (t, tilt = 0) => {
    const lift = Math.sin(t * Math.PI);
    const center = w - span * t;
    const slope = -Math.min(span * 0.32 / h, 0.28) * tilt * lift;
    const top = center - slope * h / 2, bottom = center + slope * h / 2;
    const k = 2 / (1 + slope * slope);
    function edge(u, v) {
      const distance = (w - u) * k;
      return point(w - distance, v + slope * distance);
    }
    const crease = point(top, 0) + "," + point(bottom, h);
    const origin = x2(spread ? w : 0);
    const direction = spread ? -1 : 1;
    const offset = (origin - top) * k;
    const width2 = span * lift * 0.4;
    return {
      front: {
        clipPath: "polygon(" + point(0, 0) + "," + crease + "," + point(0, h) + ")"
      },
      reveal: {
        clipPath: "polygon(" + point(w, 0) + "," + crease + "," + point(w, h) + ")"
      },
      fold: {
        clipPath: "polygon(" + crease + "," + edge(bottom, h) + "," + edge(top, 0) + ")"
      },
      ink: {
        transform: matrix(
          (1 - k) * direction,
          slope * k * direction * sign,
          slope * k * sign,
          k - 1,
          x2(origin - offset),
          slope * offset
        )
      },
      light: {
        transform: matrix(
          sign * width2 / w,
          0,
          sign * slope,
          1,
          x2(top - width2 / 2),
          0
        ),
        opacity: lift
      }
    };
  };
}
function curlFrames(sheet, sign, vertical, spread) {
  const pose = curlGeometry(sheet, sign, vertical, spread);
  return Array.from(
    { length: 17 },
    (_, i2) => pose((1 - Math.cos(Math.PI * i2 / 16)) / 2)
  );
}

// src/view/page-turn.ts
function copyFlow(article, pages2, offset) {
  const blocks3 = article.children;
  if (blocks3.length < 24 || !pages2.classList.contains("flow-pages"))
    return article.cloneNode(true);
  const vertical = pages2.style.writingMode.startsWith("vertical");
  const reverse = pages2.style.direction === "rtl";
  const view = pages2.parentElement.getBoundingClientRect();
  let lo = 0, hi = blocks3.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    const r = blocks3[mid].getBoundingClientRect();
    const beyond = reverse ? (vertical ? r.bottom - view.top : r.right - view.left) + offset <= 0 : (vertical ? r.top - view.bottom : r.left - view.right) + offset >= 0;
    if (r.width && r.height && beyond) hi = mid;
    else lo = mid + 1;
  }
  if (lo === blocks3.length) return article.cloneNode(true);
  const range = article.ownerDocument.createRange();
  range.selectNodeContents(article);
  range.setEndAfter(blocks3[lo]);
  const copy = article.cloneNode(false);
  copy.appendChild(range.cloneContents());
  return copy;
}
function copyLeaf(pages2, layer, target = 0, bounds) {
  const doc = pages2.ownerDocument;
  const port = pages2.parentElement;
  const copy = port.cloneNode(false);
  const content = pages2.cloneNode(false);
  const panels = /* @__PURE__ */ new Map();
  if (target !== "empty")
    for (const article of pages2.children) {
      if (article.classList.contains("flow")) {
        content.appendChild(copyFlow(article, pages2, target));
        continue;
      }
      const pdf = article.querySelector("[data-pdf-page]");
      const page = article.cloneNode(!pdf);
      if (!pdf && article.classList.contains("fixed")) {
        const source = article.querySelector("[data-fixed-html]")?.shadowRoot;
        const host = page.querySelector("[data-fixed-html]");
        if (source && host && !host.shadowRoot) {
          const shadow2 = host.attachShadow({ mode: "open" });
          for (const child of source.childNodes)
            shadow2.append(child.cloneNode(true));
        }
      }
      if (pdf) {
        const tiles = pdf.cloneNode(false);
        for (const tile of pdf.querySelectorAll("[data-pdf-tile]"))
          tiles.appendChild(tile.cloneNode(true));
        const clip = pdf.parentElement.cloneNode(false);
        clip.appendChild(tiles);
        page.appendChild(clip);
        const panel = article.querySelector(
          "[data-pdf-translation]"
        );
        if (panel) {
          const clone = panel.cloneNode(true);
          page.appendChild(clone);
          panels.set(clone, panel.scrollTop);
        }
      }
      content.appendChild(page);
    }
  copy.append(content);
  const shadow = layer.attachShadow({ mode: "open" });
  for (const style of doc.head.querySelectorAll("style"))
    shadow.append(style.cloneNode(true));
  const root = pages2.getRootNode();
  const overlay = root.getElementById("overlay").cloneNode(!target);
  if (bounds) {
    for (const el of [copy, overlay])
      Object.assign(el.style, {
        position: "absolute",
        left: -bounds.left + "px",
        top: -bounds.top + "px",
        width: "100vw",
        height: "100vh"
      });
  }
  shadow.append(copy, overlay);
  const margin = root.getElementById("page-margin")?.cloneNode(!target);
  if (margin) shadow.append(margin);
  for (const [panel, top] of panels) panel.scrollTop = top;
  copy.scrollLeft = port.scrollLeft;
  copy.scrollTop = port.scrollTop;
  return { port: copy, pages: content, overlay, margin };
}
function turnLayer(parent) {
  const el = parent.ownerDocument.createElement("div");
  el.style.cssText = "position:absolute;inset:0;transform-origin:0 0;overflow:hidden";
  parent.append(el);
  return el;
}
function turnShield(doc) {
  const shield = turnLayer(doc.body);
  shield.dataset.turnShield = "";
  shield.style.cssText += ";position:fixed;z-index:1;user-select:none;touch-action:pinch-zoom;-webkit-touch-callout:none";
  return shield;
}
function foldLight(root, vertical) {
  const light = turnLayer(root);
  light.style.background = `linear-gradient(to ${vertical ? "bottom" : "right"}, transparent,#0001 23%,#fff4 39%,#fff1 45%,#0002 49%,#0005 51%,#0002 63%,transparent)`;
  return light;
}
function canSlideColumns(pages2) {
  const port = pages2.parentElement;
  if (!port.hasAttribute("data-turn-container")) return true;
  const viewport = pages2.ownerDocument.documentElement;
  return pages2.style.writingMode.startsWith("vertical") ? port.clientHeight === viewport.clientHeight : port.clientWidth === viewport.clientWidth;
}
function prepareSlide(pages2, vertical, slide) {
  const doc = pages2.ownerDocument;
  const port = pages2.parentElement;
  const overlay = doc.getElementById("overlay");
  const shield = turnShield(doc);
  const margin = doc.getElementById("page-margin");
  const previous = margin?.cloneNode(true);
  if (previous) {
    previous.removeAttribute("id");
    shield.append(previous);
  }
  const from = pages2.style.transform;
  const overflow = port.style.overflow;
  let motion;
  let marginMotion;
  return {
    play() {
      const timing = { duration: 210, easing: "ease-out" };
      slide.mark(-slide.offset);
      const translate = (offset) => ({
        transform: (vertical ? "translateY(" : "translateX(") + offset + "px)"
      });
      const enter = [translate(-slide.offset), translate(0)];
      if (margin && previous) {
        marginMotion = margin.animate(enter, timing);
        previous.animate([translate(0), translate(slide.offset)], timing);
      }
      if (overlay.firstChild) {
        port.style.overflow = "visible";
        port.append(overlay);
        motion = port.animate(enter, timing);
      } else {
        motion = pages2.animate(
          [{ transform: from }, { transform: pages2.style.transform }],
          timing
        );
      }
      return motion.finished;
    },
    remove() {
      motion?.cancel();
      marginMotion?.cancel();
      if (overlay.parentElement === port) {
        port.after(overlay);
        port.style.overflow = overflow;
      }
      shield.remove();
      if (overlay.style.overflow) slide.mark();
    }
  };
}
function fitTurnSheet(pages2, shield, spread) {
  if (pages2.parentElement.hasAttribute("data-turn-container"))
    return { bounds: void 0, spread };
  const clips = pages2.querySelectorAll("[data-pdf-clip]");
  if (!clips.length) return { bounds: void 0, spread };
  const viewport = pages2.parentElement.getBoundingClientRect();
  const areas = Array.from(
    clips,
    (clip) => visibleRect(clip, viewport)
  ).filter((rect2) => rect2 !== void 0);
  if (!areas.length) return;
  const left = Math.min(...areas.map((r) => r.left));
  const top = Math.min(...areas.map((r) => r.top));
  const right = Math.max(...areas.map((r) => r.right));
  const bottom = Math.max(...areas.map((r) => r.bottom));
  const rect = new DOMRect(left, top, right - left, bottom - top);
  placeLayer(shield, rect);
  if (areas.length > 1) {
    const path = areas.map(
      (r) => `M${r.left - left} ${r.top - top}h${r.width}v${r.height}h-${r.width}Z`
    );
    shield.style.clipPath = `path("${path.join(" ")}")`;
  }
  return { bounds: rect, spread: areas.length > 1 };
}
function turnPaper(pages2) {
  const port = pages2.parentElement;
  return port.style.getPropertyValue("--hb-turn-paper") || pages2.querySelector("article")?.style.backgroundColor || port.style.backgroundColor || port.style.getPropertyValue("--hb-image-paper") || "Canvas";
}
function prepareTurn(pages2, sign, vertical, spread, effect) {
  const doc = pages2.ownerDocument;
  const paper = turnPaper(pages2);
  const shield = turnShield(doc);
  const sheet = fitTurnSheet(pages2, shield, spread);
  if (!sheet) {
    shield.remove();
    return;
  }
  spread = sheet.spread;
  const copy = (layer) => copyLeaf(pages2, layer, 0, sheet.bounds);
  const root = turnLayer(shield);
  root.inert = true;
  const front = turnLayer(root);
  front.style.backgroundColor = paper;
  function remove() {
    for (const animation of root.getAnimations({ subtree: true }))
      animation.cancel();
    shield.remove();
  }
  function prepareMotion() {
    const incoming = turnLayer(root);
    incoming.style.visibility = "hidden";
    incoming.style.backgroundColor = paper;
    if (effect === "cover") incoming.style.boxShadow = "0 0 18px #0003";
    const translate = (offset) => ({
      transform: (vertical ? "translateY" : "translateX") + "(" + offset + "%)"
    });
    const timing = {
      duration: 230,
      easing: "ease-in-out",
      fill: "both"
    };
    return () => {
      copy(incoming);
      incoming.style.visibility = "";
      if (effect === "slide")
        front.animate([translate(0), translate(-sign * 100)], timing);
      return incoming.animate([translate(sign * 100), translate(0)], timing).finished;
    };
  }
  function prepareCurl() {
    const frames = curlFrames(root, sign, vertical, spread);
    const fold = turnLayer(root), ink = turnLayer(fold), light = foldLight(root, vertical);
    fold.style.backgroundColor = paper;
    fold.style.visibility = light.style.visibility = "hidden";
    ink.style.opacity = spread ? "1" : "0.2";
    if (!spread) copy(ink);
    function animate(el, name) {
      return el.animate(
        frames.map((f) => f[name]),
        { duration: 460, fill: "both" }
      );
    }
    return () => {
      if (spread) copy(ink);
      fold.style.visibility = light.style.visibility = "";
      animate(front, "front");
      animate(fold, "fold");
      animate(ink, "ink");
      return animate(light, "light").finished;
    };
  }
  try {
    copy(front);
    return {
      remove,
      play: effect === "curl" ? prepareCurl() : prepareMotion()
    };
  } catch (error) {
    remove();
    throw error;
  }
}
var PageTurn = class {
  constructor(notes, effect) {
    this.notes = notes;
    this.effect = effect;
    this.playing = false;
  }
  get enabled() {
    return this.effect === "curl" || this.effect === "cover" || this.effect === "slide";
  }
  cancel() {
    this.stop?.();
  }
  // A new touch can skip an animation, but must not uncover a pending update.
  interrupt() {
    if (this.playing) this.cancel();
  }
  async play(pages2, sign, spread, update, slide) {
    const doc = pages2.ownerDocument;
    const effect = this.effect;
    if (doc.hidden || !pages2.animate || !doc.documentElement.clientWidth || !doc.documentElement.clientHeight || doc.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return update();
    const vertical = pages2.style.writingMode.startsWith("vertical");
    let turn;
    try {
      turn = slide ? prepareSlide(pages2, vertical, slide) : prepareTurn(pages2, sign, vertical, spread, effect);
    } catch {
      return update();
    }
    if (!turn) return update();
    this.notes.hidden = true;
    const cleanup = () => {
      if (this.stop !== cleanup) return;
      this.stop = void 0;
      this.playing = false;
      turn.remove();
      this.notes.hidden = false;
    };
    this.stop = cleanup;
    try {
      await update();
    } catch (error) {
      cleanup();
      throw error;
    }
    if (this.stop !== cleanup) return;
    try {
      this.playing = true;
      turn.play().then(cleanup, cleanup);
    } catch {
      cleanup();
    }
  }
};

// src/view/page-drag.ts
function dragPage(pages2, o) {
  const doc = pages2.ownerDocument, win = doc.defaultView.parent;
  const port = pages2.parentElement, overlay = doc.getElementById("overlay");
  const margin = doc.getElementById("page-margin");
  const vertical = pages2.style.writingMode.startsWith("vertical");
  const translate = (n, unit = "px") => (vertical ? "translateY(" : "translateX(") + n + unit + ")";
  const controller = new AbortController(), { signal } = controller;
  const effect = doc.hidden || win.matchMedia("(prefers-reduced-motion: reduce)").matches ? "none" : o.effect;
  const slideColumns = effect === "slide" && canSlideColumns(pages2);
  const direct = o.offset !== void 0 && slideColumns;
  const original = pages2.style.transform;
  let progress = 0, tilt = 0, raf = 0;
  let shield;
  let render;
  let complete;
  let phase = "dragging";
  function reset() {
    if (direct) pages2.style.transform = original;
    port.style.transform = overlay.style.transform = "";
    if (margin) margin.style.transform = "";
  }
  function cancel() {
    if (signal.aborted) return;
    controller.abort();
    win.cancelAnimationFrame(raf);
    complete?.();
    if (phase !== "settled") reset();
    shield?.remove();
    o.release();
  }
  win.document.addEventListener(
    "visibilitychange",
    () => {
      if (win.document.hidden) cancel();
    },
    { signal }
  );
  async function prepare() {
    if (!effect || effect === "none") return;
    shield = turnShield(doc);
    if (direct) {
      const next = margin?.cloneNode(false);
      if (next) {
        next.removeAttribute("id");
        next.style.transform = translate(-o.offset);
        shield.append(next);
        o.previewMargin(next);
      }
      render = (p) => {
        const shift2 = translate(o.offset * p);
        pages2.style.transform = original + " " + shift2;
        overlay.style.transform = shift2;
        if (margin && next) {
          margin.style.transform = shift2;
          next.style.transform = translate(o.offset * (p - 1));
        }
      };
      return;
    }
    const sheet = fitTurnSheet(pages2, shield, o.spread);
    if (!sheet) {
      shield.remove();
      return;
    }
    const { bounds, spread } = sheet;
    const root = turnLayer(shield);
    root.inert = true;
    root.style.visibility = "hidden";
    const paper = turnPaper(pages2);
    const front = effect === "slide" && (bounds || !slideColumns) ? turnLayer(root) : void 0;
    if (front) {
      front.style.backgroundColor = paper;
      copyLeaf(pages2, front, 0, bounds);
    }
    const incoming = turnLayer(root);
    incoming.style.backgroundColor = paper;
    const stage = turnLayer(incoming);
    stage.style.visibility = "hidden";
    const face = copyLeaf(pages2, stage, o.offset ?? "empty", bounds);
    if (o.offset !== void 0) {
      face.pages.style.transform = original + " " + translate(o.offset);
    }
    let back;
    if (effect === "curl") {
      const pose = curlGeometry(root, o.sign, vertical, spread);
      const fold = turnLayer(root), ink = turnLayer(fold);
      const light = foldLight(root, vertical);
      fold.style.backgroundColor = paper;
      ink.style.opacity = spread ? "1" : "0.2";
      if (spread) back = ink;
      else copyLeaf(pages2, ink, 0, bounds);
      render = (p, bias) => {
        const f = pose(p, bias);
        incoming.style.clipPath = f.reveal.clipPath;
        fold.style.clipPath = f.fold.clipPath;
        ink.style.transform = f.ink.transform;
        light.style.transform = f.light.transform;
        light.style.opacity = String(f.light.opacity);
      };
    } else {
      if (effect === "cover") incoming.style.boxShadow = "0 0 18px #0003";
      render = (p) => {
        if (effect === "slide") {
          const shift2 = translate(-o.sign * p * 100, "%");
          if (front) front.style.transform = shift2;
          else {
            port.style.transform = overlay.style.transform = shift2;
            if (margin) margin.style.transform = shift2;
          }
        }
        incoming.style.transform = translate(o.sign * (1 - p) * 100, "%");
      };
    }
    render(progress, tilt);
    root.style.visibility = "";
    if (!await o.prepare(face, signal) || signal.aborted || phase === "returning")
      return;
    if (face.margin) o.previewMargin(face.margin);
    if (back) copyLeaf(face.pages, back);
    stage.style.visibility = "";
  }
  const ready = prepare().catch(() => {
  });
  function settle(commit) {
    return new Promise((resolve) => {
      const from = progress, fromTilt = tilt, target = commit ? 1 : 0;
      complete = () => {
        win.cancelAnimationFrame(raf);
        if (!signal.aborted) render?.(target, 0);
        resolve();
      };
      if (signal.aborted || phase === "interrupted" || !render || from === target || doc.hidden)
        return complete();
      const duration = Math.max(
        70,
        Math.abs(target - from) * (effect === "curl" ? 310 : 210)
      );
      const start = win.performance.now();
      function tick(now) {
        if (signal.aborted) return resolve();
        const p = Math.min(1, Math.max(0, (now - start) / duration));
        const ease = 1 - (1 - p) ** 2;
        render(from + (target - from) * ease, fromTilt * (1 - ease));
        if (p < 1) raf = win.requestAnimationFrame(tick);
        else resolve();
      }
      raf = win.requestAnimationFrame(tick);
    });
  }
  return {
    seek(p, bias) {
      if (signal.aborted || phase !== "dragging") return;
      progress = p;
      tilt = bias;
      render?.(p, bias);
    },
    finish(commit) {
      if (signal.aborted || phase !== "dragging") return;
      if (!commit) {
        phase = "returning";
        if (render) void settle(false).then(cancel);
        else cancel();
        return;
      }
      phase = "committing";
      const settled = ready.then(() => settle(true)).then(() => {
        complete = void 0;
        if (signal.aborted) return;
        if (!direct) reset();
        else {
          overlay.style.transform = "";
          if (margin) margin.style.transform = "";
        }
        phase = "settled";
      });
      void o.commit(settled, signal).catch(o.failure).finally(cancel);
    },
    interrupt() {
      if (phase === "returning" || phase === "dragging") return cancel();
      if (phase !== "committing") return;
      phase = "interrupted";
      complete?.();
    },
    cancel
  };
}

// src/view/touch-controls.ts
var slop = 8;
var holdMs = 380;
var interactive = "a,button,input,textarea,select,img,svg,[data-retry],[data-translation],[data-pdf-translation]";
function bindTouchControls(port, options) {
  const doc = port.ownerDocument;
  const win = doc.defaultView.parent;
  const { signal, selection } = options;
  let enabled = false, vertical = false, reverse = false, custom = false, includeMouse = false;
  let pointer;
  let x2 = 0, y = 0, width = 0, height = 0;
  let pending = 0, timer = 0, lastTime = 0, lastMotion = 0, lastDistance = 0;
  let progress = 0, velocity = 0, sign = 0;
  let currentX = 0, currentY = 0;
  let drag;
  let selecting = false, mouseDrag = false, blocked = false, interrupted = false, moved = false;
  const listeners = { capture: true, signal };
  function paint() {
    pending = 0;
    if (selecting) selection.move(currentX, currentY);
    if (!drag) return;
    const cross = vertical ? currentX : currentY;
    const start = vertical ? x2 : y;
    const length = vertical ? width : height;
    const tilt = (cross / length - 0.5) * 1.7 - (cross - start) / length * 0.8;
    drag.seek(progress, Math.max(-1, Math.min(1, tilt)));
  }
  function stop() {
    win.clearTimeout(timer);
    win.cancelAnimationFrame(pending);
    pending = 0;
    pointer = void 0;
    selecting = false;
    mouseDrag = false;
    drag = void 0;
  }
  function cancel() {
    drag?.cancel();
    if (selecting) selection.clear();
    if (pointer !== void 0) blocked = true;
    stop();
  }
  function beginSelection(e, handle) {
    selecting = selection.begin(x2, y, handle);
    if (selecting && e.isTrusted) port.setPointerCapture(e.pointerId);
    blocked = true;
  }
  function down(e) {
    if (!e.isPrimary) return cancel();
    cancel();
    const touch = e.pointerType === "touch";
    const mouse = includeMouse && e.pointerType === "mouse";
    const native = doc.getSelection()?.isCollapsed === false;
    port.toggleAttribute("data-touch-selection", custom && (touch || mouse));
    blocked = false;
    if (!custom && !enabled) return;
    blocked = touch && (native || e.button !== 0);
    const el = elementOf(e.composedPath()[0]);
    const handle = el?.closest("[data-selection-handle]")?.dataset.selectionHandle;
    const shield = enabled && el?.closest("[data-turn-shield]");
    if (mouse && e.button === 0 && !e.ctrlKey && el && !el.closest(interactive) && port.contains(e.target)) {
      x2 = currentX = e.clientX;
      y = currentY = e.clientY;
      if (selection.beginMouse(x2, y, e.shiftKey ? "extend" : "drag")) {
        pointer = e.pointerId;
        selecting = mouseDrag = true;
        interrupted = moved = false;
        sign = 0;
        if (e.shiftKey) {
          blocked = true;
          paint();
        }
      }
      return;
    }
    const dismiss = selection.active && !handle;
    if (dismiss) {
      selection.clear();
      if (!touch || !enabled) blocked = true;
    }
    if (!touch || blocked || !el || !handle && !shield && !port.contains(e.target))
      return;
    x2 = currentX = e.clientX;
    y = currentY = e.clientY;
    width = Math.max(1, port.clientWidth);
    height = Math.max(1, port.clientHeight);
    pointer = e.pointerId;
    lastMotion = lastTime = e.timeStamp;
    sign = lastDistance = velocity = progress = 0;
    moved = false;
    interrupted = !!shield;
    if (shield) {
      if (e.isTrusted) port.setPointerCapture(e.pointerId);
      options.interrupt();
      blocked = true;
    } else if (handle) {
      beginSelection(e, handle);
    } else if (dismiss) {
      blocked = true;
    } else if (custom && !el.closest(interactive)) {
      timer = win.setTimeout(() => {
        if (pointer !== e.pointerId || moved) return;
        beginSelection(e);
      }, holdMs);
    }
  }
  function move(e) {
    if (pointer !== e.pointerId) return;
    if (vertical ? currentY !== e.clientY : currentX !== e.clientX)
      lastMotion = e.timeStamp;
    currentX = e.clientX;
    currentY = e.clientY;
    const dx = currentX - x2, dy = currentY - y;
    if (mouseDrag && !moved) {
      if (Math.hypot(dx, dy) < 2) return;
      moved = blocked = true;
      if (e.isTrusted && e.type === "pointermove")
        port.setPointerCapture(e.pointerId);
    }
    const along = vertical ? dy : dx;
    if (!selecting && !moved) {
      if (Math.hypot(dx, dy) < slop) return;
      moved = true;
      blocked = true;
      win.clearTimeout(timer);
      if (!enabled || Math.abs(along) <= Math.abs(vertical ? dx : dy) * 1.15)
        return;
      sign = along < 0 ? 1 : -1;
    } else if (sign && sign * along >= slop) {
      drag?.cancel();
      drag = void 0;
      sign = -sign;
      lastTime = e.timeStamp;
      lastDistance = velocity = 0;
    }
    if (sign && !drag) {
      drag = options.begin(sign * (reverse ? -1 : 1) > 0 ? 1 : -1);
      if (drag && e.isTrusted && e.type === "pointermove" && !port.hasPointerCapture(e.pointerId))
        port.setPointerCapture(e.pointerId);
    }
    if (!drag && !selecting) return;
    if (drag) {
      const distance = -sign * along;
      const elapsed = e.timeStamp - lastTime;
      if (elapsed >= 12 && distance !== lastDistance) {
        velocity = (distance - lastDistance) / elapsed;
        lastDistance = distance;
        lastTime = e.timeStamp;
      }
      progress = Math.max(
        0,
        Math.min(1, distance / (vertical ? height : width))
      );
    }
    if (!pending) pending = win.requestAnimationFrame(paint);
  }
  function up(e) {
    if (e.pointerId !== pointer) return;
    if (!selecting || e.clientX !== currentX || e.clientY !== currentY) move(e);
    if (pending) {
      win.cancelAnimationFrame(pending);
      paint();
    }
    if (selecting) selection.finish();
    if (interrupted && !moved && e.timeStamp - lastTime < holdMs)
      options.retap(currentX, currentY);
    const speed = e.timeStamp - lastMotion > 80 ? 0 : velocity;
    drag?.finish(
      speed > -0.3 && (progress >= 0.25 || speed >= 0.35 && progress >= 0.06)
    );
    stop();
  }
  doc.addEventListener("pointerdown", down, listeners);
  doc.addEventListener("pointermove", move, listeners);
  doc.addEventListener("pointerup", up, listeners);
  doc.addEventListener("pointercancel", cancel, listeners);
  doc.addEventListener(
    "dblclick",
    (e) => {
      if (!includeMouse || blocked || e.button !== 0 || !port.contains(e.target))
        return;
      const el = elementOf(e.composedPath()[0]);
      if (!el || el.closest(interactive)) return;
      if (selection.beginMouse(e.clientX, e.clientY, "word"))
        e.preventDefault();
    },
    listeners
  );
  doc.addEventListener(
    "copy",
    (e) => {
      const value = selection.value;
      if (!includeMouse || !value || !e.clipboardData) return;
      e.clipboardData.setData("text/plain", value.displayText ?? value.text);
      e.preventDefault();
    },
    listeners
  );
  doc.addEventListener(
    "lostpointercapture",
    (e) => {
      if (pointer === e.pointerId && e.target === port) cancel();
    },
    listeners
  );
  doc.addEventListener(
    "click",
    (e) => {
      if (!e.detail) return;
      if (!blocked) {
        if (!enabled || e.detail < 2 || e.button !== 0 || e.defaultPrevented || !elementOf(e.target)?.closest("[data-turn-shield]"))
          return;
        options.interrupt();
        options.retap(e.clientX, e.clientY);
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    listeners
  );
  doc.addEventListener(
    "contextmenu",
    (e) => {
      if (custom && port.hasAttribute("data-touch-selection"))
        e.preventDefault();
    },
    listeners
  );
  function touchMove(e) {
    if ((selecting || drag) && e.cancelable) e.preventDefault();
  }
  win.document.addEventListener("visibilitychange", cancel, { signal });
  signal.addEventListener("abort", cancel, { once: true });
  return {
    cancel,
    configure(gesture, settings, axis, rtl, scrolling) {
      const color = settings?.color;
      if (enabled !== gesture || vertical !== axis || reverse !== rtl || includeMouse !== !!settings?.includeMouse || custom !== !!color)
        cancel();
      if (color && !custom)
        doc.addEventListener("touchmove", touchMove, {
          ...listeners,
          passive: false
        });
      else if (!color && custom)
        doc.removeEventListener("touchmove", touchMove, true);
      enabled = gesture;
      vertical = axis;
      reverse = rtl;
      custom = !!color;
      includeMouse = custom && !!settings?.includeMouse;
      if (color) selection.setColor(color);
      else {
        port.removeAttribute("data-touch-selection");
        selection.clear();
      }
      port.style.touchAction = enabled ? (scrolling ? vertical ? "pan-x " : "pan-y " : "") + "pinch-zoom" : "";
      port.style.overscrollBehavior = enabled || custom ? "contain" : "";
    }
  };
}

// src/view/selection-drag.ts
var edgeHeight = 36;
function edgeAt(y, height, pressY) {
  if (pressY !== void 0 && Math.abs(y - pressY) < 8) return;
  return y <= edgeHeight ? -1 : y >= height - edgeHeight ? 1 : void 0;
}
function visibleEnd(pages2, direction) {
  const doc = pages2.ownerDocument, range = doc.createRange();
  const view = pages2.parentElement.getBoundingClientRect();
  const visible = (r) => r.width > 0 && r.height > 0 && r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom;
  const fixed = pages2.querySelectorAll("[data-fixed-html]");
  const root = fixed[direction < 0 ? 0 : fixed.length - 1]?.shadowRoot?.lastElementChild;
  const walker = doc.createTreeWalker(root ?? pages2, 4);
  let found;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim() || n.parentElement?.closest(generated)) continue;
    range.selectNodeContents(n);
    if (Array.from(range.getClientRects()).some(visible)) {
      found = n;
      if (direction < 0) break;
    }
  }
  if (!found) return;
  let lo = 0, hi = found.length;
  while (hi - lo > 1) {
    const mid = lo + hi >>> 1;
    range.setStart(found, direction > 0 ? mid : lo);
    range.setEnd(found, direction > 0 ? hi : mid);
    const hit = Array.from(range.getClientRects()).some(visible);
    if (direction > 0 ? hit : !hit) lo = mid;
    else hi = mid;
  }
  return { node: found, index: direction > 0 ? hi : lo };
}
var SelectionOrigin = class _SelectionOrigin {
  constructor(id, offset, at) {
    this.id = id;
    this.offset = offset;
    this.at = at;
    this.runs = /* @__PURE__ */ new Map();
    this.outside = "";
    this.outsideDisplay = "";
    this.before = false;
  }
  static capture(node, index, options) {
    const el = elementOf(node);
    const host = node.getRootNode().host ?? el;
    const id = host?.closest("[data-shard]")?.dataset.shard;
    const section = id && options.mounted.get(id);
    const at = pointAt(node, index, options.shards());
    if (!id || !section || !at) return;
    return new _SelectionOrigin(
      id,
      (section.textStart || 0) + boundaryText(node, index, section.textRoot ?? section.el),
      at
    );
  }
  finish() {
    this.runs.clear();
  }
  remember(mounted) {
    for (const [id, section] of mounted) {
      const base = section.textStart || 0;
      const root = section.textRoot ?? section.el;
      const text = sourceText(root);
      const display = sourceText(root, void 0, true);
      const prior = this.runs.get(id);
      if (!prior) this.runs.set(id, { base, text, display });
      else {
        const start = Math.min(base, prior.base);
        const merge = (old, value) => old.slice(0, base - start) + value + old.slice(Math.max(0, base + value.length - prior.base));
        this.runs.set(id, {
          base: start,
          text: merge(prior.text, text),
          display: merge(prior.display, display)
        });
      }
    }
  }
  restore(pages2, mounted, shards, root = pages2) {
    const home = mounted.get(this.id);
    const base = home?.textStart || 0;
    if (home && this.offset >= base && this.offset <= base + sourceText(home.textRoot ?? home.el).length) {
      this.outside = this.outsideDisplay = "";
      return domPoint(home.textRoot ?? home.el, this.at);
    }
    const origin = shards.findIndex((s) => s.id === this.id);
    const first = shards.findIndex((s) => mounted.has(s.id));
    this.before = origin < first || origin === first && this.offset < base;
    const step = this.before ? 1 : -1;
    const parts = [];
    const visible = [];
    for (let i2 = origin; shards[i2]; i2 += step) {
      const id = shards[i2].id, run = this.runs.get(id);
      const section = mounted.get(id);
      if (run) {
        let from = run.base, to = run.base + run.text.length;
        if (i2 === origin) {
          if (this.before) from = this.offset;
          else to = this.offset;
        }
        if (section) {
          const start2 = section.textStart || 0;
          if (this.before) to = start2;
          else from = start2 + sourceText(section.textRoot ?? section.el).length;
        }
        const start = Math.max(0, from - run.base);
        const end = Math.max(0, to - run.base);
        parts.push(run.text.slice(start, end));
        visible.push(run.display.slice(start, end));
      }
      if (section) break;
    }
    this.outside = (this.before ? parts : parts.reverse()).join("");
    this.outsideDisplay = (this.before ? visible : visible.reverse()).join("");
    const walker = pages2.ownerDocument.createTreeWalker(root, 4);
    let boundary2;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || node.parentElement?.closest(generated))
        continue;
      boundary2 = node;
      if (this.before) break;
    }
    if (boundary2)
      return {
        node: boundary2,
        index: this.before ? 0 : boundary2.textContent.length
      };
  }
  extend(local) {
    if (!this.outside) return local;
    const join = (outside2, inside) => this.before ? outside2 + inside : inside + outside2;
    const text = join(this.outside, local.text);
    const displayText = join(
      this.outsideDisplay,
      local.displayText ?? local.text
    );
    return {
      range: this.before ? { start: this.at, end: local.range.end } : { start: local.range.start, end: this.at },
      text,
      ...text === displayText ? {} : { displayText }
    };
  }
};
function trackSelectionDrag(frame, pages2, options) {
  const {
    delayMs,
    mounted,
    shards,
    nativeEvents,
    canStep,
    step,
    emit,
    refresh
  } = options;
  const doc = pages2.ownerDocument, win = frame.ownerDocument.defaultView;
  const port = pages2.parentElement;
  const sel = doc.getSelection();
  let origin;
  let edge, timer;
  let dragging = false, turning = false;
  let end;
  let pressY, pointerY;
  let initial;
  const abort = new AbortController();
  const { signal } = abort;
  const css = doc.createElement("style");
  css.textContent = "#port:not([data-touch-selection]):has(#pages:active){overflow:hidden!important}body:active:not(:has(img:active,svg:active,a:active,[data-fixed-html]:active)) > [data-selection-edge]{pointer-events:auto!important}";
  doc.head.append(css);
  function target(side) {
    const el = doc.createElement("div");
    el.dataset.selectionEdge = side;
    el.style.cssText = "pointer-events:none;position:fixed;z-index:1;left:0;right:0;height:" + edgeHeight + "px;" + side + ":0";
    if (side === "top") doc.body.prepend(el);
    else doc.body.append(el);
    return el;
  }
  const top = nativeEvents ? void 0 : target("top");
  const bottom = nativeEvents ? void 0 : target("bottom");
  function hitArea() {
    if (sel.focusNode === top) return -1;
    if (sel.focusNode === bottom) return 1;
  }
  function cancel() {
    if (timer !== void 0) {
      win.clearTimeout(timer);
      timer = void 0;
      emit(void 0);
    }
    end = edge = void 0;
  }
  function stop() {
    cancel();
    dragging = false;
    pressY = pointerY = initial = void 0;
  }
  function reset() {
    stop();
    origin = void 0;
  }
  function setEnd(anchor, focus) {
    end = focus;
    sel.setBaseAndExtent(anchor.node, anchor.index, focus.node, focus.index);
  }
  async function turn(direction) {
    update();
    if (edge !== direction || timer === void 0) return;
    if (!sel.anchorNode || !canStep(direction)) return cancel();
    origin ??= SelectionOrigin.capture(
      sel.anchorNode,
      sel.anchorOffset,
      options
    );
    if (!origin) return cancel();
    initial = void 0;
    const saved = origin;
    saved.remember(mounted);
    turning = true;
    timer = void 0;
    emit(void 0);
    try {
      await step(direction);
      if (signal.aborted || saved !== origin) return;
      const anchor = saved.restore(pages2, mounted, shards());
      const focus = visibleEnd(pages2, direction);
      if (anchor && focus) setEnd(anchor, focus);
    } finally {
      turning = false;
      refresh();
    }
  }
  function update() {
    if (turning) return;
    const active = frame.matches(":active");
    if (!active) {
      const side = hitArea();
      if (side && sel.anchorNode && pages2.contains(sel.anchorNode)) {
        const focus = side === edge && end ? end : visibleEnd(pages2, side);
        if (focus)
          setEnd({ node: sel.anchorNode, index: sel.anchorOffset }, focus);
      }
      origin?.finish();
      stop();
      if (sel.isCollapsed) origin = void 0;
      return;
    }
    if (!dragging) {
      origin = void 0;
      dragging = true;
    }
    if (sel.isCollapsed && initial && !origin && sel.focusNode && pages2.contains(initial.node) && pages2.contains(sel.focusNode) && (initial.node !== sel.focusNode || initial.index !== sel.focusOffset))
      sel.setBaseAndExtent(
        initial.node,
        initial.index,
        sel.focusNode,
        sel.focusOffset
      );
    if (sel.isCollapsed || !sel.anchorNode || !pages2.contains(sel.anchorNode))
      return cancel();
    let direction;
    if (nativeEvents) {
      if (pointerY !== void 0)
        direction = edgeAt(pointerY, port.clientHeight, pressY);
    } else {
      if (sel.focusNode === end?.node && sel.focusOffset === end.index) return;
      direction = hitArea();
    }
    if (direction !== edge) {
      cancel();
      if (!direction || !canStep(direction)) return;
      edge = direction;
      const focus = visibleEnd(pages2, direction);
      if (!focus) return;
      setEnd({ node: sel.anchorNode, index: sel.anchorOffset }, focus);
      if (sel.isCollapsed) return;
      const pending = direction;
      timer = win.setTimeout(
        () => void turn(pending).catch(() => reset()),
        delayMs
      );
      emit({ direction: direction > 0 ? "next" : "previous", delayMs });
    } else if (end && (sel.focusNode !== end.node || sel.focusOffset !== end.index)) {
      setEnd({ node: sel.anchorNode, index: sel.anchorOffset }, end);
    }
  }
  if (nativeEvents) {
    doc.addEventListener(
      "pointerdown",
      (e) => {
        reset();
        pressY = e.clientY;
      },
      { signal }
    );
    doc.addEventListener(
      "pointermove",
      (e) => {
        if (!(e.buttons & 1)) return;
        if (pointerY === void 0 && sel.anchorNode && pages2.contains(sel.anchorNode))
          initial = { node: sel.anchorNode, index: sel.anchorOffset };
        pointerY = e.clientY;
        refresh();
      },
      { signal }
    );
    doc.addEventListener(
      "pointerup",
      () => {
        stop();
        refresh();
      },
      { signal }
    );
    doc.addEventListener("pointercancel", reset, { signal });
  }
  frame.ownerDocument.addEventListener("visibilitychange", stop, { signal });
  return {
    update,
    reset,
    read() {
      const local = readSelection(doc, shards());
      return local && origin ? origin.extend(local) : local;
    },
    dispose() {
      abort.abort();
      win.clearTimeout(timer);
      css.remove();
      top?.remove();
      bottom?.remove();
    }
  };
}

// src/view/touch-selection.ts
var gripRadius = 9;
var magnification = 1.35;
function fixedCaret(shadow, x2, y) {
  const target = shadow.elementFromPoint(x2, y);
  if (!target || target.getRootNode() !== shadow) return;
  const doc = shadow.ownerDocument;
  const walker = doc.createTreeWalker(target, 4);
  const range = doc.createRange();
  const hit = (r) => r.width && r.height && r.left <= x2 && x2 <= r.right && r.top - 4 <= y && y <= r.bottom + 4;
  let node;
  while (node = walker.nextNode()) {
    if (!node.length) continue;
    range.selectNodeContents(node);
    if (!Array.from(range.getClientRects()).some(hit)) continue;
    let lo = 0, hi = node.length - 1;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      range.setEnd(node, mid + 1);
      if (Array.from(range.getClientRects()).some(hit)) hi = mid;
      else lo = mid + 1;
    }
    const end = Math.min(
      node.length,
      lo + (node.data.codePointAt(lo) > 65535 ? 2 : 1)
    );
    range.setStart(node, lo);
    range.setEnd(node, end);
    const r = range.getBoundingClientRect();
    const style = doc.defaultView.getComputedStyle(node.parentElement);
    const after = style.writingMode.startsWith("vertical") ? y > r.top + r.height / 2 : x2 > r.left + r.width / 2;
    return { node, offset: after !== (style.direction === "rtl") ? end : lo };
  }
}
function caret(doc, x2, y) {
  const shadow = doc.elementFromPoint(x2, y)?.shadowRoot;
  const at = doc.caretPositionFromPoint?.(
    x2,
    y,
    shadow ? { shadowRoots: [shadow] } : void 0
  );
  const range = !at && doc.caretRangeFromPoint?.(x2, y);
  const node = at?.offsetNode ?? (range && range.startContainer);
  if (shadow && (!node || node.nodeType !== 3 || node.getRootNode() !== shadow))
    return fixedCaret(shadow, x2, y);
  if (!node || node.nodeType !== 3 || !node.textContent?.length) return;
  const el = node.parentElement;
  if (!el || el.closest(generated) || !(el.closest("article[data-shard]") || shadow && node.getRootNode() === shadow))
    return;
  return {
    node,
    offset: at?.offset ?? (range ? range.startOffset : 0)
  };
}
function wordAt(doc, x2, y) {
  const point = caret(doc, x2, y);
  if (!point) return;
  const { node, offset } = point;
  const range = doc.createRange();
  for (const index of [offset, offset - 1]) {
    if (index < 0 || index >= node.length) continue;
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const box = range.getBoundingClientRect();
    if (x2 < box.left - 1 || x2 > box.right + 1 || y < box.top - 5 || y > box.bottom + 5)
      continue;
    const segment = words?.segment(node.data).containing(index);
    if (segment) {
      range.setStart(node, segment.index);
      range.setEnd(node, segment.index + segment.segment.length);
    } else {
      const start = /[\uDC00-\uDFFF]/.test(node.data[index]) ? index - 1 : index;
      range.setStart(node, Math.max(0, start));
      range.setEnd(
        node,
        Math.min(
          node.length,
          start + (node.data.codePointAt(start) > 65535 ? 2 : 1)
        )
      );
    }
    if (range.toString().trim()) return range;
  }
}
var words = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(void 0, { granularity: "word" }) : void 0;
function lineRects(range) {
  if (range.startContainer === range.endContainer)
    return Array.from(range.getClientRects());
  const doc = range.startContainer.ownerDocument;
  const walker = doc.createTreeWalker(range.commonAncestorContainer, 4);
  walker.currentNode = range.startContainer;
  const part = doc.createRange();
  const rects = [];
  do {
    const node = walker.currentNode;
    if (!node.parentElement?.closest(generated)) {
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      if (!part.collapsed) rects.push(...part.getClientRects());
    }
    if (node === range.endContainer) break;
  } while (walker.nextNode());
  return rects;
}
function touchSelection(frame, pages2, navigation2, onError) {
  const { shards, mounted, refresh, emit, canStep, delayMs } = navigation2;
  const win = frame.ownerDocument.defaultView;
  const doc = pages2.ownerDocument;
  const root = doc.createElement("div");
  root.dataset.customSelection = "";
  root.style.cssText = "position:fixed;inset:0;z-index:2;pointer-events:none;overflow:hidden;user-select:none";
  root.style.setProperty("--grip-size", 2 * gripRadius + "px");
  root.setAttribute("aria-hidden", "true");
  const marks = doc.createElement("div");
  marks.style.cssText = "position:absolute;inset:0;opacity:.28";
  function handle(edge2) {
    const el = doc.createElement("div");
    el.dataset.selectionHandle = edge2;
    return el;
  }
  const start = handle("start"), end = handle("end");
  const centers = {
    start: { x: 0, y: 0, height: 0 },
    end: { x: 0, y: 0, height: 0 }
  };
  root.append(marks);
  let mouse = false;
  let selected, origin;
  let edge;
  let value;
  let lens;
  let dx = 0, dy = 0;
  let carried;
  let pageDelta = 0;
  let pressY = 0;
  let boundary2;
  let timer;
  let turning = false, released = false;
  let lastX = 0, lastY = 0;
  let visible;
  function draw() {
    const width = frame.clientWidth, height = frame.clientHeight;
    const rects = lineRects(selected).filter(
      (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.left < width && r.top < height
    );
    if (!rects.length) return false;
    const left = Math.max(0, Math.min(...rects.map((r) => r.left)));
    const top = Math.max(0, Math.min(...rects.map((r) => r.top)));
    visible = {
      left,
      top,
      width: Math.min(width, Math.max(...rects.map((r) => r.right))) - left,
      height: Math.min(height, Math.max(...rects.map((r) => r.bottom))) - top
    };
    marks.replaceChildren(
      ...rects.map((r) => {
        const el = doc.createElement("i");
        el.style.cssText = "position:absolute;background:currentColor;left:" + r.left + "px;top:" + r.top + "px;width:" + r.width + "px;height:" + r.height + "px";
        return el;
      })
    );
    if (lens)
      lens.contents.lastElementChild.replaceWith(marks.cloneNode(true));
    const first = rects[0], last = rects[rects.length - 1];
    const rtl = pages2.style.direction === "rtl";
    for (const [el, center, r, left2] of [
      [start, centers.start, first, !rtl],
      [end, centers.end, last, rtl]
    ]) {
      el.style.display = carried && el.dataset.selectionHandle !== edge ? "none" : "";
      center.x = left2 ? r.left : r.right;
      center.y = r.top + r.height / 2;
      center.height = r.height;
      const x2 = center.x + (left2 ? -gripRadius : gripRadius);
      const above = r.bottom + 2 * gripRadius - 2 > height;
      const y = above ? r.top - gripRadius + 2 : r.bottom + gripRadius - 2;
      el.toggleAttribute("data-left", left2);
      el.toggleAttribute("data-above", above);
      el.style.left = Math.max(gripRadius, Math.min(width - gripRadius, x2)) + "px";
      el.style.top = Math.max(gripRadius, Math.min(height - gripRadius, y)) + "px";
    }
    if (!root.isConnected) doc.body.append(root);
    return true;
  }
  function magnify(x2, y, moving) {
    if (mouse) return;
    const width = frame.clientWidth, height = frame.clientHeight;
    const size = Math.min(112, width, height);
    if (!lens) {
      const glass2 = doc.createElement("div");
      glass2.inert = true;
      glass2.dataset.selectionLens = "";
      glass2.style.width = glass2.style.height = size + "px";
      const contents2 = doc.createElement("div");
      contents2.style.cssText = "position:absolute;transform-origin:0 0;width:" + width + "px;height:" + height + "px";
      const paper = doc.createElement("div");
      paper.style.cssText = "position:absolute;inset:0";
      paper.style.color = doc.defaultView.getComputedStyle(pages2).color;
      paper.style.background = pages2.querySelector("article")?.style.background || pages2.parentElement.style.background;
      glass2.style.background = paper.style.background || "Canvas";
      contents2.append(paper, marks.cloneNode(true));
      glass2.append(contents2);
      root.append(glass2);
      copyLeaf(pages2, paper);
      lens = { glass: glass2, contents: contents2 };
    }
    const { glass, contents } = lens;
    const left = Math.max(0, Math.min(x2 - size / 2, width - size));
    const top = y > size + 38 ? y - size - 34 : Math.min(height - size, y + 40);
    glass.style.transform = "translate(" + left + "px," + top + "px)";
    const focus = moving ? centers[moving] : { x: x2, y, height: 0 };
    glass.style.setProperty(
      "--caret-height",
      focus.height * magnification + "px"
    );
    contents.style.transform = "translate(" + (size / 2 - focus.x * magnification) + "px," + (size / 2 - focus.y * magnification) + "px) scale(" + magnification + ")";
  }
  function stopCountdown() {
    if (timer !== void 0) {
      win.clearTimeout(timer);
      timer = void 0;
      emit(void 0);
    }
    boundary2 = void 0;
  }
  function release() {
    stopCountdown();
    origin = void 0;
    root.removeAttribute("data-adjusting");
    lens?.glass.remove();
    lens = void 0;
  }
  function clear() {
    if (!selected && !value && !origin && !root.isConnected) return;
    release();
    selected = value = void 0;
    carried = void 0;
    pageDelta = 0;
    turning = released = false;
    root.remove();
    marks.replaceChildren();
    refresh();
  }
  function finish() {
    if (turning) {
      released = true;
      return;
    }
    release();
    const data = selected && readRange(selected, shards());
    if (!data) return clear();
    value = {
      ...carried ? carried.extend(data) : data,
      rect: hostRect(frame, visible)
    };
    refresh();
  }
  async function turn(direction) {
    if (!origin || boundary2 !== direction || timer === void 0) return;
    timer = void 0;
    emit(void 0);
    if (!canStep(direction)) return;
    edge ??= direction > 0 ? "end" : "start";
    const forward = edge === "end";
    carried ??= SelectionOrigin.capture(
      forward ? origin.startContainer : origin.endContainer,
      forward ? origin.startOffset : origin.endOffset,
      navigation2
    );
    if (!carried) return;
    const saved = carried;
    saved.remember(mounted);
    turning = true;
    lens?.glass.remove();
    lens = void 0;
    root.style.visibility = "hidden";
    try {
      await navigation2.step(direction);
      if (carried !== saved) return;
      const focus = visibleEnd(pages2, forward ? 1 : -1);
      const tree = focus?.node.getRootNode();
      const anchor = saved.restore(
        pages2,
        mounted,
        shards(),
        tree === doc ? pages2 : tree?.lastElementChild ?? pages2
      );
      if (!anchor || !focus || anchor.node.getRootNode() !== tree)
        return clear();
      const range = doc.createRange();
      const from = forward ? anchor : focus, to = forward ? focus : anchor;
      range.setStart(from.node, from.index);
      range.setEnd(to.node, to.index);
      pageDelta += direction;
      if (!pageDelta) carried = void 0;
      selected = range;
      origin = range.cloneRange();
      if (range.collapsed || !draw()) return clear();
      root.style.visibility = "";
      turning = false;
      if (released) finish();
      else magnify(lastX, lastY, edge);
    } catch (error) {
      if (carried !== saved) return;
      clear();
      onError?.(error);
    }
  }
  function atEdge(direction) {
    if (boundary2 === direction) return;
    stopCountdown();
    if (!direction || !origin || !canStep(direction)) return;
    if (edge && !carried && edge === "end" !== direction > 0) return;
    const focus = visibleEnd(pages2, direction);
    if (!focus || focus.node.getRootNode() !== origin.startContainer.getRootNode())
      return;
    const next = origin.cloneRange();
    if (edge ? edge === "end" : direction > 0)
      next.setEnd(focus.node, focus.index);
    else next.setStart(focus.node, focus.index);
    if (!next.collapsed) {
      selected = next;
      draw();
    } else if (!carried) return;
    boundary2 = direction;
    timer = win.setTimeout(() => void turn(direction), delayMs);
    emit({ direction: direction > 0 ? "next" : "previous", delayMs });
  }
  return {
    get turning() {
      return turning;
    },
    get active() {
      return !!selected;
    },
    get value() {
      return value;
    },
    setColor(color) {
      root.style.color = color;
    },
    beginMouse(x2, y, mode) {
      const point = caret(doc, x2, y);
      if (!point || turning) return false;
      mouse = true;
      pressY = y;
      start.remove();
      end.remove();
      edge = void 0;
      released = false;
      root.style.visibility = "";
      if (mode === "extend" && selected && !carried && point.node.getRootNode() === selected.startContainer.getRootNode()) {
        edge = selected.comparePoint(point.node, point.offset) < 0 ? "start" : "end";
        origin = selected.cloneRange();
      } else {
        clear();
        if (mode === "word") {
          selected = wordAt(doc, x2, y);
          if (!selected || !draw()) return false;
          finish();
          return true;
        }
        origin = doc.createRange();
        origin.setStart(point.node, point.offset);
        origin.collapse(true);
      }
      dx = dy = 0;
      value = void 0;
      refresh();
      return true;
    },
    begin(x2, y, target) {
      if (turning) return false;
      mouse = false;
      pressY = y;
      if (!start.parentNode) root.append(start, end);
      released = false;
      root.style.visibility = "";
      dx = dy = 0;
      if (selected && (target === "start" || target === "end")) {
        const a = start.getBoundingClientRect(), b = end.getBoundingClientRect();
        const distance = (r) => Math.hypot((r.left + r.right) / 2 - x2, (r.top + r.bottom) / 2 - y);
        edge = carried ? target : distance(a) <= distance(b) ? "start" : "end";
        dx = centers[edge].x - x2;
        dy = centers[edge].y - y;
      } else {
        edge = void 0;
        selected = wordAt(doc, x2, y);
        if (!selected || !draw()) {
          clear();
          return false;
        }
      }
      origin = selected.cloneRange();
      value = void 0;
      root.setAttribute("data-adjusting", "");
      magnify(x2, y, edge);
      refresh();
      return true;
    },
    move(clientX, clientY) {
      if (!origin) return;
      lastX = clientX;
      lastY = clientY;
      if (turning) return;
      atEdge(edgeAt(clientY, frame.clientHeight, pressY));
      if (boundary2) {
        magnify(clientX, clientY, edge ?? (boundary2 > 0 ? "end" : "start"));
        return;
      }
      const x2 = clientX + dx, y = clientY + dy;
      const point = caret(doc, x2, y);
      let moving = edge;
      if (point && point.node.getRootNode() === origin.startContainer.getRootNode()) {
        const { node, offset } = point;
        const next = origin.cloneRange();
        const side = next.comparePoint(node, offset);
        if (edge === "start" || !edge && side < 0) {
          moving = "start";
          next.setStart(node, offset);
        } else if (edge === "end" || side > 0) {
          moving = "end";
          next.setEnd(node, offset);
        }
        if (mouse && next.collapsed) {
          selected = void 0;
          marks.replaceChildren();
        } else if (!next.collapsed && (!selected || next.compareBoundaryPoints(Range.START_TO_START, selected) || next.compareBoundaryPoints(Range.END_TO_END, selected))) {
          selected = next;
          draw();
        }
      }
      magnify(clientX, clientY, moving);
    },
    finish,
    clear
  };
}

// src/view/flow-pages.ts
function newDocument(a, b) {
  return a?.start.kind === "entry" && b?.start.kind === "entry" && a.start.href !== b.start.href;
}
var FlowPages = class {
  constructor(pages2, port, source) {
    this.pages = pages2;
    this.port = port;
    this.source = source;
    this.history = [];
    this.column = 0;
    this.firstId = "";
    this.lastId = "";
    this.stride = 1;
    this.span = 1;
    this.gap = 0;
    this.vertical = false;
    this.reverse = false;
    this.pagesCount = 1;
  }
  configure(settings) {
    const { width, height, style, rendition } = settings;
    const writing = style.writingMode && style.writingMode !== "auto" ? style.writingMode : rendition.writingMode;
    this.vertical = writing.startsWith("vertical");
    this.reverse = rendition.pageProgression === "rtl";
    Object.assign(this.port.style, {
      padding: style.padding || "0",
      overflow: "hidden"
    });
    const p = this.port.ownerDocument.defaultView.getComputedStyle(this.port);
    const horizontal = parseFloat(p.paddingLeft) + parseFloat(p.paddingRight);
    const vertical = parseFloat(p.paddingTop) + parseFloat(p.paddingBottom);
    const innerW = Math.max(1, width - horizontal), innerH = Math.max(1, height - vertical);
    this.span = this.vertical ? innerH : innerW;
    this.gap = settings.double ? Math.max(20, this.vertical ? vertical : horizontal) : this.vertical ? vertical : horizontal;
    this.stride = this.span + this.gap;
    this.pages.className = "flow-pages";
    Object.assign(this.pages.style, {
      width: innerW + "px",
      height: innerH + "px",
      columnCount: settings.double ? "2" : "1",
      // Mobile WebKit can treat count:1 with an automatic width as a single
      // unfragmented block. Give it an explicit inline extent in this mode.
      columnWidth: settings.double ? "auto" : this.span + "px",
      columnGap: this.gap + "px",
      writingMode: writing,
      direction: rendition.pageProgression,
      transform: ""
    });
    this.pages.style.setProperty("--page-content-height", innerH + "px");
  }
  measure() {
    const extent = this.vertical ? this.pages.scrollHeight : this.pages.scrollWidth;
    this.pagesCount = Math.max(
      1,
      Math.ceil((extent + this.gap - 1) / this.stride)
    );
  }
  place(n) {
    this.column = Math.max(0, Math.min(this.pagesCount - 1, n));
    const delta = this.stride * this.column * (this.reverse ? 1 : -1);
    this.pages.style.transform = (this.vertical ? "translateY(" : "translateX(") + delta + "px)";
  }
  // A partially filled last screen can change when its following shard is
  // joined. Only preview a translation if step() will keep this exact window.
  previewOffset(direction, double) {
    const next = this.column + direction;
    if (next < 0 || next >= this.pagesCount) return;
    if (direction > 0 && next === this.pagesCount - 1) {
      const shards = this.source.index().shards;
      const last = shardIndexById(shards, this.lastId);
      const following = shards[last + 1];
      if (following?.kind === "flow" && (double || !newDocument(shards[last], following)))
        return;
    }
    return direction * this.stride * (this.reverse ? 1 : -1);
  }
  group(r, root, columns = 1) {
    const distance = this.vertical ? this.reverse ? root.bottom - (r.top + r.bottom) / 2 : (r.top + r.bottom) / 2 - root.top : this.reverse ? root.right - (r.left + r.right) / 2 : (r.left + r.right) / 2 - root.left;
    return Math.max(0, Math.floor((distance + 0.1) * columns / this.stride));
  }
  groupRange(r, root, columns = 1) {
    let dMin, dMax;
    if (this.vertical) {
      if (this.reverse) {
        dMin = root.bottom - r.bottom;
        dMax = root.bottom - r.top;
      } else {
        dMin = r.top - root.top;
        dMax = r.bottom - root.top;
      }
    } else if (this.reverse) {
      dMin = root.right - r.right;
      dMax = root.right - r.left;
    } else {
      dMin = r.left - root.left;
      dMax = r.right - root.left;
    }
    const factor = columns / this.stride;
    const min = Math.max(0, Math.floor((dMin - 1 + 0.1) * factor));
    const max2 = Math.max(0, Math.floor((dMax + 1 + 0.1) * factor));
    return [min, max2];
  }
  groupAt(at, section) {
    if (this.anchor?.at !== at || !section.el.contains(this.anchor.range.startContainer)) {
      const point = domPoint(section.el, at);
      if (!point) return this.column;
      const range2 = this.pages.ownerDocument.createRange();
      range2.setStart(point.node, point.index);
      if (point.node.nodeType === 3 && point.index < point.node.length)
        range2.setEnd(point.node, point.index + 1);
      else range2.collapse(true);
      this.anchor = { at, range: range2 };
    }
    const { range } = this.anchor;
    const node = range.startContainer;
    const element = node.nodeType === 1 ? node : void 0;
    const rect = element ? (element.querySelector("img, svg, hr") || element).getBoundingClientRect() : range.getBoundingClientRect();
    return rect.width || rect.height ? this.group(rect, this.pages.getBoundingClientRect()) : 0;
  }
  append(shard, section, previous, separate = false) {
    if (separate) section.el.style.breakBefore = "column";
    this.source.mounted.set(shard.id, section);
    this.pages.append(section.el);
    if (previous && !separate) joinParagraphs(previous.el, section.el);
    this.lastId = shard.id;
    this.measure();
  }
  /** Reuse the live text nodes so native selection, images and the reading
   * anchor survive a resize. Column numbers from the old geometry are invalid. */
  reflow(at, settings) {
    this.anchor = void 0;
    this.configure(settings);
    this.align(at);
    this.history = [];
    this.start.base = 0;
  }
  align(at) {
    this.measure();
    const shards = this.source.index().shards;
    const id = shards[shardIndex(shards, at.source)]?.id;
    const section = this.source.mounted.get(id);
    this.place(section ? this.groupAt(at, section) : this.column);
  }
  /** Extend only an underfilled viewport and its next screen. The displayed
   * window remains usable while the worker fetches a neighbouring shard. */
  async fill(at, settings, signal) {
    this.align(at);
    if (this.start.trim === "after") return;
    while (!signal.aborted && this.pagesCount <= this.column + 2 && this.source.mounted.size < this.source.limit) {
      const shards = this.source.index().shards;
      const last = shardIndexById(shards, this.lastId);
      const next = shards[last + 1], previous = this.source.mounted.get(this.lastId);
      if (!previous || !next || next.kind !== "flow") return;
      const capacity = settings.double ? 2 : 1;
      const separate = newDocument(shards[last], next);
      const first = shardIndexById(shards, this.firstId);
      if (previous.mediaPage && this.source.mounted.size >= capacity || separate && (capacity === 1 || newDocument(shards[first], shards[last])))
        return;
      const section = await this.source.load(next, signal);
      if (signal.aborted) {
        releaseSection(section);
        return;
      }
      this.append(next, section, previous, separate);
      this.align(at);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  firstIn(group, columns = 1) {
    const doc = this.pages.ownerDocument, root = this.pages.getBoundingClientRect();
    const walker = doc.createTreeWalker(this.pages, 5);
    const range = doc.createRange(), shards = this.source.index().shards;
    let node;
    while (node = walker.nextNode()) {
      if (node.nodeType === 1) {
        const el = node;
        const tag = el.tagName;
        if (tag === "IMG" || tag === "SVG" || tag === "HR" || /^(IMG|SVG|HR)$/i.test(tag)) {
          const rect = el.getBoundingClientRect();
          if (rect.width && rect.height && this.group(rect, root, columns) === group)
            return pointAt(el, 0, shards);
        }
        continue;
      }
      const value = node.textContent || "";
      if (!value.trim()) continue;
      range.selectNodeContents(node);
      const bounds = range.getBoundingClientRect();
      if (!bounds.width || !bounds.height) continue;
      const [minG, maxG] = this.groupRange(bounds, root, columns);
      if (maxG < group || minG > group) continue;
      const rects = range.getClientRects();
      let hit = false;
      for (let i2 = 0; i2 < rects.length; i2++) {
        const r = rects[i2];
        if (r.width && r.height && this.group(r, root, columns) === group) {
          hit = true;
          break;
        }
      }
      if (!hit) continue;
      let lo = 0, hi = value.length - 1;
      while (lo < hi) {
        const mid = lo + hi >>> 1;
        range.setStart(node, mid);
        range.setEnd(node, mid + 1);
        if (this.group(range.getBoundingClientRect(), root, columns) < group)
          lo = mid + 1;
        else hi = mid;
      }
      return pointAt(node, lo, shards);
    }
  }
  trim(section, loc, side) {
    const p = domPoint(section, loc);
    if (!p) return;
    const doc = section.ownerDocument, range = doc.createRange();
    range.selectNodeContents(section);
    const block = elementOf(p.node)?.closest("[data-hb-o]");
    if (side === "before") {
      if (block && p.node.nodeType === 3) {
        const prefix = doc.createRange();
        prefix.selectNodeContents(block);
        prefix.setEnd(p.node, p.index);
        const skip = originalRangeText(prefix).length;
        const translated = elementOf(p.node)?.closest(
          "[data-translation]"
        );
        if (translated) translated.dataset.base = String(p.index);
        if (skip) {
          block.dataset.hbBase = String(skip);
          block.dataset.continued = "";
        }
        if (block.localName === "span")
          block.closest("p")?.setAttribute("data-continued", "");
      }
      if (p.node.nodeType === 1) range.setEndBefore(p.node);
      else range.setEnd(p.node, p.index);
    } else {
      if (p.node.nodeType === 1) range.setStartBefore(p.node);
      else range.setStart(p.node, p.index);
    }
    if (!section.contains(range.commonAncestorContainer)) return;
    const skipped = side === "before" ? originalRangeText(range).length : 0;
    trimSource(p.node, p.index, side, this.source.index().metadata.language);
    range.deleteContents();
    section.dataset.hbTrimVer = String(
      (Number(section.dataset.hbTrimVer) || 0) + 1
    );
    return skipped;
  }
  async display(start, settings, forceColumn, mediaBack = false) {
    this.start = start;
    this.anchor = void 0;
    for (const section of this.source.mounted.values()) releaseSection(section);
    this.source.mounted.clear();
    this.pages.replaceChildren();
    this.configure(settings);
    const { at, trim } = start;
    const info = () => this.source.index().shards;
    const focus = Math.max(0, shardIndex(info(), at.source));
    const focusInfo = info()[focus];
    const stopAtShardStart = trim === "after" && !at.source.char && at.source.kind !== "page" && focusInfo.start.kind !== "page" && at.source.offset <= focusInfo.start.offset;
    let i2 = stopAtShardStart ? Math.max(0, focus - 1) : focus;
    const backLimit = mediaBack ? settings.double ? 2 : 1 : this.source.limit;
    if (trim === "after") {
      let documents2 = 1;
      while (i2 > 0 && focus - i2 + (stopAtShardStart ? 0 : 1) < backLimit && info()[i2 - 1].kind === "flow") {
        if (newDocument(info()[i2 - 1], info()[i2]) && ++documents2 > (settings.double ? 2 : 1))
          break;
        i2--;
      }
    }
    const first = info()[i2];
    this.firstId = first.id;
    this.firstPage = trim === "before" ? at : { v: 1, source: first.start };
    let selected = 0;
    let previous;
    let previousShard, documents = 1;
    while (this.source.mounted.size < this.source.limit) {
      const shard = info()[i2];
      if (!shard || shard.kind !== "flow") break;
      const nextDocument = newDocument(previousShard, shard);
      if (nextDocument && ++documents > (settings.double ? 2 : 1)) break;
      const section = await this.source.load(shard);
      if (this.source.signal.aborted) {
        releaseSection(section);
        return;
      }
      const isFocus = shard.id === info()[shardIndex(info(), at.source)]?.id;
      if (isFocus && trim) {
        section.textStart = this.trim(section.el, at, trim);
        if (trim === "before") section.visibleFrom = at;
        else section.visibleUntil = at;
      }
      this.append(shard, section, previous, nextDocument);
      previous = section;
      previousShard = shard;
      if (isFocus && !trim && forceColumn === void 0)
        selected = this.groupAt(at, section);
      if (trim !== "after" && section.mediaPage && this.source.mounted.size >= (settings.double ? 2 : 1))
        break;
      if (trim === "after" ? isFocus || stopAtShardStart && info()[i2 + 1]?.id === focusInfo.id : this.pagesCount > (forceColumn ?? selected) + 1)
        break;
      const nextIdx = shardIndexById(info(), shard.id) + 1;
      if (nextIdx <= i2) break;
      i2 = nextIdx;
    }
    this.place(
      forceColumn ?? (trim === "after" ? this.pagesCount - 1 : selected)
    );
  }
  get trimmed() {
    return this.start.trim === "before";
  }
  get needsPreviousWindow() {
    return this.column === 0 && this.history.length === 0;
  }
  async open(at, settings, window2) {
    this.history = [];
    if (!window2) return this.display({ at, base: 0 }, settings);
    await this.display(
      {
        at: { v: 1, source: window2.origin },
        trim: window2.trimmed ? "before" : void 0,
        base: 0
      },
      settings,
      Math.floor(window2.offset / (settings.double ? 2 : 1))
    );
  }
  locationAt(offset) {
    const column = this.column + offset;
    if (column === 0) return this.firstPage;
    return this.firstIn(column) || this.start.at;
  }
  get location() {
    return this.locationAt(0);
  }
  /** Record individual leaves, excluding an empty second column in a spread. */
  pageStarts(double) {
    this.measure();
    const first = this.location;
    const second = double && this.firstIn(this.column * 2 + 1, 2);
    return second ? [first.source, second.source] : [first.source];
  }
  get screen() {
    return {
      current: this.start.base + this.column + 1,
      total: this.start.base + this.pagesCount
    };
  }
  get pageFromStart() {
    if (!this.start.trim && this.firstId === this.source.index().shards[0]?.id)
      return this.column + 1;
  }
  canStep(direction) {
    if (direction < 0)
      return this.column > 0 || this.history.length > 0 || this.start.trim === "before" || this.source.index().shards[0]?.id !== this.firstId;
    const shards = this.source.index().shards;
    return this.column + 1 < this.pagesCount || this.start.trim === "after" || shards[shards.length - 1]?.id !== this.lastId;
  }
  /** Install a prepared window without loading or measuring its contents again. */
  adopt(previous) {
    for (const section of previous.source.mounted.values())
      releaseSection(section);
    previous.source.mounted.clear();
    for (const [id, section] of this.source.mounted)
      previous.source.mounted.set(id, section);
    this.source.mounted.clear();
    previous.pages.style.cssText = this.pages.style.cssText;
    previous.pages.replaceChildren(...this.pages.children);
    this.source = previous.source;
    this.pages = previous.pages;
    this.port = previous.port;
  }
  async step(direction, settings, target = this) {
    const shards = this.source.index().shards;
    if (this.previewOffset(direction, settings.double) !== void 0) {
      this.place(this.column + direction);
      return;
    }
    if (target !== this) target.history = this.history.slice();
    if (direction < 0 && target.history.length) {
      const back = target.history.pop();
      await target.display(back.start, settings, back.column);
      return;
    }
    const first = shardIndexById(shards, this.firstId), last = shardIndexById(shards, this.lastId);
    const following = shards[last + 1];
    if (direction > 0) {
      const next = this.column + 1;
      if (this.start.trim === "after" && next >= this.pagesCount) {
        target.history.push({ start: this.start, column: this.column });
        await target.display(
          { at: this.start.at, trim: "before", base: this.screen.current },
          settings
        );
        return;
      }
      if (!following) return;
      if (following.kind !== "flow") return { v: 1, source: following.start };
      const at = next < this.pagesCount ? this.firstIn(next) : void 0;
      target.history.push({ start: this.start, column: this.column });
      if (target.history.length > 64) target.history.shift();
      await target.display(
        {
          at: at || { v: 1, source: following.start },
          trim: at ? "before" : void 0,
          base: this.screen.current
        },
        settings
      );
    } else {
      const previous = shards[first - 1];
      if (!previous && this.start.trim !== "before") return;
      if (previous && previous.kind !== "flow")
        return { v: 1, source: previous.start };
      const before = this.start.trim === "before" ? this.start.at : { v: 1, source: shards[first].start };
      await target.display(
        { at: before, trim: "after", base: 0 },
        settings,
        void 0,
        this.source.mounted.get(this.firstId)?.mediaPage
      );
    }
  }
};

// src/view/pagination.ts
function pageLookup({ starts, windows }, index) {
  const compare2 = sourceOrder(index);
  const lookup = (point) => {
    let lo = 0, hi = starts.length;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      const difference = compare2(starts[mid], point) || (starts[mid].translationChar ?? -1) - (point.translationChar ?? -1);
      if (difference <= 0) lo = mid + 1;
      else hi = mid;
    }
    return { current: Math.max(1, lo), total: starts.length };
  };
  function windowAt(point) {
    const page = lookup(point).current - 1;
    if (!starts[page] || compare2(starts[page], point)) return;
    let lo = 0, hi = windows.length;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      if (windows[mid].first <= page) lo = mid + 1;
      else hi = mid;
    }
    if (!lo) return;
    const { first, trimmed } = windows[lo - 1];
    return { origin: starts[first], trimmed, offset: page - first };
  }
  function measuredPage(point) {
    const last = starts[starts.length - 1];
    if (last && compare2(point, last) <= 0) return lookup(point).current;
  }
  return Object.assign(lookup, { starts, windowAt, measuredPage });
}
async function paginate(owner, book, settings, budgets, signal, cache, translations, onProgress) {
  const index = book.index;
  const { width, height, style, double } = settings;
  const { color: _color, background: _background, imageCss: _imageCss, ...geometry2 } = style;
  let key = "";
  if (cache?.enabled) {
    await owner.fonts.ready;
    const ctx = owner.createElement("canvas").getContext("2d");
    if (ctx)
      ctx.font = (style.fontSize || "16px") + " " + (style.fontFamily || "serif");
    const metrics = ["中文排版", "Hamburgefonts 012345"].map(
      (t) => ctx?.measureText(t).width
    );
    key = `pagination/v${layoutVersion}/` + JSON.stringify([width, height, double, geometry2, metrics, budgets.viewMountedShards]);
    const saved = await cache.get(key);
    if (signal.aborted) return;
    if (Array.isArray(saved?.starts) && saved.starts.length && Array.isArray(saved.windows) && saved.starts.every((s) => s && typeof s.kind === "string"))
      return pageLookup(saved, index);
  }
  const { frame, surface, frameUrl, loaded } = createReadingFrame(
    owner.body,
    style.cssText || "",
    signal
  );
  surface.setAttribute("aria-hidden", "true");
  surface.style.cssText = `position:fixed;inset:0 auto auto 0;visibility:hidden;pointer-events:none;width:${width}px;height:${height}px`;
  const mounted = /* @__PURE__ */ new Map();
  function release() {
    signal.removeEventListener("abort", release);
    for (const section of mounted.values()) releaseSection(section);
    mounted.clear();
    surface.remove();
    URL.revokeObjectURL(frameUrl);
  }
  signal.addEventListener("abort", release, { once: true });
  try {
    await loaded;
    if (signal.aborted) return;
    const doc = frame.contentDocument;
    applyFrameStyle(doc, style);
    const port = doc.getElementById("port");
    const pages2 = doc.getElementById("pages");
    const flow2 = new FlowPages(pages2, port, {
      index: () => index,
      signal,
      mounted,
      limit: Math.max(1, Math.min(5, budgets.viewMountedShards)),
      load: (info) => loadSection(info, {
        book,
        translations,
        port,
        budgets,
        signal,
        width,
        height,
        style,
        doublePage: double,
        mode: "paginated",
        zoom: 1,
        pdfLayout: {},
        mountedBytes: () => Array.from(mounted.values()).reduce((n, s) => n + s.bytes, 0)
      })
    });
    const starts = [];
    const windows = [];
    const lookup = pageLookup({ starts, windows }, index);
    let lastSection = null;
    let yielded = performance.now();
    let next = 0;
    while (next < index.shards.length && !signal.aborted) {
      const shard = index.shards[next++];
      if (shard.kind !== "flow") {
        starts.push(shard.start);
        continue;
      }
      while (index.shards[next]?.kind === "flow") next++;
      await flow2.open({ v: 1, source: shard.start }, settings);
      while (!signal.aborted) {
        if (lastSection !== pages2.firstElementChild) {
          lastSection = pages2.firstElementChild;
          windows.push({ first: starts.length, trimmed: flow2.trimmed });
          await Promise.all(
            Array.from(
              doc.images,
              (img) => img.src && !img.complete ? img.decode().catch(() => {
              }) : void 0
            )
          );
          await doc.fonts.ready;
          if (signal.aborted) return;
        }
        starts.push(...flow2.pageStarts(double));
        if (!flow2.canStep(1)) break;
        if (performance.now() - yielded >= 8) {
          onProgress?.(lookup.measuredPage);
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (signal.aborted) return;
          yielded = performance.now();
        }
        if (await flow2.step(1, settings)) break;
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

// src/view/layout-updates.ts
var LayoutUpdates = class {
  constructor(preview, finish) {
    this.preview = preview;
    this.finish = finish;
    this.dirty = false;
    this.holds = 0;
    this.stopped = false;
    this.delay = 100;
    this.running = /* @__PURE__ */ new Set();
    this.settled = Promise.resolve();
  }
  request(preview = true, delay = 100) {
    if (this.stopped) return;
    if (!this.pending) {
      this.settled = new Promise((resolve, reject) => {
        this.pending = { resolve, reject };
      });
      this.settled.catch(() => {
      });
    }
    this.dirty ||= preview;
    this.delay = delay;
    this.restart();
  }
  restart() {
    this.cancelBackground();
    this.queue();
  }
  cancelBackground() {
    clearTimeout(this.timer);
    this.timer = void 0;
    this.background?.abort();
    this.background = void 0;
  }
  hold() {
    this.holds++;
    this.cancelBackground();
  }
  release() {
    this.holds--;
    this.queue();
  }
  flushPreview() {
    if (!this.dirty || this.stopped) return;
    this.dirty = false;
    this.preview();
  }
  queue() {
    if (this.holds || !this.pending || this.stopped) return;
    if (this.dirty && !document.hidden) {
      if (this.frame === void 0)
        this.frame = requestAnimationFrame(() => {
          this.frame = void 0;
          if (!this.holds) {
            try {
              this.flushPreview();
            } catch (error) {
              this.cancelBackground();
              this.pending?.reject(error);
              this.pending = void 0;
            }
            this.queue();
          }
        });
    }
    if (this.timer === void 0 && !this.background)
      this.timer = setTimeout(() => {
        const work = this.run();
        this.running.add(work);
        void work.then(() => this.running.delete(work));
      }, this.delay);
  }
  async run() {
    this.timer = void 0;
    const controller = new AbortController();
    this.background = controller;
    try {
      this.flushPreview();
      await this.finish(controller.signal);
      if (!controller.signal.aborted) this.pending?.resolve();
    } catch (error) {
      if (!controller.signal.aborted) this.pending?.reject(error);
    } finally {
      if (this.background === controller) {
        this.background = void 0;
        this.pending = void 0;
      }
    }
  }
  whenSettled() {
    return this.settled;
  }
  get isPending() {
    return !!this.pending;
  }
  dispose() {
    this.stopped = true;
    if (this.frame !== void 0) cancelAnimationFrame(this.frame);
    this.cancelBackground();
    this.pending?.resolve();
    this.pending = void 0;
    return Promise.all(this.running);
  }
};

// src/view/scroll-events.ts
function createScrollbars(surface, port, signal) {
  function thumb(vertical2) {
    const el = surface.ownerDocument.createElement("div");
    el.dataset.scrollThumb = vertical2 ? "vertical" : "horizontal";
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:absolute;box-sizing:border-box;visibility:hidden;opacity:0;border:3px solid transparent;border-radius:12px;background-clip:padding-box;touch-action:none;user-select:none;cursor:default;transition:opacity 140ms, visibility 140ms;" + (vertical2 ? "top:0;right:0;width:12px" : "left:0;bottom:0;height:12px");
    surface.append(el);
    const offset = vertical2 ? "scrollTop" : "scrollLeft";
    const coordinate = vertical2 ? "clientY" : "clientX";
    let previous = 0, scale = 0, start = 0, position = 0;
    let timer;
    let hovered = false, dragging = false;
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    function show() {
      clearTimeout(timer);
      el.style.visibility = "visible";
      el.style.opacity = hovered || dragging ? "0.68" : "0.4";
      if (!hovered && !dragging)
        timer = setTimeout(() => {
          el.style.opacity = "0";
          el.style.visibility = "hidden";
        }, 900);
    }
    el.addEventListener("pointerenter", () => {
      hovered = true;
      show();
    });
    el.addEventListener("pointerleave", () => {
      hovered = false;
      show();
    });
    el.addEventListener("lostpointercapture", () => {
      dragging = false;
      hovered = el.matches(":hover");
      show();
    });
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      dragging = true;
      position = port[offset];
      start = e[coordinate];
    });
    el.addEventListener("pointermove", (e) => {
      if (el.hasPointerCapture(e.pointerId))
        port[offset] = position + (e[coordinate] - start) * scale;
    });
    el.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey) return;
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? port.clientHeight : 1;
        port.scrollBy(e.deltaX * unit, e.deltaY * unit);
      },
      { passive: false }
    );
    return (color) => {
      if (port.style.overflow !== "auto") {
        el.hidden = true;
        return;
      }
      const view = vertical2 ? port.clientHeight : port.clientWidth;
      const total = vertical2 ? port.scrollHeight : port.scrollWidth;
      const range = total - view;
      const size = Math.max(24, view * view / total);
      el.hidden = range <= 0 || size >= view;
      if (el.hidden) return;
      scale = range / (view - size);
      const value = Math.max(0, Math.min(range, port[offset]));
      el.style.backgroundColor = color || "CanvasText";
      el.style[vertical2 ? "height" : "width"] = size + "px";
      el.style.transform = (vertical2 ? "translateY(" : "translateX(") + value / scale + "px)";
      if (previous === value) return;
      previous = value;
      show();
    };
  }
  const vertical = thumb(true), horizontal = thumb(false);
  return (color) => {
    vertical(color);
    horizontal(color);
  };
}
function listenForScroll(port, host, active, listener) {
  if (supportsFrameEvents(port)) {
    port.addEventListener("scroll", listener, { passive: true });
    return () => port.removeEventListener("scroll", listener);
  }
  const win = host.defaultView;
  let top = port.scrollTop, left = port.scrollLeft, timer;
  function poll() {
    if (!active() || top === port.scrollTop && left === port.scrollLeft)
      return;
    top = port.scrollTop;
    left = port.scrollLeft;
    listener();
  }
  function visibility() {
    win.clearInterval(timer);
    if (!host.hidden) {
      poll();
      timer = win.setInterval(poll, 50);
    }
  }
  visibility();
  host.addEventListener("visibilitychange", visibility);
  return () => {
    win.clearInterval(timer);
    host.removeEventListener("visibilitychange", visibility);
  };
}

// src/view/link-events.ts
function prepareWebKitLinks(doc, activate, signal) {
  const links = /* @__PURE__ */ new WeakMap();
  const observer = new MutationObserver((records) => {
    for (const { target } of records) {
      const details = target;
      if (!details.open) continue;
      details.open = false;
      const link = links.get(details);
      if (link?.isConnected) activate(link);
    }
  });
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  return (root) => {
    if (signal.aborted) return;
    for (const link of root.querySelectorAll(
      "a[data-hb-ext],a[data-hb-href],a[data-link]"
    )) {
      const details = doc.createElement("details");
      const summary = doc.createElement("summary");
      details.style.display = summary.style.display = "contents";
      summary.setAttribute("role", "link");
      link.replaceWith(details);
      details.append(summary);
      summary.append(link);
      links.set(details, link);
      observer.observe(details, { attributeFilter: ["open"] });
    }
  };
}

// src/view/click-events.ts
function listenForClicks(frame, port, signal, activate) {
  const doc = frame.contentDocument;
  if (supportsFrameEvents(doc)) {
    port.addEventListener(
      "click",
      (event) => {
        const target = elementOf(event.composedPath()[0]);
        if (target && !event.defaultPrevented && event.button === 0)
          activate(target, event);
      },
      { signal }
    );
    return;
  }
  const details = doc.createElement("details");
  const summary = doc.createElement("summary");
  details.setAttribute("role", "presentation");
  summary.setAttribute("role", "presentation");
  summary.tabIndex = -1;
  details.style.display = "contents";
  summary.style.cssText = "display:contents;-webkit-user-select:text;user-select:text";
  port.before(details);
  details.append(summary);
  summary.append(port);
  const host = frame.ownerDocument;
  const win = host.defaultView;
  const surface = frame.parentElement;
  surface.tabIndex = -1;
  function hit(root, state) {
    const path = root.querySelectorAll(state);
    const last = path[path.length - 1];
    return last?.shadowRoot ? hit(last.shadowRoot, state) : last;
  }
  function focusHost() {
    if (!signal.aborted && host.activeElement === frame)
      surface.focus({ preventScroll: true });
  }
  let pressed;
  function press() {
    if (host.activeElement !== frame) return;
    win.setTimeout(focusHost, 0);
    const target = hit(doc, ":active");
    if (!target) return;
    const current = { target, hovered: target.matches(":hover") };
    pressed = current;
    function clear() {
      if (signal.aborted || pressed !== current) return;
      if (frame.matches(":active")) win.requestAnimationFrame(clear);
      else pressed = void 0;
    }
    win.requestAnimationFrame(clear);
  }
  win.addEventListener("blur", press, { signal });
  const observer = new MutationObserver(() => {
    if (!details.open) return;
    details.open = false;
    const start = pressed;
    pressed = void 0;
    const target = start?.target ?? hit(doc, ":hover");
    focusHost();
    if (!target?.isConnected || start?.hovered && !target.matches(":hover") || !target.closest("img,svg") || target.closest("a[data-hb-ext],a[data-hb-href],a[data-link]"))
      return;
    activate(target);
  });
  observer.observe(details, { attributeFilter: ["open"] });
  signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  focusHost();
  return prepareWebKitLinks(doc, activate, signal);
}

// src/view/page-window.ts
function windowRange(length, center, limit2, mode, pair) {
  const radius = Math.floor((limit2 - 1) / 2);
  const start = pair ? center - center % 2 : mode === "scroll" ? Math.max(0, center - radius) : center;
  const end = mode === "paginated" ? start + (pair ? 2 : 1) : pair ? start + 2 * Math.floor(limit2 / 2) : center + radius + 1;
  return { start, end: Math.min(length, end) };
}
function reconcileWindow(pages2, children) {
  let next = pages2.firstElementChild;
  for (const child of children) {
    if (next === child) next = child.nextElementSibling;
    else pages2.insertBefore(child, next);
  }
  while (next) {
    const old = next;
    next = next.nextElementSibling;
    old.remove();
  }
}
function anchorInset(port, section, info, loc) {
  const source = loc.source, el = section.el;
  const view = port.getBoundingClientRect(), rect = sectionBounds(el);
  let x2 = rect.left, y = rect.top;
  if (source.kind === "page") {
    const full = section.pdfPage?.getBoundingClientRect() || rect;
    if (source.x !== void 0)
      x2 = Math.max(
        rect.left,
        Math.min(rect.right, full.left + source.x * full.width)
      );
    if (source.y !== void 0)
      y = Math.max(
        rect.top,
        Math.min(rect.bottom, full.top + source.y * full.height)
      );
  }
  if (source.kind === "page" ? source.char !== void 0 : source.offset !== offsetOf(info.start) || source.char || loc.text) {
    const point = domPoint(el, loc);
    if (point) {
      const range = el.ownerDocument.createRange();
      range.setStart(point.node, point.index);
      range.collapse(true);
      const glyph = range.getBoundingClientRect();
      if (glyph.height) {
        x2 = glyph.left;
        y = glyph.top;
      }
    }
  }
  return { x: x2 - view.left, y: y - view.top };
}

// src/view/session-marks.ts
var temporary = /* @__PURE__ */ new WeakSet();
function isSearchMark(annotation) {
  return temporary.has(annotation);
}
function searchMark(hit, id) {
  const start = hit.location;
  const end = {
    ...start,
    source: { ...start.source, char: (start.source.char ?? 0) + hit.matchLength }
  };
  const mark = {
    id,
    range: { start, end },
    text: hit.excerpt.slice(hit.matchOffset, hit.matchOffset + hit.matchLength),
    style: "highlight",
    color: "var(--hb-search-hit, rgb(255 210 0 / 40%))"
  };
  temporary.add(mark);
  return mark;
}
function markTheme(doc, { dark, colors, searchBorder, pageFrame }) {
  const overlay = doc.getElementById("overlay");
  if (!overlay) return;
  overlay.style.mixBlendMode = dark ? "screen" : "multiply";
  overlay.style.setProperty("--hb-highlight-opacity", dark ? "0.5" : "1");
  for (const [name, pair] of Object.entries(colors)) {
    overlay.style.setProperty("--hb-highlight-" + name, pair.highlight);
    overlay.style.setProperty("--hb-underline-" + name, pair.underline);
  }
  overlay.style.setProperty("--hb-search-border", searchBorder);
  overlay.style.setProperty(
    "--hb-search-hit",
    dark ? "rgb(255 255 255 / 16%)" : "rgb(0 0 0 / 16%)"
  );
  let style = doc.getElementById("ebook-mark-theme");
  if (!style) {
    style = doc.createElement("style");
    style.id = "ebook-mark-theme";
    doc.head.append(style);
  }
  style.textContent = "#overlay [data-style=highlight]{opacity:var(--hb-highlight-opacity)}#overlay [data-search-hit]{opacity:1;outline:1px solid var(--hb-search-border)}" + (pageFrame ? `article.fixed{box-shadow:0 2px 10px ${pageFrame.shadow}}article.fixed::after{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 0 1px ${pageFrame.border}}` : "");
}

// src/view/annotation-targets.ts
function preferred(current, next) {
  if (current && isSearchMark(current) !== isSearchMark(next))
    return isSearchMark(current) ? next : current;
  return !current || next.text.length <= current.text.length ? next : current;
}
function prepareTargets(prepared, mounted, shards, doc) {
  const fresh = /* @__PURE__ */ new Set();
  for (const section of mounted.values()) {
    if (!prepared.has(section)) fresh.add(section);
  }
  if (!fresh.size) return;
  const sel = doc.getSelection();
  function endpoint(node, offset) {
    if (!node || sel.isCollapsed) return;
    const section = elementOf(node)?.closest("[data-shard]");
    const at = section && pointAt(node, offset, shards);
    if (section && at) return () => domPoint(section, at);
  }
  const anchor = endpoint(sel.anchorNode, sel.anchorOffset);
  const focus = endpoint(sel.focusNode, sel.focusOffset);
  for (const { el, textRoot } of fresh) {
    const parents = /* @__PURE__ */ new Set();
    const root = textRoot ?? el;
    for (const span of root.querySelectorAll("[data-annotation-target]")) {
      parents.add(span.parentElement);
      span.replaceWith(...span.childNodes);
    }
    for (const parent of parents) rejoinSource(parent);
  }
  const ranges = /* @__PURE__ */ new Map();
  return {
    fresh,
    add(range, annotation) {
      const node = range.startContainer;
      if (node.parentElement?.closest("a")) return;
      const parts = ranges.get(node) ?? [];
      parts.push({
        start: range.startOffset,
        end: range.endOffset,
        annotation
      });
      ranges.set(node, parts);
    },
    apply() {
      for (const [node, parts] of ranges) wrap(node, parts);
      for (const section of fresh) prepared.add(section);
      const a = anchor?.(), b = focus?.();
      if (a && b) sel.setBaseAndExtent(a.node, a.index, b.node, b.index);
    }
  };
}
function wrap(node, parts) {
  const cuts = /* @__PURE__ */ new Set();
  for (const { start, end } of parts) {
    cuts.add(start);
    cuts.add(end);
  }
  const offsets = [...cuts].sort((a, b) => b - a);
  for (let i2 = 1; i2 < offsets.length; i2++) {
    const start = offsets[i2], end = offsets[i2 - 1];
    let hit;
    for (const part of parts) {
      if (part.start > start || part.end < end) continue;
      hit = preferred(hit, part.annotation);
    }
    if (!hit) continue;
    if (end < node.length) splitSource(node, end);
    const text = start ? splitSource(node, start) : node;
    const span = node.ownerDocument.createElement("span");
    span.dataset.annotationTarget = hit.id;
    span.tabIndex = -1;
    text.before(span);
    span.append(text);
  }
}

// src/view/annotations.ts
function compare(a, b) {
  return offsetOf(a.source) - offsetOf(b.source) || (a.source.char || 0) - (b.source.char || 0);
}
function annotationAt(marks, x2, y) {
  let hit;
  for (const { left, top, right, bottom, annotation } of marks) {
    if (x2 < left || y < top || x2 >= right || y >= bottom) continue;
    hit = preferred(hit, annotation);
  }
  return hit?.id;
}
function glyphRects(section, annotation, first, last, pageRect, targets) {
  const boxes = [];
  if (section.textLayer && section.pdfPage) {
    if (section.pdfPage.style.visibility === "hidden") return [];
    const page = pageRect ?? section.pdfPage.getBoundingClientRect();
    const start = first ? annotation.range.start.source.char ?? 0 : 0;
    const end = last ? annotation.range.end.source.char ?? Infinity : Infinity;
    let offset = 0;
    for (const run of section.textLayer.runs) {
      const from = Math.max(0, start - offset), to = Math.min(run.text.length, end - offset);
      if (from < to) {
        const b = run.charBoxes?.length === run.text.length ? cover(run.charBoxes, from, to) : run;
        boxes.push({
          left: page.left + b.x * page.width,
          top: page.top + b.y * page.height,
          width: b.width * page.width,
          height: b.height * page.height
        });
      }
      offset += run.text.length + 1;
      if (offset >= end) break;
    }
    if (!targets || !boxes.length) return boxes;
  }
  const el = section.textRoot ?? section.el, doc = el.ownerDocument;
  const range = doc.createRange();
  range.selectNodeContents(el);
  if (first) {
    const p = domPoint(el, annotation.range.start);
    if (p) range.setStart(p.node, p.index);
  }
  if (last && (!section.pdfPage || annotation.range.end.source.char != null)) {
    const p = domPoint(el, annotation.range.end);
    if (p) range.setEnd(p.node, p.index);
  }
  if (range.collapsed) return boxes;
  if (range.startContainer === range.endContainer && range.startContainer.nodeType === 3) {
    if (!range.startContainer.parentElement?.closest("[data-translation]")) {
      targets?.add(range, annotation);
      if (!section.pdfPage) {
        const rects = range.getClientRects();
        for (let i2 = 0; i2 < rects.length; i2++) boxes.push(rects[i2]);
      }
    }
    return boxes;
  }
  const root = range.commonAncestorContainer;
  const walker = doc.createTreeWalker(root.nodeType === 3 ? el : root, 4);
  const part = doc.createRange();
  if (range.startContainer.nodeType === 3) {
    walker.currentNode = range.startContainer;
    const firstNode = range.startContainer;
    if (!firstNode.parentElement?.closest("[data-translation]")) {
      part.selectNodeContents(firstNode);
      part.setStart(firstNode, range.startOffset);
      if (firstNode === range.endContainer) part.setEnd(firstNode, range.endOffset);
      if (!part.collapsed) {
        targets?.add(part, annotation);
        if (!section.pdfPage) {
          const rects = part.getClientRects();
          for (let i2 = 0; i2 < rects.length; i2++) boxes.push(rects[i2]);
        }
      }
    }
    if (firstNode === range.endContainer) return boxes;
  } else if (root.nodeType !== 3 && root !== range.startContainer) {
    walker.currentNode = range.startContainer;
  }
  let node;
  while (node = walker.nextNode()) {
    if (!range.intersectsNode(node)) {
      if (range.comparePoint(node, 0) > 0) break;
      continue;
    }
    if (node.parentElement?.closest("[data-translation]")) continue;
    part.selectNodeContents(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    if (!part.collapsed) {
      targets?.add(part, annotation);
      if (!section.pdfPage) {
        const rects = part.getClientRects();
        for (let i2 = 0; i2 < rects.length; i2++) boxes.push(rects[i2]);
      }
    }
    if (node === range.endContainer) break;
  }
  return boxes;
}
function drawAnnotations(overlay, notes, port, shards, annotations, mounted, prepared, view = port.getBoundingClientRect()) {
  const doc = overlay.ownerDocument, fragment = doc.createDocumentFragment();
  const buttons = notes.ownerDocument.createDocumentFragment();
  const marks = [];
  const targets = prepared && prepareTargets(prepared, mounted, shards, doc);
  if (!annotations.length || !mounted.size) {
    overlay.replaceChildren(fragment);
    notes.replaceChildren(buttons);
    targets?.apply();
    return marks;
  }
  const active = [];
  let minIdx = Infinity, maxIdx = -1;
  for (const [id, section] of mounted) {
    const i2 = shardIndexById(shards, id);
    if (i2 < 0) continue;
    if (i2 < minIdx) minIdx = i2;
    if (i2 > maxIdx) maxIdx = i2;
    active.push({
      index: i2,
      section,
      clip: section.pdfPage ? section.pdfPage.parentElement.getBoundingClientRect() : view,
      pdfPageRect: section.pdfPage ? section.pdfPage.getBoundingClientRect() : void 0
    });
  }
  for (let k = 0; k < annotations.length; k++) {
    const a = annotations[k];
    const first = shardIndex(shards, a.range.start.source), last = shardIndex(shards, a.range.end.source);
    if (last < minIdx || first > maxIdx) continue;
    for (let m = 0; m < active.length; m++) {
      const { index: i2, section, clip, pdfPageRect } = active[m];
      if (i2 < first || i2 > last) continue;
      const from = section.visibleFrom, until = section.visibleUntil;
      if (from && i2 === last && compare(a.range.end, from) <= 0 || until && i2 === first && compare(a.range.start, until) >= 0)
        continue;
      const startsHere = i2 === first && (!from || compare(a.range.start, from) >= 0);
      const endsHere = i2 === last && (!until || compare(a.range.end, until) <= 0);
      const boxes = glyphRects(
        section,
        a,
        startsHere,
        endsHere,
        pdfPageRect,
        targets?.fresh.has(section) ? targets : void 0
      );
      const vLeft = Math.max(clip.left, view.left), vTop = Math.max(clip.top, view.top), vRight = Math.min(clip.right, view.right), vBottom = Math.min(clip.bottom, view.bottom);
      const styleName = a.style || "underline";
      const hasNote = !!a.note?.trim() && endsHere;
      for (let index = 0; index < boxes.length; index++) {
        const box = boxes[index];
        const left = box.left > vLeft ? box.left : vLeft, top = box.top > vTop ? box.top : vTop;
        const right = box.left + box.width < vRight ? box.left + box.width : vRight, bottom = box.top + box.height < vBottom ? box.top + box.height : vBottom;
        if (right - left < 0.5 || bottom - top < 0.5) continue;
        if (!prepared) marks.push({ left, top, right, bottom, annotation: a });
        const mark = doc.createElement("i");
        mark.dataset.annotation = a.id;
        if (isSearchMark(a)) mark.dataset.searchHit = "";
        mark.dataset.style = styleName;
        mark.style.cssText = "left:" + left + "px;top:" + top + "px;width:" + (right - left) + "px;height:" + (bottom - top) + "px";
        if (a.color) mark.style.setProperty("--mark-color", a.color);
        fragment.append(mark);
        if (hasNote && index === boxes.length - 1 && box.left + box.width <= right + 1) {
          const icon = notes.ownerDocument.createElement("button");
          icon.style.cssText = "position:absolute;pointer-events:auto;padding:0;line-height:1;border:0;background:transparent;cursor:pointer;left:" + Math.max(view.left, Math.min(right + 1, view.right - 15)) + "px;top:" + Math.max(view.top, top - 3) + "px";
          icon.type = "button";
          icon.dataset.note = a.id;
          icon.setAttribute("aria-label", "查看笔记");
          icon.title = a.note;
          icon.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path fill="#fff1ab" stroke="#81621c" stroke-linejoin="round" d="M2 2h12v9H7l-4 3v-3H2z"/><path stroke="#81621c" d="M5 5h6M5 8h4"/></svg>';
          buttons.append(icon);
        }
      }
    }
  }
  overlay.replaceChildren(fragment);
  notes.replaceChildren(buttons);
  targets?.apply();
  return marks;
}

// src/view/annotation-clicks.ts
function listenForAnnotationClicks(frame, handlers) {
  if (!handlers.nativeEvents) return listenForActiveTarget(frame, handlers);
  const { signal, hitTest, select } = handlers;
  const doc = frame.contentDocument;
  const selected = () => doc.getSelection()?.isCollapsed === false;
  let start;
  let blocked = false;
  doc.addEventListener(
    "pointerdown",
    (e) => {
      blocked = e.button !== 0 || !e.isPrimary || selected();
      start = { x: e.clientX, y: e.clientY };
    },
    { signal }
  );
  function moved(e) {
    if (!start || blocked) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dx * dx + dy * dy > 16) blocked = true;
  }
  doc.addEventListener("pointermove", moved, { signal });
  doc.addEventListener(
    "pointerup",
    (e) => {
      moved(e);
      start = void 0;
      blocked ||= selected();
    },
    { signal }
  );
  doc.addEventListener(
    "pointercancel",
    () => {
      start = void 0;
      blocked = true;
    },
    { signal }
  );
  doc.addEventListener(
    "click",
    (e) => {
      if (blocked || e.defaultPrevented || e.button !== 0 || selected()) return;
      if (elementOf(e.composedPath()[0])?.closest("a")) return;
      const id = hitTest(e.clientX, e.clientY);
      if (id !== void 0) select(id);
    },
    { signal }
  );
}
function listenForActiveTarget(frame, { signal, select }) {
  const doc = frame.contentDocument;
  const host = frame.ownerDocument;
  const win = host.defaultView;
  const surface = frame.parentElement;
  surface.tabIndex = -1;
  let pending = 0;
  function press() {
    if (host.activeElement !== frame || !doc.body.matches(":active")) return;
    win.cancelAnimationFrame(pending);
    const root = doc.querySelector("article.fixed > div:active")?.shadowRoot ?? doc;
    const target = root.querySelector(
      "[data-annotation-target]:active"
    );
    const sel = doc.getSelection();
    const blocked = !sel.isCollapsed;
    function release() {
      if (host.activeElement === frame) surface.focus({ preventScroll: true });
      if (blocked || !target?.isConnected || !sel.isCollapsed) return;
      if (doc.body.matches(":active")) {
        pending = win.requestAnimationFrame(release);
        return;
      }
      if (!target.matches(":hover") && !doc.querySelector("[data-selection-edge]:hover"))
        return;
      select(target.dataset.annotationTarget);
    }
    pending = win.requestAnimationFrame(release);
  }
  win.addEventListener("blur", press, { signal });
  signal.addEventListener("abort", () => win.cancelAnimationFrame(pending));
}

// src/view/image-selection.ts
function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
function svgSource(svg, section, maxBytes) {
  const doc = svg.ownerDocument.implementation.createDocument(null, "");
  const copy = doc.importNode(svg, true);
  const embedded = /* @__PURE__ */ new Map();
  for (const image of copy.querySelectorAll("image")) {
    image.removeAttribute("href");
    const resource = section.resources.get(image.dataset.hbRes);
    if (resource?.blob.type.startsWith("image/"))
      embedded.set(image, resource.blob);
  }
  for (const el of [copy, ...copy.querySelectorAll("[style]")])
    if (el.getAttribute("style")?.includes("blob:"))
      el.removeAttribute("style");
  async function encode() {
    let bytes2 = 0;
    const sources = /* @__PURE__ */ new Map();
    for (const [image, blob2] of embedded) {
      bytes2 += 4 * Math.ceil(blob2.size / 3);
      limit(bytes2 <= maxBytes, "内联 SVG 图片超过预算");
      const src = sources.get(blob2) ?? await dataUrl(blob2);
      sources.set(blob2, src);
      image.setAttribute("href", src);
    }
    const blob = new Blob([new XMLSerializer().serializeToString(copy)], {
      type: "image/svg+xml"
    });
    limit(blob.size <= maxBytes, "内联 SVG 图片超过预算");
    return blob;
  }
  let result;
  return () => result ??= encode().finally(() => {
    embedded.clear();
    copy.replaceChildren();
  });
}
function label2(image) {
  return image.getAttribute("alt") || image.getAttribute("aria-label") || image.getAttribute("title") || image.querySelector(":scope > title")?.textContent?.trim() || "";
}
function readImage(frame, target, section, budgets) {
  const image = target.closest("img, image, svg");
  if (!image) return;
  const bounds = image.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const rect = hostRect(frame, bounds);
  if (image.localName === "svg") {
    const svg2 = image;
    const dimension = (key) => {
      const value = svg2.getAttribute(key);
      const declared = value && !value.endsWith("%") && svg2[key].baseVal.value;
      return declared || svg2.viewBox.baseVal[key] || bounds[key];
    };
    const width2 = dimension("width");
    const height2 = dimension("height");
    if (!(width2 > 0 && height2 > 0 && width2 * height2 <= budgets.resourceMaxPixels))
      return;
    return {
      alt: label2(svg2),
      width: width2,
      height: height2,
      rect,
      getBlob: svgSource(svg2, section, budgets.resourceMaxBytes)
    };
  }
  const resource = section.resources.get(image.getAttribute("data-hb-res"));
  if (!resource?.blob.type.startsWith("image/")) return;
  const { blob, width, height } = resource;
  const svg = image.closest("svg");
  return {
    alt: label2(image) || (svg ? label2(svg) : ""),
    width: width ?? bounds.width,
    height: height ?? bounds.height,
    rect,
    getBlob: () => Promise.resolve(blob)
  };
}

// src/view/book-view.ts
function mountBookView(o, budgets = defaults, cache, onDispose) {
  const { book, container, selectionEdgeDelayMs = 5e3 } = o, abort = new AbortController();
  requireData(
    Number.isInteger(selectionEdgeDelayMs) && selectionEdgeDelayMs >= 0 && selectionEdgeDelayMs <= 2147483647,
    "选区边缘翻页等待时间无效"
  );
  requireData(
    o.zoom === void 0 || Number.isFinite(o.zoom) && o.zoom > 0,
    "缩放比例无效"
  );
  let mode = o.mode, zoom = o.zoom ?? 1, spread = o.spread || "auto", pdfLayout = validatePdfLayout(o.pdfLayout || {}), style = { ...o.style }, size = o.size, annotations = o.annotations || [], location, disposed = false;
  let doc, port, pages2, overlay, ready = false, moving = false;
  let center = 0, renderedMode = mode, flowPages, loadedIndex, scrollFrame = 0, chain = Promise.resolve(), closing, cacheTimer;
  const mounted = /* @__PURE__ */ new Map(), heights = /* @__PURE__ */ new Map();
  const prerender = book.format === "pdf" ? new PdfPrerender(mounted, load, budgets.viewDecodedImageBytes) : void 0;
  const relocated = events(), tapped = events(), selectionChanged = events(), selectionEdge = events(), external = events(), selectedImage = events(), annotationSelected = events();
  const index = () => book.index;
  const { surface, notes, frame, frameUrl, loaded } = createReadingFrame(
    container,
    style.cssText || "",
    abort.signal,
    true
  );
  const pageTurn = new PageTurn(notes, o.pageTurnAnimation);
  let scrollbars;
  let gestureEnabled = !!o.pageTurnGesture, selectionOptions = o.touchSelection, touch, controls, swipe;
  function cancelTurn() {
    controls?.cancel();
    swipe?.cancel();
    pageTurn.cancel();
  }
  function configureTouch() {
    controls?.configure(
      gestureEnabled && mode === "paginated" && (index().rendition.layout !== "fixed" || zoom <= 1),
      selectionOptions,
      pages2.style.writingMode.startsWith("vertical"),
      index().rendition.pageProgression === "rtl",
      pdfLayout.fit === "width" || !!pairedPdf()
    );
  }
  let selectionWatcher;
  let nativeEvents = false;
  let drag;
  function selection() {
    if (!doc) return;
    return drag ? drag.read() : readSelection(doc, index().shards);
  }
  function canStep(direction) {
    if (!ready || disposed || moving) return false;
    if (flowPages) return flowPages.canStep(direction);
    if (mode === "scroll") {
      const css = doc.defaultView.getComputedStyle(pages2);
      return direction < 0 ? port.scrollTop > parseFloat(css.paddingTop) + 1 : port.scrollTop + port.clientHeight < port.scrollHeight - parseFloat(css.paddingBottom) - 1;
    }
    const stride = doublePage() ? 2 : 1;
    return !!index().shards[center - center % stride + direction * stride];
  }
  const selectionNavigation = {
    delayMs: selectionEdgeDelayMs,
    mounted,
    shards: () => index().shards,
    canStep,
    async step(direction) {
      await step(direction, false);
      if (mode === "scroll") await chain;
    },
    emit: selectionEdge.emit,
    refresh: () => selectionWatcher?.refresh()
  };
  function observeSelection() {
    if (!pages2 || disposed) return;
    if (!selectionChanged.size && !selectionEdge.size) {
      drag?.dispose();
      selectionWatcher?.dispose();
      drag = selectionWatcher = void 0;
      return;
    }
    if (selectionWatcher) return;
    drag = trackSelectionDrag(frame, pages2, {
      ...selectionNavigation,
      nativeEvents
    });
    selectionWatcher = watchSelection(
      frame,
      nativeEvents,
      () => {
        drag?.update();
        return selection();
      },
      selectionChanged.emit,
      () => touch?.value
    );
  }
  function subscribeSelection(subscription) {
    observeSelection();
    return {
      dispose() {
        subscription.dispose();
        observeSelection();
      }
    };
  }
  const extendPaper = o.pageTurnArea === "container";
  const viewport = extendPaper ? surface : frame;
  const dimensions = () => ({
    w: Math.max(1, size?.width || viewport.clientWidth || container.clientWidth),
    h: Math.max(
      1,
      size?.height || viewport.clientHeight || container.clientHeight
    )
  });
  const layout2 = new LayoutUpdates(previewLayout, finishLayout);
  function schedule(fn, source) {
    prerender?.pause();
    layout2.hold();
    const result = chain.then(async () => {
      if (!disposed) {
        if (!source) cancelTurn();
        else if (source === "selection") pageTurn.cancel();
        layout2.flushPreview();
        await fn();
      }
    }).finally(() => layout2.release());
    chain = result.catch(() => {
    });
    return result;
  }
  let observedWidth = 0, observedHeight = 0;
  function applyStyle() {
    applyFrameStyle(doc, style);
    if (extendPaper)
      port.style.setProperty(
        "--hb-turn-paper",
        style.turnBackground ?? style.background ?? ""
      );
    port.style.setProperty(
      "--hb-image-paper",
      book.format === "pdf" || style.imageCss ? style.background ?? "" : ""
    );
  }
  function applyRoot() {
    surface.style.width = size ? size.width + "px" : "100%";
    surface.style.height = size ? size.height + "px" : "100%";
    if (extendPaper) fitPageSurface(container, frame, notes, port, mode === "paginated");
    if (o.pageMargin) o.pageMargin.element.style.inset = port.style.inset || "0";
    applyStyle();
    const { w, h } = dimensions();
    observedWidth = w;
    observedHeight = h;
  }
  function sectionLayout() {
    const { w, h } = dimensions();
    return {
      mode,
      zoom,
      width: w,
      height: h,
      doublePage: doublePage(),
      pdfLayout,
      style
    };
  }
  let prepareLinks;
  async function load(info, signal = abort.signal, stagedBytes = 0) {
    const section = await loadSection(info, {
      translations: o.translations,
      book,
      port,
      budgets,
      signal,
      ...sectionLayout(),
      mountedBytes: () => stagedBytes + Array.from(mounted.values()).reduce(
        (n, section2) => n + section2.bytes,
        0
      )
    });
    prepareLinks?.(section.textRoot ?? section.el);
    return section;
  }
  const pairedPdf = () => book.format === "pdf" && o.translations?.mode === "bilingual";
  const translated = () => o.translations && o.translations.mode !== "original";
  const doublePage = () => !pairedPdf() && (mode === "paginated" || spread === "double" && book.index.rendition.layout === "fixed") && (spread === "double" || spread === "auto" && dimensions().w > 1.4 * dimensions().h && dimensions().w >= 840) && (book.index.rendition.layout !== "fixed" || budgets.viewMountedShards >= 2);
  const flowSettings = () => ({
    width: dimensions().w,
    height: dimensions().h,
    double: doublePage(),
    style,
    rendition: index().rendition
  });
  let pagination;
  let pageAt;
  let measuredPage;
  function resetPagination() {
    pagination?.abort();
    pagination = void 0;
    pageAt = void 0;
    measuredPage = void 0;
  }
  function startPagination() {
    if (!o.paginateBook || !ready || disposed || pagination || index().rendition.layout !== "reflowable" || index().completeness !== "complete")
      return;
    pagination = new AbortController();
    const { signal } = pagination;
    const timer = setTimeout(
      async () => {
        const lookup = await paginate(
          container.ownerDocument,
          book,
          flowSettings(),
          budgets,
          signal,
          translated() ? void 0 : cache,
          o.translations,
          (measured) => {
            if (signal.aborted || !location) return;
            measuredPage = measured;
            if (location.measuredPage !== void 0) return;
            const current = measured(location.locator.source);
            if (!current) return;
            location = { ...location, reason: "layout", measuredPage: current };
            relocated.emit(location);
          }
        ).catch(() => "failed");
        if (signal.aborted || !location) return;
        pageAt = lookup;
        if (typeof lookup === "function") measuredPage = void 0;
        where("layout", location.locator);
      },
      translated() ? 600 : 100
    );
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  }
  let heightPerCharacter = 0;
  let pdfPageSize;
  function estimate(p, geometry2) {
    const size2 = p.fixedSize ?? pdfPageSize;
    return heights.get(p.id) || (size2 ? pdfGeometry(
      p.start.kind === "page" ? p.start.page : 1,
      size2,
      {
        width: geometry2.width / (geometry2.doublePage || pairedPdf() ? 2 : 1),
        height: geometry2.height
      },
      book.format === "pdf" ? pdfLayout : {},
      geometry2.mode,
      geometry2.zoom
    ).clipHeight : Math.max(
      80,
      p.chars.value * (heightPerCharacter || 25 / Math.max(12, geometry2.width / 12))
    ));
  }
  function rowHeight(shards, i2, geometry2) {
    const left = estimate(shards[i2], geometry2);
    return geometry2.doublePage && shards[i2 + 1] ? Math.max(left, estimate(shards[i2 + 1], geometry2)) : left;
  }
  function where(reason, preferred2) {
    if (disposed || !ready) return;
    if (reason !== "layout" && !touch?.turning) touch?.clear();
    configureTouch();
    const ix = index(), { w, h } = dimensions(), rect = port.getBoundingClientRect();
    let loc = preferred2 || flowPages?.location;
    if (!loc) {
      const ordered = Array.from(
        pages2.querySelectorAll("article[data-shard]"),
        (el) => mounted.get(el.dataset.shard)
      );
      const candidates = ordered.filter((s) => {
        const r = sectionBounds(s.el);
        return r.bottom > rect.top && r.top < rect.bottom && r.right > rect.left && r.left < rect.right;
      });
      const last = candidates[candidates.length - 1];
      const atPdfEnd = book.format === "pdf" && mode === "scroll" && port.scrollTop > 0 && port.scrollTop + port.clientHeight >= port.scrollHeight - 1 && last?.el.dataset.shard === ix.shards[ix.shards.length - 1]?.id;
      const section = atPdfEnd ? last : candidates[0];
      if (!section) return;
      const infoIdx = shardIndexById(ix.shards, section.el.dataset.shard);
      const info = infoIdx >= 0 ? ix.shards[infoIdx] : void 0;
      if (!info) return;
      if (info.start.kind === "page") {
        const r = (section.pdfPage || section.el).getBoundingClientRect();
        const clip = section.el.getBoundingClientRect();
        loc = {
          v: 1,
          source: {
            ...info.start,
            x: Math.min(
              1,
              Math.max(0, (Math.max(rect.left, clip.left) - r.left) / r.width)
            ),
            y: Math.min(
              1,
              Math.max(0, (Math.max(rect.top, clip.top) - r.top) / r.height)
            )
          }
        };
      } else {
        const visible = Array.from(
          section.el.querySelectorAll("[data-hb-o]")
        ).find(
          (n) => Array.from(n.getClientRects()).some(
            (r2) => r2.bottom > rect.top + 1 && r2.top < rect.top + h && r2.right > rect.left + 1 && r2.left < rect.left + w
          )
        );
        const caret2 = doc.caretRangeFromPoint;
        const r = visible?.getBoundingClientRect(), range = r && caret2?.call(
          doc,
          Math.max(2, Math.min(w - 2, r.left + 2)),
          Math.max(2, Math.min(h - 2, r.top + 4))
        );
        if (range && section.el.contains(range.startContainer))
          loc = pointAt(range.startContainer, range.startOffset, ix.shards);
        if (!loc)
          loc = {
            v: 1,
            source: {
              ...info.start,
              offset: Number(visible?.dataset.hbO ?? offsetOf(info.start))
            }
          };
      }
    }
    startPagination();
    location = {
      locator: loc,
      reason,
      scroll: mode === "scroll" ? { top: port.scrollTop, height: port.clientHeight } : void 0,
      ...o.paginateBook && ix.rendition.layout === "reflowable" ? {
        measuredPage: measuredPage?.(loc.source) ?? (!doublePage() && mode === "paginated" ? flowPages?.pageFromStart : mode === "scroll" && port.scrollTop === 0 ? 1 : void 0),
        pagination: typeof pageAt === "function" ? pageAt(loc.source) : pageAt ?? "pending"
      } : {},
      logicalPage: {
        current: book.locatorToPage(loc),
        total: ix.pages.total,
        exact: ix.pages.exact
      },
      ...mode === "paginated" ? {
        screenPage: ix.rendition.layout === "fixed" ? {
          current: Math.floor(center / (doublePage() ? 2 : 1)) + 1,
          total: Math.ceil(ix.shards.length / (doublePage() ? 2 : 1))
        } : flowPages?.screen
      } : {}
    };
    relocated.emit(location);
    selectionWatcher?.refresh();
  }
  let marks = [];
  let preparedTargets;
  function mark(offset) {
    scrollbars?.(style.color);
    o.translations?.updateProgress(port);
    if (!overlay || !annotations.length && !overlay.firstChild && !preparedTargets)
      return;
    if (!nativeEvents) preparedTargets ??= /* @__PURE__ */ new WeakSet();
    const bounds = port.getBoundingClientRect();
    if (offset) {
      if (pages2.style.writingMode.startsWith("vertical")) {
        bounds.y -= Math.max(0, offset);
        bounds.height += Math.abs(offset);
      } else {
        bounds.x -= Math.max(0, offset);
        bounds.width += Math.abs(offset);
      }
    }
    overlay.style.overflow = offset ? "visible" : "";
    marks = drawAnnotations(
      overlay,
      notes,
      port,
      index().shards,
      annotations,
      mounted,
      preparedTargets,
      bounds
    );
    if (!annotations.length) preparedTargets = void 0;
  }
  function layoutKey() {
    const { imageCss: _imageCss, ...layoutStyle } = style;
    const pdf = book.format === "pdf";
    return JSON.stringify([
      dimensions(),
      mode,
      pdf ? void 0 : [layoutVersion, layoutStyle],
      zoom,
      spread,
      pdf ? pdfLayoutKey(pdfLayout, mode) : void 0
    ]);
  }
  function remember() {
    if (!cache?.enabled || translated()) return;
    clearTimeout(cacheTimer);
    cacheTimer = setTimeout(async () => {
      const key = layoutKey(), measured = Array.from(heights);
      const saved = await cache.get(
        "layouts"
      ) || [];
      await cache.set(
        "layouts",
        [
          { key, heights: measured },
          ...saved.filter((g) => g.key !== key)
        ].slice(0, 3)
      );
    }, 250);
  }
  const topSpacer = container.ownerDocument.createElement("div"), bottomSpacer = container.ownerDocument.createElement("div");
  topSpacer.dataset.spacer = bottomSpacer.dataset.spacer = "";
  function configureWindow() {
    const pair = doublePage(), ix = index();
    port.style.padding = "";
    port.style.overflow = mode === "paginated" && zoom <= 1 && pdfLayout.fit !== "width" ? "hidden" : "auto";
    const scrollFlow = mode === "scroll" && ix.rendition.layout !== "fixed";
    const scrollPadding = scrollFlow && style.padding ? style.padding : "";
    const hasScrollPadding = !!scrollPadding && (parseFloat(scrollPadding) !== 0 || /[^0-9.px\s]/i.test(scrollPadding));
    const centerPages = mode === "paginated" && book.format === "pdf" && pdfLayout.fit !== "width";
    port.style.display = centerPages ? "grid" : "";
    pages2.className = scrollFlow ? "scroll-flow" : "";
    Object.assign(pages2.style, {
      padding: scrollPadding,
      paddingBlockStart: hasScrollPadding ? `max(48px, ${scrollPadding})` : "",
      paddingBlockEnd: hasScrollPadding ? `max(35vh, ${scrollPadding})` : "",
      display: pair ? "grid" : "block",
      margin: centerPages ? "auto" : "",
      width: centerPages ? "max-content" : "",
      gridTemplateColumns: pair ? centerPages ? "repeat(2,max-content)" : "repeat(2,minmax(50%,max-content))" : "",
      alignItems: pair ? centerPages ? "center" : "start" : "",
      direction: pair ? ix.rendition.pageProgression : ""
    });
  }
  function compensate(info, loc, inset = { x: 0, y: 0 }) {
    const section = mounted.get(info.id);
    if (!section) return;
    const point = anchorInset(port, section, info, loc);
    port.scrollTop += point.y - inset.y;
    if (section.el.className === "fixed" && (zoom > 1 || !doublePage()))
      port.scrollLeft += point.x - inset.x;
    rememberProgrammaticScroll();
  }
  function visibleInset(info, loc) {
    const section = mounted.get(info.id);
    if (!section?.el.isConnected) return;
    const inset = anchorInset(port, section, info, loc);
    const scrolledText = mode === "scroll" && location?.scroll && loc.source.kind !== "page" && sectionBounds(section.el).bottom > port.getBoundingClientRect().top;
    if (!scrolledText && inset.y < -32 || inset.y >= port.clientHeight)
      inset.y = 0;
    if (inset.x < -32 || inset.x >= port.clientWidth) inset.x = 0;
    return inset;
  }
  function measureWindow(needed, pair) {
    const boxes = needed.map((p) => sectionBounds(mounted.get(p.id).el));
    let measured = 0, chars = 0;
    needed.forEach((p, i2) => {
      const height = Math.max(
        1,
        !pair && boxes[i2 + 1] ? boxes[i2 + 1].top - boxes[i2].top : boxes[i2].height
      );
      heights.set(p.id, height);
      if (p.kind === "flow" && p.chars.value >= 160) {
        measured += height;
        chars += p.chars.value;
      }
    });
    if (chars) heightPerCharacter = measured / chars;
  }
  async function updateSpacers(shards, start, end, signal) {
    const geometry2 = sectionLayout(), stride = geometry2.doublePage ? 2 : 1;
    let top = 0, bottom = 0, slice2 = performance.now();
    for (let i2 = 0; i2 < shards.length; i2 += stride) {
      if (i2 < start) top += rowHeight(shards, i2, geometry2);
      else if (i2 >= end) bottom += rowHeight(shards, i2, geometry2);
      if (i2 % 256 === 0 && performance.now() - slice2 > 5) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        slice2 = performance.now();
      }
    }
    for (const [el, height] of [
      [topSpacer, top],
      [bottomSpacer, bottom]
    ]) {
      el.style.gridColumn = geometry2.doublePage ? "1 / -1" : "";
      el.style.height = height + "px";
    }
  }
  async function render(target, reason, lastColumn = false, signal = abort.signal, prepared) {
    if (disposed || signal.aborted) return;
    const foreground = signal === abort.signal;
    prerender?.pause();
    if (foreground) moving = true;
    try {
      let evict2 = function() {
        for (const [id, section] of mounted) {
          if (ids.has(id)) continue;
          mounted.delete(id);
          if (prerender) prerender.retain(id, section);
          else releaseSection(section);
        }
      };
      var evict = evict2;
      const resolved = await book.resolve(target, signal);
      if (!foreground && !signal.aborted) readScroll();
      if (signal.aborted) return;
      loadedIndex = index();
      const ix = loadedIndex, loc = resolved.locator;
      const targetIndex = Math.max(0, shardIndexById(ix.shards, resolved.shardId));
      renderedMode = mode;
      if (mode === "paginated" && ix.shards[targetIndex].kind === "flow") {
        center = targetIndex;
        if (!flowPages) {
          pages2.style.cssText = "";
          flowPages = new FlowPages(pages2, port, {
            index,
            load,
            mounted,
            signal: abort.signal,
            limit: Math.max(1, Math.min(5, budgets.viewMountedShards))
          });
        }
        await flowPages.open(
          loc,
          flowSettings(),
          typeof pageAt === "function" ? pageAt.windowAt(loc.source) : void 0
        );
        if (signal.aborted) return;
        loadedIndex = index();
        ready = true;
        where(reason, loc);
        mark();
        return;
      }
      if (flowPages) {
        for (const section of mounted.values()) releaseSection(section);
        mounted.clear();
        flowPages = void 0;
        pages2.style.cssText = "";
      }
      const info = ix.shards[targetIndex], inset = reason === "layout" ? visibleInset(info, loc) : void 0, pair = doublePage(), stride = pair ? 2 : 1;
      const jumped = reason === "navigation" && Math.abs(Math.floor(targetIndex / stride) - Math.floor(center / stride)) > 1;
      if (book.format === "pdf") pdfPageSize ??= info.fixedSize;
      const { start, end } = windowRange(
        ix.shards.length,
        targetIndex,
        Math.max(1, Math.min(5, budgets.viewMountedShards)),
        mode,
        pair
      );
      const needed = ix.shards.slice(start, end), ids = new Set(needed.map((p) => p.id));
      const oldOrder = pages2.querySelectorAll(
        "article[data-shard]"
      );
      const changed = oldOrder.length !== needed.length || needed.some((p, i2) => oldOrder[i2].dataset.shard !== p.id);
      if (!prerender) evict2();
      const staged = /* @__PURE__ */ new Map();
      try {
        let bytes2 = 0;
        for (const p of needed) {
          if (!mounted.has(p.id)) {
            const s = prepared?.get(p.id) ?? prerender?.take(p.id) ?? await load(p, signal, bytes2);
            prepared?.delete(p.id);
            staged.set(p.id, s);
            if (!foreground && !signal.aborted) readScroll();
            if (signal.aborted) return;
            bytes2 += s.bytes;
          }
        }
        if (prerender) {
          if (ready && reason !== "layout" && targetIndex !== center) {
            const first = pair ? targetIndex - targetIndex % 2 : targetIndex;
            for (const p of ix.shards.slice(first, first + (pair ? 2 : 1))) {
              const section = staged.get(p.id) ?? mounted.get(p.id);
              await section?.tiles?.refresh(signal, "prepare");
              if (signal.aborted) return;
            }
          }
          prerender.plan(
            ix.shards,
            targetIndex,
            pair,
            pdfLayout.prerenderPages ?? 2
          );
          evict2();
        }
        center = targetIndex;
        if (prerender && translated()) {
          const geometry2 = sectionLayout();
          for (const section of staged.values()) section.fit?.(geometry2);
        }
        for (const [id, s] of staged) mounted.set(id, s);
        staged.clear();
        configureWindow();
        let previous;
        const children = needed.map((p) => {
          const el = mounted.get(p.id).el;
          if (changed && el.className === "flow") {
            clearJoins(el);
            if (previous) joinParagraphs(previous, el);
            previous = el;
          } else previous = void 0;
          return el;
        });
        if (mode === "scroll") {
          children.unshift(topSpacer);
          children.push(bottomSpacer);
        }
        reconcileWindow(pages2, children);
      } finally {
        for (const section of staged.values()) releaseSection(section);
      }
      if (mode === "scroll") {
        measureWindow(needed, pair);
        await updateSpacers(ix.shards, start, end, signal);
        if (signal.aborted) return;
      }
      let targetInset = inset;
      if (!targetInset && mode === "scroll") {
        const paddingTop = parseFloat(doc.defaultView.getComputedStyle(pages2).paddingTop) || 0;
        const source = loc.source;
        const atBookStart = targetIndex === 0 && (source.kind === "page" ? !source.y && source.char === void 0 : offsetOf(source) === offsetOf(info.start) && !source.char && !loc.text);
        if (atBookStart && paddingTop > 0) {
          targetInset = { x: 0, y: paddingTop };
        } else if (book.format === "pdf" && source.kind === "page" && !source.y && source.char === void 0 && paddingTop > 2) {
          targetInset = { x: 0, y: Math.min(10, paddingTop - 2) };
        }
      }
      compensate(info, loc, targetInset);
      for (const [id, section] of mounted) {
        await section.tiles?.refresh(
          signal,
          prerender?.has(id) ? "retain" : "visible"
        );
        if (!foreground && !signal.aborted) readScroll();
        if (signal.aborted) return;
      }
      ready = true;
      where(reason, lastColumn ? void 0 : loc);
      mark();
      remember();
      prerender?.queue(jumped);
    } finally {
      if (foreground) moving = false;
    }
  }
  let scrollTop = -1, scrollLeft = -1;
  let programmaticScroll;
  function rememberProgrammaticScroll() {
    programmaticScroll = { top: port.scrollTop, left: port.scrollLeft };
  }
  const canScroll = () => mode === "scroll" || book.index.rendition.layout === "fixed";
  let stopScroll;
  function readScroll() {
    if (moving || disposed || !ready || !canScroll() || port.scrollTop === scrollTop && port.scrollLeft === scrollLeft)
      return;
    const current = port.scrollTop;
    scrollTop = current;
    scrollLeft = port.scrollLeft;
    const expected = programmaticScroll;
    programmaticScroll = void 0;
    if (location && expected && Math.abs(current - expected.top) < 2 && Math.abs(scrollLeft - expected.left) < 2) {
      mark();
      return;
    }
    prerender?.pause();
    if (layout2.isPending) layout2.restart();
    else if (Array.from(mounted.values()).some((s) => s.tiles))
      layout2.request(false, 0);
    o.onReadingGesture?.();
    where("user");
    mark();
    if (!location || mode !== "scroll") return;
    const loc = location.locator, at = shardIndex(index().shards, loc.source);
    const stride = doublePage() ? 2 : 1;
    const visible = () => Array.from(mounted.values()).some((s) => {
      const r = sectionBounds(s.el);
      return r.bottom > 0 && r.top < dimensions().h;
    });
    const previousTop = location.scroll?.top;
    function loadScrolledPage(target) {
      void schedule(
        () => draw(target, "user"),
        touch?.turning ? "selection" : void 0
      ).catch((error) => {
        if (disposed || mode !== "scroll") return;
        if (port.scrollTop !== current) {
          scrolled();
          return;
        }
        if (book.format === "pdf" && previousTop !== void 0 && !visible()) {
          port.scrollTop = previousTop;
          rememberProgrammaticScroll();
        }
        if (o.onTurnError) o.onTurnError(error);
        else console.error(error);
      });
    }
    if (at >= 0 && Math.floor(at / stride) !== Math.floor(center / stride))
      loadScrolledPage(loc);
    else if (!visible()) {
      let sum = 0;
      const shards = index().shards, geometry2 = sectionLayout();
      for (let i2 = 0; i2 < shards.length; i2 += stride) {
        sum += rowHeight(shards, i2, geometry2);
        if (sum > current) {
          loadScrolledPage({ v: 1, source: shards[i2].start });
          break;
        }
      }
    }
  }
  function scrolled() {
    if (scrollFrame || moving || disposed || !ready || !canScroll()) return;
    if (container.ownerDocument.hidden) readScroll();
    else
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        readScroll();
      });
  }
  async function draw(l, r, last = false, prepared) {
    preview?.clear();
    await render(l, r, last, abort.signal, prepared);
    if (port) rememberProgrammaticScroll();
  }
  let preview, scriptRevision = 0, scriptUpdate, paintChinese, previewGeometry = false, measureGeometry = false, styleChanged = false;
  function previewLayout() {
    if (!port || disposed) return;
    const loc = location?.locator, shards = index().shards, info = loc && shards[shardIndex(shards, loc.source)];
    const section = info && mounted.get(info.id);
    const inset = previewGeometry && !flowPages && info && loc ? visibleInset(info, loc) : void 0;
    if (previewGeometry && section?.el.className === "flow" && loc && renderedMode === mode) {
      const { w, h } = dimensions();
      (preview ??= new FlowPreview(pages2)).focus(
        section.el,
        loc,
        w,
        h,
        style,
        mode === "scroll"
      );
    }
    paintChinese?.();
    paintChinese = void 0;
    applyRoot();
    const geometry2 = sectionLayout();
    for (const section2 of mounted.values()) section2.fit?.(geometry2);
    if (!previewGeometry) return o.translations?.updateProgress(port);
    prerender?.clear();
    previewGeometry = false;
    heights.clear();
    heightPerCharacter = 0;
    if (!loc || renderedMode !== mode) return;
    if (flowPages) flowPages.reflow(loc, flowSettings());
    else {
      configureWindow();
      if (info) compensate(info, loc, inset);
    }
    mark();
  }
  async function finishLayout(signal) {
    readScroll();
    const loc = location?.locator;
    if (!ready || !loc || disposed || signal.aborted) return;
    if (!measureGeometry) {
      for (const [id, section] of mounted) {
        await section.tiles?.refresh(
          signal,
          prerender?.has(id) ? "retain" : "visible"
        );
        if (signal.aborted) return;
      }
      if (styleChanged) where("layout", loc);
      prerender?.queue();
    } else if (flowPages && renderedMode === mode) {
      const current = flowPages;
      await preview?.restorePages(signal, () => {
        current.align(loc);
        mark();
      });
      if (signal.aborted) return;
      await flowPages.fill(loc, flowSettings(), signal);
      if (signal.aborted) return;
      loadedIndex = index();
      where("layout", loc);
      mark();
    } else {
      const shards = index().shards, info = shards[shardIndex(shards, loc.source)];
      const inset = info && visibleInset(info, loc);
      preview?.clear();
      if (info) compensate(info, loc, inset);
      await render(loc, "layout", false, signal);
    }
    if (!signal.aborted) measureGeometry = styleChanged = false;
  }
  function reflow(geometry2 = true) {
    cancelTurn();
    if (geometry2) touch?.clear();
    if (geometry2) {
      prerender?.pause();
      resetPagination();
    }
    clearTimeout(cacheTimer);
    previewGeometry ||= geometry2;
    measureGeometry ||= geometry2;
    styleChanged = true;
    layout2.request();
  }
  function reportTap(target, x2, y) {
    const host = target.getRootNode().host ?? target;
    if (swipe || !port.contains(host) || target.closest(
      "a,[data-hb-ext],[data-hb-href],img,image,svg,button,input,select,textarea,[data-retry],[data-selection-handle]"
    ) || annotationAt(marks, x2, y) !== void 0)
      return;
    tapped.emit({ x: x2 / frame.clientWidth, y: y / frame.clientHeight });
  }
  const init2 = schedule(async () => {
    await loaded;
    if (disposed) return;
    doc = frame.contentDocument;
    port = doc.getElementById("port");
    requireData(port, "阅读器沙箱无法访问");
    pages2 = doc.getElementById("pages");
    nativeEvents = supportsFrameEvents(doc);
    scrollbars = createScrollbars(surface, port, abort.signal);
    if (nativeEvents) {
      touch = touchSelection(frame, pages2, selectionNavigation, o.onTurnError);
      controls = bindTouchControls(port, {
        signal: abort.signal,
        selection: touch,
        begin: beginSwipe,
        interrupt() {
          swipe?.interrupt();
          pageTurn.interrupt();
        },
        retap(x2, y) {
          const el = doc.elementFromPoint(x2, y);
          if (el) reportTap(el.shadowRoot?.elementFromPoint(x2, y) ?? el, x2, y);
        }
      });
    }
    observeSelection();
    if (o.translations && !nativeEvents)
      o.translations.watchRetries(doc, abort.signal);
    overlay = doc.getElementById("overlay");
    if (o.pageMargin) {
      const { element } = o.pageMargin;
      element.id = "page-margin";
      element.style.cssText = "position:absolute;pointer-events:none;user-select:none;-webkit-user-select:none";
      doc.body.append(element);
    }
    applyRoot();
    const saved = await cache?.get("layouts");
    for (const [id, n] of saved?.find((g) => g.key === layoutKey())?.heights || [])
      heights.set(id, n);
    stopScroll = listenForScroll(
      port,
      container.ownerDocument,
      canScroll,
      scrolled
    );
    notes.addEventListener("click", (e) => {
      const note = elementOf(e.target)?.closest(
        "[data-note]"
      )?.dataset.note;
      if (note !== void 0) annotationSelected.emit(note);
    });
    prepareLinks = listenForClicks(
      frame,
      port,
      abort.signal,
      (target, event) => {
        const retry = target.closest("[data-retry]")?.dataset.retry;
        if (retry) {
          if (event) {
            event.preventDefault();
            o.translations?.retry.emit(retry);
          }
          return;
        }
        const a = target.closest(
          "[data-hb-ext],[data-hb-href],a[data-link]"
        );
        if (!a) {
          if (doc.getSelection()?.isCollapsed === false || touch?.active)
            return;
          if (!target.closest("img,image,svg")) {
            if (event) reportTap(target, event.clientX, event.clientY);
            return;
          }
          if (!selectedImage.size) return;
          const host = target.getRootNode().host ?? target;
          const article = host.closest("article[data-shard]");
          const section = article && mounted.get(article.dataset.shard);
          const image = section && readImage(frame, target, section, budgets);
          if (image) selectedImage.emit(image);
          return;
        }
        event?.preventDefault();
        const d = a.dataset;
        if (d.hbExt) external.emit(d.hbExt);
        else if (d.link) {
          const link = JSON.parse(d.link);
          if (link.kind === "external") external.emit(link.url);
          else void view.goTo(link);
        } else if (d.hbHref) {
          const [href, ...fragment] = d.hbHref.split("#");
          void view.goTo({ kind: "entry", href, fragment: fragment.join("#") });
        }
      }
    );
    listenForAnnotationClicks(frame, {
      nativeEvents,
      signal: abort.signal,
      select: annotationSelected.emit,
      hitTest: (x2, y) => annotationAt(marks, x2, y)
    });
    await draw(
      o.initialLocator || { v: 1, source: index().shards[0].start },
      "initial"
    );
  });
  function checkDimensions() {
    if (!ready || size || disposed) return;
    const { w, h } = dimensions();
    if (w !== observedWidth || h !== observedHeight) reflow();
  }
  const observer = new ResizeObserver(checkDimensions);
  observer.observe(viewport);
  function beginSwipe(direction) {
    if (swipe || !canStep(direction) || mode !== "paginated" || preview?.active || layout2.isPending)
      return;
    const spread2 = doublePage();
    const stride = spread2 ? 2 : 1;
    const offset = flowPages?.previewOffset(direction, spread2);
    const next = center - center % stride + direction * stride;
    const staged = /* @__PURE__ */ new Map();
    let nextFlow;
    function previewMargin(layer) {
      const flow2 = nextFlow ?? flowPages;
      const delta = nextFlow ? 0 : direction;
      const at = flow2 ? flow2.locationAt(delta) : { v: 1, source: index().shards[next].start };
      const fromStart = spread2 ? void 0 : flow2?.pageFromStart;
      o.pageMargin?.preview(
        layer,
        at,
        measuredPage?.(at.source) ?? (fromStart ? fromStart + delta : void 0)
      );
    }
    let complete = false;
    o.onReadingGesture?.();
    pageTurn.cancel();
    layout2.hold();
    prerender?.pause();
    notes.hidden = true;
    if (offset && annotations.length && pageTurn.effect === "slide" && canSlideColumns(pages2))
      mark(offset);
    swipe = dragPage(pages2, {
      effect: pageTurn.effect,
      sign: index().rendition.pageProgression === "rtl" ? -direction : direction,
      offset,
      spread: spread2,
      previewMargin,
      async prepare(face, signal) {
        const shards = index().shards;
        if (offset === void 0 && flowPages) {
          const current = flowPages;
          nextFlow = new FlowPages(face.pages, face.port, {
            index,
            signal,
            mounted: staged,
            load: (info) => load(
              info,
              signal,
              Array.from(staged.values()).reduce(
                (sum, section) => sum + section.bytes,
                0
              )
            ),
            limit: Math.max(1, Math.min(5, budgets.viewMountedShards))
          });
          const previous = direction < 0 && !spread2 && current.needsPreviousWindow && typeof pageAt === "function" && location ? pageAt.starts[pageAt(location.locator.source).current - 2] : void 0;
          if (previous && typeof pageAt === "function")
            await nextFlow.open(
              { v: 1, source: previous },
              flowSettings(),
              pageAt.windowAt(previous)
            );
          else if (await current.step(direction, flowSettings(), nextFlow))
            return false;
        } else if (!flowPages) {
          let bytes2 = 0;
          for (const p of shards.slice(next, next + stride)) {
            if (p.kind === "flow") return false;
            const section = prerender?.take(p.id) ?? await load(p, signal, bytes2);
            if (signal.aborted) {
              releaseSection(section);
              return false;
            }
            staged.set(p.id, section);
            await section.tiles?.refresh(signal, "prepare");
            if (signal.aborted) return false;
            bytes2 += section.bytes;
            face.pages.append(section.el);
          }
        }
        if (signal.aborted || offset === void 0 && !staged.size)
          return false;
        if (annotations.length) {
          const visible = staged.size ? staged : new Map(
            Array.from(mounted, ([id, s]) => {
              const el = face.pages.querySelector(
                'article[data-shard="' + CSS.escape(id) + '"]'
              );
              return [id, { ...s, el }];
            })
          );
          drawAnnotations(
            face.overlay,
            doc.createElement("div"),
            face.port,
            shards,
            annotations,
            visible
          );
        }
        complete = true;
        return true;
      },
      commit: (settled, signal) => schedule(async () => {
        await settled;
        if (signal.aborted || disposed) return;
        if (complete && nextFlow && flowPages) {
          nextFlow.adopt(flowPages);
          flowPages = nextFlow;
          loadedIndex = index();
          where("user");
          mark();
        } else
          await advance(direction, stride, complete ? staged : void 0);
      }, "swipe"),
      release() {
        for (const [id, s] of staged) {
          if (prerender && !disposed && complete) prerender.retain(id, s);
          else releaseSection(s);
        }
        staged.clear();
        if (!disposed) prerender?.queue();
        swipe = void 0;
        notes.hidden = false;
        if (!disposed && overlay.style.overflow) mark();
        layout2.release();
      },
      failure: o.onTurnError ?? ((error) => console.error(error))
    });
    return swipe;
  }
  async function step(direction, animate = true) {
    const stride = doublePage() ? 2 : 1;
    await schedule(
      async () => {
        if (!ready) return;
        if (preview?.active && location) {
          const loc = location.locator, shards = index().shards, info = shards[shardIndex(shards, loc.source)];
          const inset = !flowPages && info ? visibleInset(info, loc) : void 0;
          preview.clear();
          if (flowPages) flowPages.align(loc);
          else if (info) compensate(info, loc, inset);
        }
        const turning = animate && mode === "paginated" && doublePage() === (stride === 2) && canStep(direction);
        if (turning) o.onReadingGesture?.();
        if (turning && pageTurn.enabled) {
          const sign = index().rendition.pageProgression === "rtl" ? -direction : direction;
          const offset = gestureEnabled && pageTurn.effect === "slide" && canSlideColumns(pages2) && !(extendPaper && annotations.length) ? flowPages?.previewOffset(direction, stride === 2) : void 0;
          return pageTurn.play(
            pages2,
            sign,
            stride === 2,
            async () => {
              if (!disposed) await advance(direction, stride);
            },
            offset === void 0 ? void 0 : { offset, mark }
          );
        }
        await advance(direction, stride);
      },
      animate ? void 0 : "selection"
    );
  }
  async function advance(direction, stride, prepared) {
    if (flowPages) {
      if (direction < 0 && flowPages.needsPreviousWindow && typeof pageAt === "function" && location && !doublePage()) {
        const { current } = pageAt(location.locator.source);
        const previous = pageAt.starts[current - 2];
        if (previous) return draw({ v: 1, source: previous }, "user");
      }
      const outside2 = await flowPages.step(direction, flowSettings());
      if (disposed) return;
      if (outside2) {
        await draw(outside2, "user");
        return;
      }
      loadedIndex = index();
      where("user");
      mark();
      return;
    }
    if (mode === "scroll" && location?.locator.source.kind === "page") {
      const target2 = index().shards[location.locator.source.page - 1 + direction];
      if (target2) await draw({ v: 1, source: target2.start }, "user");
      return;
    }
    if (mode === "scroll") {
      const old = port.scrollTop;
      port.scrollTop += direction * dimensions().h * 0.9;
      if (old !== port.scrollTop) {
        programmaticScroll = void 0;
        if (touch?.turning) readScroll();
        else {
          where("user");
          scrolled();
        }
        return;
      }
    }
    const next = center - center % stride + direction * stride, target = index().shards[next];
    if (target)
      await draw(
        { v: 1, source: target.start },
        "user",
        direction < 0,
        prepared
      );
  }
  const indexSub = book.onDidChangeIndex(() => {
    startPagination();
    if (!ready || moving || mode !== "scroll" || loadedIndex.shards.length === index().shards.length)
      return;
    measureGeometry = true;
    layout2.request(false);
  });
  const view = {
    visibleRange() {
      if (ready && !disposed) return visibleRange(port, pages2, index().shards);
    },
    refreshTranslations(geometry2, ids) {
      if (ids && !moving && ready && book.format !== "pdf" && mounted.size && Array.from(mounted.values()).every(
        ({ translationIds }) => translationIds && !ids.some((id) => translationIds.has(id))
      )) {
        if (geometry2) {
          for (const id of heights.keys())
            if (!mounted.has(id)) heights.delete(id);
          resetPagination();
          startPagination();
        }
        return;
      }
      reflow(geometry2);
    },
    pageNumber(at) {
      if (index().rendition.layout === "fixed") {
        const i2 = shardIndex(index().shards, at.source);
        return i2 < 0 ? void 0 : i2 + 1;
      }
      return typeof pageAt === "function" ? pageAt(at.source).current : void 0;
    },
    pageStart(page) {
      const point = index().rendition.layout === "fixed" ? index().shards[page - 1]?.start : typeof pageAt === "function" ? pageAt.starts[page - 1] : void 0;
      return point ? { v: 1, source: point } : void 0;
    },
    get location() {
      return location;
    },
    async whenReady() {
      await init2;
      checkDimensions();
      while (!disposed) {
        const operations = chain;
        await operations;
        if (scriptUpdate) await scriptUpdate;
        const settled = layout2.whenSettled();
        await settled;
        if (operations === chain && settled === layout2.whenSettled()) return;
      }
    },
    onDidRelocate: relocated.on,
    onDidTap: tapped.on,
    onDidSelectExternalLink: external.on,
    onDidSelectImage: selectedImage.on,
    onDidSelectAnnotation: annotationSelected.on,
    goTo: (target) => schedule(async () => {
      const l = await book.resolve(target, abort.signal);
      await draw(l.locator, "navigation");
    }),
    nextPage: () => step(1),
    prevPage: () => step(-1),
    setTouchControls(gesture, options) {
      if (gesture === gestureEnabled && options?.color === selectionOptions?.color && options?.includeMouse === selectionOptions?.includeMouse)
        return;
      if (gesture !== gestureEnabled) cancelTurn();
      if (!!options !== !!selectionOptions || options?.includeMouse !== selectionOptions?.includeMouse)
        view.clearSelection();
      gestureEnabled = gesture;
      selectionOptions = options;
      if (ready) configureTouch();
    },
    setPageTurnAnimation(value) {
      if (pageTurn.effect === value) return;
      cancelTurn();
      pageTurn.effect = value;
    },
    setMode(value) {
      if (mode === value) return;
      mode = value;
      reflow();
      void schedule(async () => {
        if (location && renderedMode !== mode)
          await draw(location.locator, "layout");
      });
    },
    setSpread(value) {
      if (spread === value) return;
      spread = value;
      reflow();
    },
    setPdfLayout(value) {
      const next = validatePdfLayout(value);
      const changed = pdfLayoutKey(next, mode) !== pdfLayoutKey(pdfLayout, mode);
      pdfLayout = next;
      if (changed) reflow();
    },
    setZoom(value) {
      requireData(Number.isFinite(value) && value > 0, "缩放比例无效");
      if (value === zoom) return;
      zoom = value;
      reflow();
    },
    updateStyle(value) {
      const changes = Object.keys(value).filter(
        (key) => value[key] !== style[key]
      );
      if (!changes.length) return;
      style = { ...style, ...value };
      if (book.format === "pdf" || changes.every((key) => key === "imageCss")) {
        cancelTurn();
        if (doc) {
          applyStyle();
          if (book.format === "pdf" && translated())
            for (const panel of pages2.querySelectorAll(
              "[data-pdf-translation]"
            ))
              applyReaderStyle(panel, style, book.index.rendition);
        }
        return;
      }
      if (changes.includes("chineseScript")) {
        const script = style.chineseScript;
        const revision = ++scriptRevision;
        clearTimeout(cacheTimer);
        resetPagination();
        scriptUpdate = schedule(async () => {
          if (revision !== scriptRevision) return;
          const paint = await prepareChinese(
            Array.from(mounted.values(), (s) => s.el),
            book,
            script,
            abort.signal
          );
          if (disposed || revision !== scriptRevision) return;
          paintChinese = paint;
          reflow();
        });
        return;
      }
      reflow(
        changes.some(
          (key) => key !== "color" && key !== "background" && key !== "imageCss"
        )
      );
    },
    resize(value) {
      if (size?.width === value?.width && size?.height === value?.height)
        return;
      size = value;
      reflow();
    },
    getMetrics() {
      const sections = [...mounted.values(), ...prerender?.detached ?? []];
      return {
        mountedShards: mounted.size,
        decodedImageBytes: sections.reduce((n, s) => n + s.bytes, 0),
        resourceUrls: sections.reduce(
          (n, s) => n + s.resources.size + (s.tiles?.count || 0),
          0
        )
      };
    },
    onDidChangeSelection: (listener) => subscribeSelection(selectionChanged.on(listener)),
    onDidChangeSelectionEdge: (listener) => subscribeSelection(selectionEdge.on(listener)),
    clearSelection() {
      touch?.clear();
      drag?.reset();
      doc?.getSelection()?.removeAllRanges();
      selectionWatcher?.refresh();
    },
    getAnnotationRect(id) {
      let left = Infinity, top = Infinity, right = 0, bottom = 0;
      for (const m of marks) {
        if (m.annotation.id !== id) continue;
        left = Math.min(left, m.left);
        top = Math.min(top, m.top);
        right = Math.max(right, m.right);
        bottom = Math.max(bottom, m.bottom);
      }
      if (right > left && bottom > top)
        return hostRect(frame, {
          left,
          top,
          width: right - left,
          height: bottom - top
        });
    },
    setAnnotations(list) {
      annotations = list;
      if (preparedTargets) preparedTargets = /* @__PURE__ */ new WeakSet();
      if (ready) mark();
    },
    dispose() {
      if (closing) return closing;
      disposed = true;
      cancelTurn();
      resetPagination();
      const prefetch = prerender?.dispose();
      abort.abort();
      const background = layout2.dispose();
      observer.disconnect();
      stopScroll?.();
      selectionWatcher?.dispose();
      drag?.dispose();
      selectionEdge.clear();
      selectionChanged.clear();
      indexSub.dispose();
      cancelAnimationFrame(scrollFrame);
      clearTimeout(cacheTimer);
      closing = Promise.all([chain, background, prefetch]).then(() => {
        preview?.clear();
        preview = void 0;
        flowPages = void 0;
        for (const s of mounted.values()) releaseSection(s);
        mounted.clear();
        surface.remove();
        URL.revokeObjectURL(frameUrl);
        relocated.clear();
        tapped.clear();
        external.clear();
        selectedImage.clear();
        annotationSelected.clear();
        onDispose?.();
      });
      return closing;
    }
  };
  return view;
}

// src/client/index.ts
var MAX_SHARED_PDF_BASES = 4;
var sharedPdfModules = /* @__PURE__ */ new Map();
function createEbookClient(options = {}) {
  const sources = /* @__PURE__ */ new Map(), workers = /* @__PURE__ */ new Set(), views = /* @__PURE__ */ new Set();
  const modules = /* @__PURE__ */ new Map();
  const inlineScripts = /* @__PURE__ */ new Map();
  let seq = 0, disposed = false, opening = false, book, general;
  function connect(pdf) {
    const kind = pdf ? "pdf" : "book";
    let url = pdf ? options.worker?.pdfScriptUrl : options.worker?.scriptUrl;
    if (!url) {
      url = inlineScripts.get(kind);
      if (!url) {
        url = URL.createObjectURL(
          new Blob([pdf ? "" : ""], {
            type: "text/javascript"
          })
        );
        inlineScripts.set(kind, url);
      }
    }
    let w;
    try {
      w = new Worker(url);
    } catch (error) {
      if (inlineScripts.get(kind) === url) {
        inlineScripts.delete(kind);
        URL.revokeObjectURL(url);
      }
      throw error;
    }
    if (pdf) {
      const base = new URL(
        options.worker?.assetsBaseUrl || ".",
        options.worker?.pdfScriptUrl ? new URL(
          options.worker.pdfScriptUrl,
          globalThis.document?.baseURI ?? import.meta.url
        ) : import.meta.url
      );
      const baseDir = base.href.endsWith("/") ? base.href : base.href + "/";
      if (options.reusePdfModules) {
        const shared = sharedPdfModules.get(baseDir);
        if (shared) {
          for (const [name, module] of shared) {
            if (!modules.has(name)) modules.set(name, module);
          }
        }
      }
      w.addEventListener("message", (e) => {
        if (e.data.type === "compiled") {
          modules.set(e.data.name, e.data.module);
          if (options.reusePdfModules) {
            let bucket = sharedPdfModules.get(baseDir);
            if (bucket) sharedPdfModules.delete(baseDir);
            else bucket = /* @__PURE__ */ new Map();
            bucket.set(e.data.name, e.data.module);
            sharedPdfModules.set(baseDir, bucket);
            while (sharedPdfModules.size > MAX_SHARED_PDF_BASES) {
              sharedPdfModules.delete(sharedPdfModules.keys().next().value);
            }
          }
        }
      });
      w.postMessage({
        type: "asset",
        modules: Array.from(modules),
        url: new URL("pdfium.wasm", baseDir).href
      });
    }
    let update;
    const rpc = new Rpc(
      w,
      async (name, [id, a, b], s) => {
        if (name === "read") {
          const src = sources.get(id);
          requireData(src, "文件句柄已关闭");
          try {
            return await src.read(a, b, s);
          } catch (e) {
            check(s);
            throw new EbookError("source-failed", String(e), e);
          }
        }
        const store = options.cache;
        if (name === "cacheGet") return store.get(id);
        if (name === "cacheSet") return store.set(id, a);
        if (name === "cacheSetMany") {
          for (const e of id) await store.set(e.key, e.value);
          return;
        }
        throw new EbookError("unsupported", "未知宿主调用");
      },
      (_, args) => update?.(args)
    );
    const connection = {
      rpc,
      setUpdate(fn) {
        update = fn;
      },
      stop() {
        rpc.dispose();
        w.terminate();
        workers.delete(connection);
      }
    };
    w.onerror = (e) => {
      rpc.dispose(
        new EbookError("unsupported", e.message || "Worker 加载失败")
      );
      w.terminate();
      workers.delete(connection);
      if (general === connection) general = void 0;
    };
    workers.add(connection);
    return connection;
  }
  async function access(source, o, inspect) {
    requireData(!disposed, "客户端已关闭");
    check(o.signal);
    const handle = ++seq, blob = localBlob(source);
    sources.set(handle, source);
    const arg = {
      handle,
      size: source.size,
      blob,
      budgets: options.budgets,
      cache: !!options.cache && !!o.cacheKey
    };
    const { signal, ...settings } = o;
    let dedicated, keep = false;
    try {
      if (/\.pdf$/i.test(o.fileName || "")) dedicated = connect(true);
      const probe = new RangeReader(source, {
        ...defaults,
        sourceInFlightBytes: 1024
      });
      const head = await probe.read(0, Math.min(1024, source.size), signal);
      const pdf = utf8.decode(head).includes("%PDF-");
      check(signal);
      requireData(!disposed, "客户端已关闭");
      if (!pdf && dedicated) {
        dedicated.stop();
        dedicated = void 0;
      }
      const connection = pdf ? dedicated ??= connect(true) : general ??= connect(false);
      const { rpc } = connection;
      if (inspect) return await rpc.call("inspect", [arg, settings], signal);
      const opened = await rpc.call("open", [arg, settings], signal);
      let index = opened.index, alive = true;
      const lifetime = new AbortController();
      const listeners = /* @__PURE__ */ new Set(), pending = /* @__PURE__ */ new Set();
      const call = (m, args, s) => {
        if (!alive)
          return Promise.reject(new EbookError("aborted", "书籍已关闭"));
        const signal2 = new AbortController(), abort = () => signal2.abort();
        if (s?.aborted) abort();
        lifetime.signal.addEventListener("abort", abort, { once: true });
        s?.addEventListener("abort", abort, { once: true });
        const work = rpc.call(m, args, signal2.signal);
        const finished = () => {
          pending.delete(work);
          lifetime.signal.removeEventListener("abort", abort);
          s?.removeEventListener("abort", abort);
        };
        pending.add(work);
        work.then(finished, finished);
        return work;
      };
      connection.setUpdate(
        ([fields, start, count, insert]) => {
          index = {
            ...fields,
            shards: [
              ...index.shards.slice(0, start),
              ...insert,
              ...index.shards.slice(start + count)
            ]
          };
          for (const listener of listeners) listener(index);
        }
      );
      let closing;
      let chinese;
      const ensureChinese = () => chinese ??= call("chinese", [chineseData]).catch((error) => {
        chinese = void 0;
        throw error;
      });
      const result = {
        format: opened.format,
        get index() {
          return index;
        },
        onDidChangeIndex(fn) {
          listeners.add(fn);
          return { dispose: () => listeners.delete(fn) };
        },
        resolve: (t, s) => call("resolve", [t], s),
        readShard: (id, s) => call("shard", [id], s),
        readShardAt: (l, s) => call("at", [l], s),
        extractText: (id, s) => call("text", [id], s),
        readResource: (id, s) => call("resource", [id], s),
        renderPage: (id, o2, s) => call("render", [id, o2], s),
        renderPageBlob: (id, o2, s) => call("renderBlob", [id, o2], s),
        readTextLayer: (id, s) => call("layer", [id], s),
        contentPage: (page, s) => call("contentPage", [page], s),
        contentCount: (s) => call("contentCount", [], s),
        around: (loc, before, after, maxPages, s) => call("around", [loc, before, after, maxPages], s),
        getMetrics: () => call("metrics", []),
        buildIndex: (s) => call("build", [], s),
        pageToLocator: (p) => atPage(index, p),
        locatorToPage: (l) => pageOf(index, l),
        async convertChinese(texts, script, signal2) {
          await ensureChinese();
          return call("convertChinese", [texts, script], signal2);
        },
        async *search(query, opts = {}) {
          const id = ++seq, { signal: signal2, ...rest } = opts;
          if (opts.ignoreChineseScript) await ensureChinese();
          await call("search", [id, { query, ...rest }], signal2);
          try {
            while (alive) {
              const next = await call(
                "next",
                [id],
                signal2
              );
              if (next.done) break;
              yield next.value;
            }
          } finally {
            if (alive) await call("stop", [id]).catch(() => {
            });
          }
        },
        close() {
          if (closing) return closing;
          alive = false;
          lifetime.abort();
          closing = (async () => {
            try {
              const snapshot = [...views];
              for (const v of snapshot) await v.dispose();
              await Promise.allSettled(pending);
              await rpc.call("close");
            } finally {
              connection.setUpdate();
              listeners.clear();
              sources.delete(handle);
              dedicated?.stop();
              book = void 0;
            }
          })();
          return closing;
        }
      };
      book = result;
      keep = true;
      return result;
    } finally {
      if (!keep) {
        sources.delete(handle);
        dedicated?.stop();
      }
    }
  }
  let layoutCache;
  return {
    inspect: (source, hint, signal) => access(source, { ...hint, signal }, true),
    async open(source, o = {}) {
      requireData(!book && !opening, "请先关闭当前书籍");
      opening = true;
      try {
        const b = await access(source, o, false);
        const prefix = cachePath(o, source.size);
        layoutCache = new BookCache(
          options.cache,
          prefix && b.format === "txt" ? prefix + "flow/v2/" : prefix
        );
        return b;
      } finally {
        opening = false;
      }
    },
    createView(o) {
      requireData(!disposed && o.book === book, "书籍不属于此客户端");
      const v = mountBookView(
        o,
        { ...defaults, ...options.budgets },
        layoutCache,
        () => views.delete(v)
      );
      views.add(v);
      return v;
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      try {
        await book?.close();
      } finally {
        for (const w of workers) w.stop();
        sources.clear();
        modules.clear();
        for (const url of inlineScripts.values()) URL.revokeObjectURL(url);
        inlineScripts.clear();
      }
    }
  };
}

// src/api.ts
function session({ source, cache, assetsBaseUrl }, reusePdfModules = false) {
  requireData(
    source.id && source.fileName && Number.isSafeInteger(source.size) && source.size > 0,
    "无效的电子书来源"
  );
  const base = assetsBaseUrl ? new URL(
    assetsBaseUrl.replace(/\/?$/, "/"),
    globalThis.document?.baseURI ?? import.meta.url
  ).href : void 0;
  const kv = cache && {
    get: (key) => cache.get(key),
    set: (key, value) => cache.set(key, value)
  };
  const client = createEbookClient({
    cache: kv,
    reusePdfModules,
    worker: base ? {
      scriptUrl: base + "ebook.worker.js",
      pdfScriptUrl: base + "pdf.worker.js",
      assetsBaseUrl: base
    } : void 0
  });
  const options = { fileName: source.fileName, cacheKey: source.id };
  const store = new BookCache(kv, cachePath(options, source.size));
  return {
    client,
    store,
    open: (signal, at, headless = true) => client.open(source, { ...options, signal, at, headless })
  };
}
function infoOf(metadata, format, layout2) {
  const {
    title,
    authors,
    language,
    publisher,
    description,
    publishedAt,
    identifiers
  } = metadata;
  return {
    title,
    authors,
    language,
    publisher,
    description,
    publishedAt,
    identifiers,
    layout: layout2,
    format
  };
}
var BOOK_FORMATS = /* @__PURE__ */ new Set(["epub", "txt", "pdf", "mobi", "azw3"]);
function validBookInfo(v) {
  if (!v || typeof v !== "object") return false;
  const info = v;
  return typeof info.title === "string" && BOOK_FORMATS.has(info.format) && (info.layout === "reflowable" || info.layout === "fixed") && Array.isArray(info.authors) && Array.isArray(info.identifiers);
}
async function getBookInfo(input, signal) {
  check(signal);
  const { client, store } = session(input);
  try {
    if (store.enabled) {
      const rawSaved = await store.getRaw(
        "metadata/v2"
      );
      check(signal);
      if (validBookInfo(rawSaved?.meta?.info)) {
        const cover3 = rawSaved.binary ? new Blob([new Uint8Array(rawSaved.binary)], {
          type: rawSaved.meta.type
        }) : void 0;
        return { ...rawSaved.meta.info, cover: cover3 };
      }
      const saved = await store.get("metadata");
      check(signal);
      if (validBookInfo(saved?.info)) {
        try {
          const cover3 = saved.image ? new Blob(
            [Uint8Array.from(atob(saved.image), (c) => c.charCodeAt(0))],
            { type: saved.type }
          ) : void 0;
          return { ...saved.info, cover: cover3 };
        } catch {
        }
      }
    }
    const summary = await client.inspect(
      input.source,
      { fileName: input.source.fileName },
      signal
    );
    const info = infoOf(summary.metadata, summary.format, summary.layout);
    const resource = summary.cover;
    const cover2 = resource ? new Blob([new Uint8Array(resource.bytes)], { type: resource.mediaType }) : void 0;
    if (store.enabled) {
      await store.setRaw(
        "metadata/v2",
        { info, type: resource?.mediaType },
        resource?.bytes
      );
    }
    check(signal);
    return { ...info, cover: cover2 };
  } finally {
    await client.dispose();
  }
}
async function read3(input, signal, fn, key, valid) {
  check(signal);
  const { client, open, store } = session(input);
  try {
    if (key) {
      const saved = await store.get(key);
      check(signal);
      if (saved !== void 0 && (!valid || valid(saved))) return saved;
    }
    const value = await fn(await open(signal));
    if (key) await store.set(key, value);
    check(signal);
    return value;
  } finally {
    await client.dispose();
  }
}
var getPageCount = (input, signal) => read3(
  input,
  signal,
  (b) => b.contentCount(signal),
  "content/count/v2",
  (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 1
);
async function getPage(input, page, signal) {
  requireData(Number.isSafeInteger(page) && page >= 1, "页码无效");
  return read3(
    input,
    signal,
    (b) => b.contentPage(page, signal),
    "content/page/v2/" + page,
    (v) => !!v && typeof v === "object" && v.page === page && Array.isArray(v.blocks) && v.blocks.every(
      (b) => !!b && typeof b === "object" && typeof b.text === "string" && b.location?.v === 1 && !!b.location.source
    ) && v.location?.v === 1 && !!v.location.source
  );
}
async function readAround(input, location, { before = 200, after = 500, maxPages = 5, signal } = {}) {
  requireData(
    [before, after].every((n) => Number.isSafeInteger(n) && n >= 0),
    "上下文长度无效"
  );
  requireData(Number.isSafeInteger(maxPages) && maxPages > 0, "上下文页数无效");
  return read3(
    input,
    signal,
    (b) => b.around(location, before, after, maxPages, signal)
  );
}
async function* searchBook(input, query, options = {}) {
  check(options.signal);
  if (!query || options.limit === 0) return;
  const { client, open } = session(input);
  try {
    const book = await open(options.signal);
    yield* book.search(query, options);
  } finally {
    await client.dispose();
  }
}

// src/view/interactions.ts
function bindReaderControls({ container: paper, pageTurnButtons }, settings, turn, dismiss, signal) {
  const document2 = paper.ownerDocument;
  const window2 = document2.defaultView;
  let held;
  let timer;
  let pendingTurns = 0;
  function stop() {
    window2.clearTimeout(timer);
    held = void 0;
  }
  async function step(direction) {
    pendingTurns++;
    try {
      await turn(direction);
    } catch (error) {
      if (signal.aborted) return;
      stop();
      if (pageTurnButtons?.onError) pageTurnButtons.onError(error);
      else console.error(error);
    } finally {
      pendingTurns--;
    }
  }
  function press(input, direction) {
    stop();
    held = input;
    function repeat() {
      timer = window2.setTimeout(repeat, settings().pageTurnIntervalMs ?? 200);
      if (!pendingTurns) void step(direction);
    }
    timer = window2.setTimeout(repeat, settings().pageTurnDelayMs ?? 400);
    void step(direction);
  }
  function stopKey() {
    if (typeof held === "string") stop();
  }
  function keyUp(event) {
    if (event.key === held) stop();
  }
  function keyDown(event) {
    if (event.key === "Escape" && !event.isComposing) {
      stop();
      dismiss();
      return;
    }
    const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
    if (!back && event.key !== "ArrowRight" && event.key !== "ArrowDown")
      return;
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    const target = event.target;
    if (target?.isContentEditable || target?.closest?.(
      'input, textarea, select, [role="separator"], [role="tablist"]'
    ))
      return;
    event.preventDefault();
    if (!event.repeat) press(event.key, back ? -1 : 1);
  }
  function bindButton(button, direction) {
    function release(event) {
      if (held === event.pointerId) stop();
    }
    button.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.isPrimary || event.button !== 0 || button.disabled) return;
        button.setPointerCapture(event.pointerId);
        press(event.pointerId, direction);
      },
      { signal }
    );
    button.addEventListener("pointerup", release, { signal });
    button.addEventListener("pointercancel", release, { signal });
    button.addEventListener("lostpointercapture", release, { signal });
    button.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) press(event.key, direction);
      },
      { signal }
    );
    button.addEventListener(
      "click",
      (event) => {
        if (!event.detail) void step(direction);
      },
      { signal }
    );
    button.addEventListener("blur", stopKey, { signal });
  }
  if (pageTurnButtons) {
    bindButton(pageTurnButtons.previous, -1);
    bindButton(pageTurnButtons.next, 1);
  }
  signal.addEventListener("abort", stop, { once: true });
  document2.addEventListener("visibilitychange", stop, { signal });
  window2.addEventListener("blur", stop, { signal });
  window2.addEventListener("keyup", keyUp, { signal, capture: true });
  paper.addEventListener("focusout", stopKey, { signal });
  paper.addEventListener("keydown", keyDown, { signal });
  const frame = paper.querySelector("iframe");
  const doc = frame?.contentDocument;
  if (!doc) return;
  if (supportsFrameEvents(doc)) {
    doc.addEventListener("keydown", keyDown, { signal });
    doc.addEventListener("keyup", keyUp, { signal, capture: true });
    doc.defaultView?.addEventListener("blur", stopKey, { signal });
  }
}

// src/reader.ts
function layout(s, book) {
  requireData(
    s.chineseScript === void 0 || ["original", "simplified", "traditional"].includes(s.chineseScript),
    "中文显示模式无效"
  );
  for (const ms of [s.pageTurnDelayMs, s.pageTurnIntervalMs]) {
    requireData(
      ms === void 0 || Number.isInteger(ms) && ms > 0 && ms <= 2147483647,
      "长按翻页时间无效"
    );
  }
  const display = s.mode ?? "scroll";
  const pdf = book?.format === "pdf";
  const { colorMode, contrast, ...pdfLayout } = s.pdf ?? {};
  const px = (n) => n === void 0 ? void 0 : n + "px";
  const em = (n) => n === void 0 ? void 0 : n + "em";
  const typography = {
    fontFamily: s.fontFamily,
    fontSize: px(s.fontSize),
    lineHeight: s.lineHeight,
    letterSpacing: px(s.letterSpacing),
    paragraphSpacing: em(s.paragraphSpacing),
    paragraphIndent: s.paragraphIndent === "auto" ? "auto" : em(s.paragraphIndent),
    padding: px(s.padding),
    color: s.color
  };
  const style = pdf ? { ...typography, ...pdfStyle(display, colorMode, s.background, contrast) } : {
    ...typography,
    chineseScript: book?.index.rendition.layout === "fixed" || s.chineseScript === "original" ? void 0 : s.chineseScript,
    background: s.background,
    imageCss: imageStyle(s.imageColorMode, s.imageContrast)
  };
  const zoom = s.zoom ?? 1;
  requireData(Number.isFinite(zoom) && zoom > 0, "缩放比例无效");
  return {
    style,
    zoom,
    pageTurnAnimation: s.pageTurnAnimation,
    pageTurnGesture: s.pageTurnGesture,
    touchSelection: s.touchSelection,
    pdfLayout: validatePdfLayout(pdfLayout),
    mode: display === "scroll" ? "scroll" : "paginated",
    spread: display === "double" ? "double" : "single"
  };
}
function defaultToc(book) {
  const index = book.index;
  function convert(nodes2) {
    return nodes2.map((n) => ({
      id: n.id,
      title: n.label,
      target: {
        v: 1,
        source: n.resolved ?? (n.target.kind === "entry" ? { ...n.target, offset: 0 } : n.target)
      },
      children: convert(n.children)
    }));
  }
  if (index.toc.length)
    return {
      toc: convert(index.toc),
      tocSource: book.format === "txt" ? "detected" : "original"
    };
  const toc = index.chapters.flatMap(
    (c, i2) => c.resolved ? [
      {
        id: "c" + i2,
        title: c.title,
        target: { v: 1, source: c.resolved }
      }
    ] : []
  );
  if (!toc.length && book.format === "pdf") {
    for (const [i2, shard] of index.shards.entries())
      toc.push({
        id: shard.id,
        title: "第 " + (i2 + 1) + " 页",
        target: { v: 1, source: shard.start }
      });
  }
  return { toc, tocSource: "fallback" };
}
function tocLookup(items, index) {
  const compare2 = sourceOrder(index);
  const flat = orderedToc(items, compare2);
  return (location) => {
    let lo = 0, hi = flat.length;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      if (compare2(flat[mid].target.source, location.source) <= 0) lo = mid + 1;
      else hi = mid;
    }
    return flat[lo - 1]?.id;
  };
}
async function waitForIndex(indexed, signal) {
  if (!signal) return indexed;
  check(signal);
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(new EbookError("aborted", "操作已取消"));
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    await Promise.race([indexed, cancelled]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
function createReader(options) {
  const { client, open } = session(options, true);
  const life = new AbortController(), signal = life.signal;
  const states = events(), relocations = events(), selections = events(), edges2 = events(), notes = events(), links = events(), taps = events(), images = events();
  const translations = new Translations();
  let indexed;
  let settings = options.settings ?? {}, annotations = options.annotations ?? [], custom = options.customToc;
  let state = {
    status: "loading",
    indexStatus: "pending",
    toc: custom ?? [],
    tocSource: custom ? "custom" : "fallback"
  };
  let location, book, view;
  let activeItem = () => void 0;
  const margin = options.renderPageMargin ? options.container.ownerDocument.createElement("div") : void 0;
  let closing;
  function update(patch) {
    if (signal.aborted) return;
    state = { ...state, ...patch };
    states.emit(state);
  }
  function relocate(raw) {
    if (signal.aborted || !view || !book) return;
    const page = raw.pagination;
    location = {
      locator: raw.locator,
      reason: raw.reason,
      scroll: raw.scroll,
      currentTocId: activeItem(raw.locator),
      page: page === "pending" || page === "failed" ? {
        status: page === "failed" || state.indexStatus === "failed" ? "failed" : "calculating",
        current: raw.measuredPage
      } : {
        status: "ready",
        current: page?.current ?? view.pageNumber(raw.locator),
        total: page?.total ?? book.index.shards.length
      }
    };
    if (margin) {
      margin.hidden = !!raw.scroll;
      if (!margin.hidden) options.renderPageMargin(margin, location);
    }
    if (raw.reason === "navigation") view.clearSelection();
    relocations.emit(location);
  }
  function refreshToc() {
    if (!book || signal.aborted) return;
    const next = custom ? { toc: custom, tocSource: "custom" } : defaultToc(book);
    activeItem = tocLookup(next.toc, book.index);
    update(next);
    if (view?.location) relocate({ ...view.location, reason: "layout" });
  }
  async function start() {
    const b = await open(signal, options.position, false);
    check(signal);
    book = b;
    update({
      info: infoOf(b.index.metadata, b.format, b.index.rendition.layout)
    });
    refreshToc();
    check(signal);
    const v = client.createView({
      book: b,
      container: options.container,
      pageTurnArea: options.pageTurnArea,
      pageMargin: margin && {
        element: margin,
        preview(layer, locator2, measuredPage) {
          if (!location) return;
          options.renderPageMargin(layer, {
            locator: locator2,
            currentTocId: activeItem(locator2),
            page: {
              ...location.page,
              current: view?.pageNumber(locator2) ?? measuredPage
            }
          });
        }
      },
      onReadingGesture: options.onReadingGesture,
      initialLocator: options.position,
      translations,
      onTurnError: options.pageTurnButtons?.onError,
      annotations,
      ...layout(settings, b),
      paginateBook: true,
      selectionEdgeDelayMs: 3e3
    });
    view = v;
    v.onDidRelocate(relocate);
    v.onDidTap(taps.emit);
    v.onDidChangeSelection(selections.emit);
    v.onDidChangeSelectionEdge(edges2.emit);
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
    const complete = b.format === "pdf" || b.index.completeness === "complete";
    update({
      status: "ready",
      indexStatus: complete ? "complete" : "building"
    });
    refreshToc();
    if (!complete && !signal.aborted) {
      indexed = b.buildIndex(signal).then(
        () => {
          update({ indexStatus: "complete" });
          refreshToc();
        },
        () => {
          update({ indexStatus: "failed" });
          refreshToc();
        }
      );
    }
  }
  const ready = Promise.resolve().then(start);
  void ready.catch((error) => {
    if (signal.aborted) return;
    update({
      status: "error",
      error: error instanceof EbookError ? error : new EbookError("corrupted", String(error), error)
    });
    void client.dispose().catch(() => {
    });
  });
  async function current() {
    check(signal);
    await ready;
    check(signal);
    return view;
  }
  async function turn(direction) {
    check(signal);
    const v = state.status === "ready" && view ? view : await current();
    v.clearSelection();
    return direction < 0 ? v.prevPage() : v.nextPage();
  }
  function waitForPages() {
    if (location?.page.status !== "calculating") return;
    return new Promise((resolve, reject) => {
      const abort = () => {
        sub.dispose();
        reject(new EbookError("aborted", "阅读器已关闭"));
      };
      const sub = relocations.on((l) => {
        if (l.page.status === "calculating") return;
        sub.dispose();
        signal.removeEventListener("abort", abort);
        resolve();
      });
      signal.addEventListener("abort", abort, { once: true });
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
    onDidChangeSelectionEdge: edges2.on,
    onDidSelectAnnotation: notes.on,
    onDidSelectExternalLink: links.on,
    onDidSelectImage: images.on,
    nextPage: () => turn(1),
    prevPage: () => turn(-1),
    async goTo(target) {
      const v = await current();
      if (typeof target !== "number") return v.goTo(target);
      requireData(Number.isSafeInteger(target) && target >= 1, "页码无效");
      await v.whenReady();
      check(signal);
      await waitForPages();
      check(signal);
      const at = v.pageStart(target);
      requireData(at, "页码超出范围或分页不可用");
      return v.goTo(at);
    },
    async getTranslationContent(options2) {
      const s = options2.signal;
      check(s);
      const v = await current();
      check(s);
      const at = location.locator;
      if (options2.scope === "visible") {
        const range = v.visibleRange();
        if (!range) return { blocks: [] };
        return translationContent(
          book,
          state.toc,
          at,
          { scope: "range", range },
          s
        );
      }
      if (options2.scope !== "page" && indexed && book?.format !== "pdf") {
        await waitForIndex(indexed, s);
        check(signal);
        requireData(state.indexStatus === "complete", "书籍索引不可用");
      }
      return translationContent(book, state.toc, at, options2, s);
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
      if (translations.mode !== "original")
        view?.refreshTranslations(book?.format !== "pdf");
    },
    updateTranslations(items) {
      if (signal.aborted || !items.length) return;
      const geometry2 = translations.update(items);
      if (translations.mode !== "original")
        view?.refreshTranslations(
          geometry2 && book?.format !== "pdf",
          items.map((item) => item.id)
        );
    },
    clearTranslations(ids) {
      if (signal.aborted || !translations.states.size) return;
      let geometry2 = !ids;
      if (ids) {
        for (const id of ids) {
          geometry2 ||= translations.states.get(id)?.status === "translated";
          translations.states.delete(id);
        }
      } else translations.states.clear();
      if (translations.mode !== "original")
        view?.refreshTranslations(geometry2 && book?.format !== "pdf", ids);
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
        update({ toc: value ?? [], tocSource: value ? "custom" : "fallback" });
    },
    getPageNumber(at) {
      return view?.pageNumber(at);
    },
    async getPagePreview(page, { maxWidth = 600, maxHeight = 800, signal: s } = {}) {
      check(s);
      await current();
      check(s);
      const b = book;
      requireData(
        b.format === "pdf" && Number.isSafeInteger(page) && page >= 1 && page <= b.index.shards.length,
        "无效的 PDF 页码"
      );
      const { shardId, content } = await b.readShardAt(
        { v: 1, source: { kind: "page", page } },
        s
      );
      requireData(content.kind === "fixed-page", "页面没有预览");
      return b.renderPageBlob(
        shardId,
        {
          scale: Math.min(maxWidth / content.width, maxHeight / content.height)
        },
        s
      );
    },
    dispose() {
      if (closing) return closing;
      life.abort();
      translations.retry.clear();
      translations.states.clear();
      state = { ...state, status: "disposed" };
      for (const event of [
        states,
        relocations,
        taps,
        selections,
        edges2,
        notes,
        links,
        images
      ])
        event.clear();
      view = void 0;
      book = void 0;
      closing = client.dispose();
      return closing;
    }
  };
}

// src/session.ts
function readingRatio({ locator: locator2, page }, double) {
  if (page.status !== "ready" || !page.current || !page.total) return locator2.progression;
  const last = double ? page.current + page.current % 2 : page.current;
  return last >= page.total ? 1 : (page.current - 1) / (page.total - 1);
}
function openEbookReader(options) {
  const reader = createReader(options);
  const life = new AbortController();
  const progress = events();
  const selected = events();
  let double = options.settings?.mode === "double";
  let waitingForPages = false;
  let restores = 0;
  let annotations = options.annotations ?? [];
  let hit;
  let hitId = "search-hit";
  reader.onDidRelocate((location) => {
    const moved = location.reason === "user" || location.reason === "navigation" && !restores;
    const shouldSave = moved || waitingForPages && location.page.status === "ready";
    if (shouldSave) waitingForPages = location.page.status === "calculating";
    progress.emit({ location, ratio: readingRatio(location, double), moved, shouldSave });
  });
  reader.onDidSelectAnnotation((id) => {
    if (!hit || id !== hitId) selected.emit(id);
  });
  reader.onDidChangeSelection((selection) => {
    if (selection && hit) {
      hit = void 0;
      paint();
    }
  });
  function paint() {
    if (!hit) return reader.setAnnotations(annotations);
    hitId = "search-hit";
    const ids = new Set(annotations.map((item) => item.id));
    while (ids.has(hitId)) hitId += "-";
    reader.setAnnotations([searchMark(hit, hitId), ...annotations]);
  }
  function compareLocations(a, b) {
    if (sameSpace(a.source, b.source)) {
      return offsetOf(a.source) - offsetOf(b.source) || (a.source.char ?? 0) - (b.source.char ?? 0);
    }
    if (a.progression !== void 0 && b.progression !== void 0 && a.progression !== b.progression)
      return a.progression - b.progression;
    const pa = reader.getPageNumber(a);
    const pb = reader.getPageNumber(b);
    if (pa !== void 0 && pb !== void 0 && pa !== pb) return pa - pb;
  }
  function chapterOf(at, items = reader.state.toc) {
    for (let i2 = items.length - 1; i2 >= 0; i2--) {
      const item = items[i2];
      const child = item.children && chapterOf(at, item.children);
      if (child) return child;
      const order = compareLocations(item.target, at);
      if (order !== void 0 && order <= 0) return item;
    }
  }
  function documentOf() {
    if (!life.signal.aborted)
      return options.container.querySelector("iframe")?.contentDocument ?? void 0;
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
      if (here.scroll && at.source.kind !== "page")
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
      double = settings.mode === "double";
      try {
        reader.setSettings(settings);
      } catch (error) {
        double = previous;
        throw error;
      }
    },
    setAnnotations(value) {
      annotations = value;
      paint();
    },
    async *search(query, searchOptions = {}) {
      if (!query.trim() || life.signal.aborted || searchOptions.signal?.aborted) return;
      const task = new AbortController();
      const abort = () => task.abort();
      life.signal.addEventListener("abort", abort);
      searchOptions.signal?.addEventListener("abort", abort);
      try {
        yield* searchBook(options, query, { ...searchOptions, signal: task.signal });
      } finally {
        life.signal.removeEventListener("abort", abort);
        searchOptions.signal?.removeEventListener("abort", abort);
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
      if (!doc || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      for (const mark of doc.querySelectorAll(
        "#overlay [data-annotation]"
      )) {
        if (mark.dataset.annotation === id)
          mark.animate(
            [{ outline: "2px solid currentColor" }, { outline: "2px solid transparent" }],
            { duration: 900, easing: "ease-out" }
          );
      }
    },
    dispose() {
      life.abort();
      progress.clear();
      selected.clear();
      return reader.dispose();
    }
  };
}
export {
  EbookError,
  createReader,
  createTranslationBatches2 as createTranslationBatches,
  getBookInfo,
  getPage,
  getPageCount,
  openEbookReader,
  readAround,
  searchBook
};
/*! Derived from OpenCC 1.4.1 (Apache-2.0), see LICENSE.opencc.
 * BMP character pairs only. Regenerate with scripts/chinese-data.mjs. */
