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
  if (signal == null ? void 0 : signal.aborted) throw new EbookError("aborted", "操作已取消");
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
var bytes = new TextEncoder();
var utf8 = new TextDecoder();
var dataView = (v) => new DataView(v.buffer, v.byteOffset, v.byteLength);
var offsetOf = (point) => point.kind === "page" ? point.page : point.offset;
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
  for (let i = 0; i < len; ) {
    const c = text.charCodeAt(i);
    if (isCjk(c)) {
      i++;
      tokens++;
    } else if (isWs(c)) {
      i++;
    } else {
      let cp = 0;
      while (i < len && cp < 32) {
        const ch = text.charCodeAt(i);
        if (isCjk(ch) || isWs(ch)) break;
        if (ch >= 55296 && ch <= 56319 && i + 1 < len) {
          const lo = text.charCodeAt(i + 1);
          if (lo >= 56320 && lo <= 57343) i += 2;
          else i += 1;
        } else i += 1;
        cp++;
      }
      tokens++;
    }
  }
  return tokens;
}
function concat(parts, length = parts.reduce((n, p) => n + p.length, 0)) {
  const out = new Uint8Array(length);
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}
function validRange(size, start, count) {
  requireData(
    Number.isSafeInteger(start) && Number.isSafeInteger(count) && start >= 0 && count >= 0 && start + count <= size,
    "读取范围超出文件边界"
  );
}
var blobs = /* @__PURE__ */ new WeakMap();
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
      for (let i = 0; i < count; i += cap)
        result.set(
          await this.read(start + i, Math.min(count - i, cap), signal),
          i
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
          if (group && group.jobs.every((j) => {
            var _a;
            return (_a = j.signal) == null ? void 0 : _a.aborted;
          }))
            group.controller.abort();
        }
      };
      signal == null ? void 0 : signal.addEventListener("abort", job.cancel, { once: true });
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
    this.queue = this.queue.filter((j) => {
      var _a;
      return !((_a = j.signal) == null ? void 0 : _a.aborted);
    }).sort((a, b) => a.start - b.start);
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
    var _a, _b;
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
        if (!((_a = j.signal) == null ? void 0 : _a.aborted))
          j.resolve(data.subarray(j.start - start, j.end - start));
    } catch (e) {
      const error = e instanceof EbookError ? e : new EbookError("source-failed", String(e), e);
      for (const j of jobs) j.reject(error);
    } finally {
      for (const j of jobs) (_b = j.signal) == null ? void 0 : _b.removeEventListener("abort", j.cancel);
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
function fnv32(data, start = 0, end = data.length) {
  let n = 2166136261;
  for (let i = start; i < end; i++) n = Math.imul(n ^ data[i], 16777619);
  return n >>> 0;
}
function fnv32Bound(keyBytes, domain, data, start = 0, end = data.length) {
  let n = 2166136261;
  n = Math.imul(n ^ domain & 255, 16777619);
  n = Math.imul(n ^ domain >>> 8 & 255, 16777619);
  n = Math.imul(n ^ domain >>> 16 & 255, 16777619);
  n = Math.imul(n ^ domain >>> 24 & 255, 16777619);
  for (let i = 0; i < keyBytes.length; i++)
    n = Math.imul(n ^ keyBytes[i], 16777619);
  n = Math.imul(n ^ 255, 16777619);
  for (let i = start; i < end; i++) n = Math.imul(n ^ data[i], 16777619);
  return n >>> 0;
}
function mix32Bound(keyBytes, domain, data, start = 0, end = data.length) {
  let n = (2216829733 ^ Math.imul(domain | 0, 2654435761)) >>> 0;
  for (let i = 0; i < keyBytes.length; i++) {
    n = Math.imul(n ^ keyBytes[i], 2246822519);
    n ^= n >>> 15;
  }
  n = Math.imul(n ^ 255, 2246822519);
  n ^= n >>> 15;
  for (let i = start; i < end; i++) {
    n = Math.imul(n ^ data[i], 2246822519);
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
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 55296 && c <= 56319) {
      if (i + 1 >= s.length || s.charCodeAt(i + 1) < 56320 || s.charCodeAt(i + 1) > 57343)
        return true;
      i++;
    } else if (c >= 56320 && c <= 57343) return true;
  }
  return false;
}
function encodeShardText(keyBytes, value) {
  const blocks = value.blocks;
  const count = blocks.length;
  let joined = "";
  for (let i = 0; i < count; i++) {
    const b = blocks[i];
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
  for (let i = 0; i < count; i++) {
    const b = blocks[i];
    const tok = existingCounts && existingCounts.length === count ? existingCounts[i] : countTokens(b.text);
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
  const blocks = new Array(count);
  const tokens = new Uint32Array(count);
  let p = 16, pos = 0;
  for (let i = 0; i < count; i++) {
    const offset = dv.getUint32(p, true);
    const heading = dv.getUint16(p + 4, true);
    const len = dv.getUint32(p + 6, true);
    tokens[i] = dv.getUint32(p + 10, true);
    p += 14;
    if (pos + len > joined.length) return;
    blocks[i] = heading ? { offset, text: joined.slice(pos, pos + len), headingLevel: heading } : { offset, text: joined.slice(pos, pos + len) };
    pos += len;
  }
  if (pos !== joined.length) return;
  const result = { blocks };
  shardTokenCounts.set(result, tokens);
  return result;
}
function makeIndexedChunks(key, keyBytes, data) {
  const chunks = [];
  const entries = [];
  for (let i = 0, idx = 0; i < data.length; i += CHUNK_SIZE, idx++) {
    const part = data.slice(i, i + CHUNK_SIZE);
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
    t == null ? void 0 : t.encoding,
    t == null ? void 0 : t.chapterPatterns,
    t == null ? void 0 : t.volumePatterns,
    t == null ? void 0 : t.unwrapHardLines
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
    let slice = [];
    let sliceBytes = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const len = e.value.byteLength;
      if (slice.length && sliceBytes + len > MAX_BATCH_BYTES) {
        await this.store.setMany(slice);
        slice = [];
        sliceBytes = 0;
      }
      slice.push(e);
      sliceBytes += len;
    }
    if (slice.length) await this.store.setMany(slice);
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
        const meta = JSON.parse(utf8.decode(raw.subarray(16, 16 + metaLen)));
        const binary = 16 + metaLen < raw.length ? raw.subarray(16 + metaLen) : void 0;
        return { meta, binary };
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
  async setRaw(name, meta, binary) {
    await this.flush();
    if (!this.enabled) return;
    try {
      const key = this.prefix + name;
      const keyBytes = bytes.encode(key);
      const metaBytes = bytes.encode(JSON.stringify(meta));
      const binLen = (binary == null ? void 0 : binary.length) ?? 0;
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
        bytes.encode(JSON.stringify({ meta, length: binLen, chunks }))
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
    this.queuedBytes += size - ((old == null ? void 0 : old.bytes) || 0);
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
  let pages;
  let texts;
  let entries;
  for (let i = 0; i < shards.length; i++) {
    const sh = shards[i];
    if (!byId.has(sh.id)) byId.set(sh.id, i);
    const s = sh.start;
    if (s.kind === "page") {
      if (s.page !== i + 1) allPageLinear = false;
      if (!pages) pages = { indices: [], offsets: [], monotonic: true };
      pushBucket(pages, i, s.page);
    } else if (s.kind === "text") {
      allPageLinear = false;
      if (!texts) texts = { indices: [], offsets: [], monotonic: true };
      pushBucket(texts, i, s.offset);
    } else {
      allPageLinear = false;
      if (!entries) entries = /* @__PURE__ */ new Map();
      let b = entries.get(s.href);
      if (!b) {
        b = { indices: [], offsets: [], monotonic: true };
        entries.set(s.href, b);
      }
      pushBucket(b, i, s.offset);
    }
  }
  const table = {
    length: shards.length,
    byId,
    allPageLinear,
    pages,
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
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i].start;
    if (sameSpace(s, p) && offsetOf(s) <= off) found = i;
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
    for (let i = 0; i < len; i++) {
      if (offsets[i] <= off) found = indices[i];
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
  for (let i = 0; i < shards.length; i++) if (shards[i].id === id) return i;
  return -1;
}
function shardIndex(shards, p) {
  var _a;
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
  return searchBucket((_a = table.entries) == null ? void 0 : _a.get(p.href), p.offset);
}
function pageOf(index, l) {
  const src = l.source;
  if (src.kind === "page")
    return Math.min(index.pages.total, Math.max(1, src.page));
  const i = Math.max(0, shardIndex(index.shards, src)), shard = index.shards[i];
  if (!shard) return 1;
  const first = index.pages.shardStarts[i], next = index.pages.shardStarts[i + 1] ?? index.pages.total + 1;
  const startOff = shard.start.kind === "page" ? shard.start.page : shard.start.offset;
  const endOff = shard.end ? shard.end.kind === "page" ? shard.end.page : shard.end.offset : 0;
  const length = Math.max(1, shard.end ? endOff - startOff : shard.chars.value);
  const rawFrac = (src.offset - startOff + (src.char || 0)) / length;
  const frac = rawFrac <= 0 ? 0 : rawFrac >= 0.999999 ? 0.999999 : rawFrac;
  const p = first + Math.floor(frac * (next - first));
  return p < 1 ? 1 : p > index.pages.total ? index.pages.total : p;
}
function atPage(index, page) {
  var _a;
  if (!Number.isInteger(page) || page < 1 || page > index.pages.total) return;
  if (((_a = index.shards[0]) == null ? void 0 : _a.start.kind) === "page")
    return { v: 1, source: { kind: "page", page } };
  const starts = index.pages.shardStarts;
  let lo = 0, hi = starts.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    if (starts[mid] < page) lo = mid + 1;
    else hi = mid;
  }
  let i = lo < starts.length ? lo : index.shards.length - 1;
  if (i < starts.length && starts[i] > page) i = Math.max(0, i - 1);
  const s = index.shards[i], start = s.start;
  if (start.kind === "page") return locator(start);
  const pages = (starts[i + 1] || index.pages.total + 1) - starts[i];
  const length = s.end ? offsetOf(s.end) - start.offset : s.chars.value;
  const offset = start.offset + Math.ceil((page - starts[i]) / Math.max(pages, 1) * length);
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
      var _a, _b;
      const { type, id, name, args, result, error } = event.data;
      if (type === "event") {
        (_a = this.event) == null ? void 0 : _a.call(this, name, args);
        return;
      }
      if (type === "cancel") {
        (_b = this.controllers.get(id)) == null ? void 0 : _b.abort();
        return;
      }
      if (type === "reply") {
        const task = this.pending.get(id);
        this.pending.delete(id);
        if (error) task == null ? void 0 : task.reject(new EbookError(error.code, error.message));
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
    if (s == null ? void 0 : s.aborted)
      return Promise.reject(new EbookError("aborted", "请求已取消"));
    if (this.ended)
      return Promise.reject(
        this.closeError ?? new EbookError("aborted", "请求已取消")
      );
    const id = ++this.seq;
    const abort = () => {
      var _a;
      this.port.postMessage({ type: "cancel", id });
      (_a = this.pending.get(id)) == null ? void 0 : _a.reject(new EbookError("aborted", "请求已取消"));
      this.pending.delete(id);
    };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      s == null ? void 0 : s.addEventListener("abort", abort, { once: true });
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
    }).finally(() => s == null ? void 0 : s.removeEventListener("abort", abort));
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
  var _a;
  const lang = ((_a = p.closest("[lang]")) == null ? void 0 : _a.getAttribute("lang")) || "";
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
  var _a;
  const markers = chapterMarkers(article, info, chapters);
  let opening = info.breakBefore && (info.start.kind === "entry" || info.unit === 0);
  const blocks = article.querySelectorAll(
    "p,h1,h2,h3,h4,h5,h6,[data-hb-id]"
  );
  for (const p of blocks) {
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
    const prefix = ((_a = /^[\s\u00a0\u3000]+/.exec(text)) == null ? void 0 : _a[0]) || "";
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
      const nodes = [];
      while (remaining > 0) {
        const node = walker.nextNode();
        if (!node) break;
        nodes.push(node);
        remaining -= node.length;
      }
      remaining = prefix.length;
      for (const node of nodes) {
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
  var _a;
  for (const tail of Array.from(parent.childNodes)) {
    const head = tail.previousSibling;
    if (!fragments.has(tail) || (head == null ? void 0 : head.nodeType) !== 3) continue;
    if (originals.has(head) || originals.has(tail))
      originals.set(head, sourceText(head) + sourceText(tail));
    const edge = edges.get(head);
    if (edge) edge.after = ((_a = edges.get(tail)) == null ? void 0 : _a.after) ?? "";
    head.appendData(tail.data);
    tail.remove();
  }
}
var generated = "[data-translation],[data-pdf-translation]";
function sourceText(root, range, display = false) {
  var _a;
  const filter = root.nodeType === 1 && !!root.querySelector(generated);
  if (!filter && (display || !converted.has(root.ownerDocument)))
    return range ? range.toString() : root.textContent || "";
  function read3(node) {
    const value = (!display ? originals.get(node) : void 0) ?? node.textContent ?? "";
    return range ? value.slice(
      node === range.startContainer ? range.startOffset : 0,
      node === range.endContainer ? range.endOffset : void 0
    ) : value;
  }
  if (root.nodeType === 3) return read3(root);
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    if ((!range || range.intersectsNode(node)) && (!filter || !((_a = node.parentElement) == null ? void 0 : _a.closest(generated))))
      text += read3(node);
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
  var _a;
  if (!/[\u3400-\u9fff]/.test(text) || el.closest("pre,code,svg,math,rt,rp," + generated))
    return false;
  const lang = ((_a = el.closest("[lang]")) == null ? void 0 : _a.getAttribute("lang")) || language;
  if (lang && !/^und$/i.test(lang))
    return /^(zh|cmn|yue)(?:$|[-_])/i.test(lang);
  return !/[\u3040-\u30ff\uac00-\ud7af]/.test(text);
}
async function prepareChinese(articles, book, script, signal) {
  const nodes = [];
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
      if (!restore && !((edge == null ? void 0 : edge.eligible) ?? eligible(el, text, language))) {
        previous = void 0;
        continue;
      }
      const block = el.closest("[data-hb-o]") || article;
      if (previous !== block) texts.push("");
      previous = block;
      const run = texts.length - 1;
      if (edge) texts[run] += edge.before;
      nodes.push({ node, text, run, start: texts[run].length });
      texts[run] += text;
      if (edge) texts[run] += edge.after;
    }
  }
  const display = restore || !texts.length ? texts : await book.convertChinese(texts, script, signal);
  return () => {
    var _a;
    const sel = (_a = articles[0]) == null ? void 0 : _a.ownerDocument.getSelection();
    const anchor = sel == null ? void 0 : sel.anchorNode, focus = sel == null ? void 0 : sel.focusNode;
    const anchorOffset = sel == null ? void 0 : sel.anchorOffset, focusOffset = sel == null ? void 0 : sel.focusOffset;
    let moved = false;
    for (const { node, text, run, start } of nodes) {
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
  return (node == null ? void 0 : node.nodeType) === 1 ? node : (node == null ? void 0 : node.parentElement) || null;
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
  var _a, _b, _c, _d;
  const el = elementOf(node);
  const host = (_a = el == null ? void 0 : el.getRootNode()) == null ? void 0 : _a.host;
  const section = (_b = host ?? el) == null ? void 0 : _b.closest("[data-shard]");
  const shardId = section == null ? void 0 : section.dataset.shard;
  const idx = shardId ? shardIndexById(shards, shardId) : -1;
  const info = idx >= 0 ? shards[idx] : void 0;
  if (!info || !section || !el) return;
  const block = el.closest("[data-hb-o],[data-hb-char]") || ((_c = host == null ? void 0 : host.shadowRoot) == null ? void 0 : _c.lastElementChild) || section;
  const translation = el.closest("[data-translation=translated]");
  if (translation && info.start.kind !== "page") {
    const char2 = boundaryText(node, offset, translation);
    const length = sourceText(block).length;
    const source2 = {
      ...info.start,
      offset: Number(block.dataset.hbO ?? offsetOf(info.start)),
      char: Number(block.dataset.hbBase || 0) + (translation.dataset.mode === "translated" ? Math.floor(
        length * char2 / Math.max(1, ((_d = translation.textContent) == null ? void 0 : _d.length) || 0)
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
  var _a, _b;
  if (((_a = elementOf(range.startContainer)) == null ? void 0 : _a.closest(generated)) || ((_b = elementOf(range.endContainer)) == null ? void 0 : _b.closest(generated)))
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
function watchSelection(frame, nativeEvents, read3, emit, touch) {
  const doc = frame.contentDocument;
  const win = frame.ownerDocument.defaultView;
  let pending = 0;
  let previous;
  function current() {
    const custom = touch == null ? void 0 : touch();
    if (custom) return custom;
    const selection = read3();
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
  for (let i = 0; i < list.length; i++) {
    const node = list[i];
    const n = Number(node.getAttribute(attr));
    if (Number.isNaN(n) || n < prev) monotonic = false;
    prev = n;
    offsets[i] = n;
    elements[i] = node;
  }
  const entry = { attr, version, offsets, elements, monotonic };
  offsetIndexCache.set(section, entry);
  return entry;
}
function domPoint(section, loc) {
  var _a, _b;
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
      for (let i = 0; i < offsets.length; i++) {
        const n2 = offsets[i];
        if (n2 > offset) continue;
        if (el === section || n2 >= best) {
          el = elements[i];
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
  if ((translation == null ? void 0 : translation.firstChild) && (translation.dataset.mode === "translated" || translatedOffset !== void 0)) {
    const length = ((_a = translation.textContent) == null ? void 0 : _a.length) || 0;
    const index = translatedOffset === void 0 ? Math.floor(length * n / Math.max(1, sourceText(el).length)) : translatedOffset - Number(translation.dataset.base || 0);
    return {
      node: translation.firstChild,
      index: Math.max(0, Math.min(index, length))
    };
  }
  const quote = loc.text;
  if (quote == null ? void 0 : quote.text) {
    const text = sourceText(el);
    if (text.slice(n, n + quote.text.length) !== quote.text) {
      const match = text.indexOf(quote.before + quote.text);
      if (match >= 0) n = match + quote.before.length;
      else {
        const i = text.indexOf(quote.text);
        if (i >= 0) n = i;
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
    if ((_b = node.parentElement) == null ? void 0 : _b.closest(generated)) continue;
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
  var _a;
  const doc = article.ownerDocument, walker = doc.createTreeWalker(article, 4);
  const long = [];
  let node;
  while (node = walker.nextNode())
    if (node.length > 4096 && !((_a = node.parentElement) == null ? void 0 : _a.closest("svg,pre,code")))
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
  var _a;
  let el = (_a = elementOf(edge)) == null ? void 0 : _a.closest(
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
  constructor(pages) {
    this.pages = pages;
    this.hidden = /* @__PURE__ */ new Set();
    this.capacity = 0;
  }
  get active() {
    return !!this.caret;
  }
  focus(section, at, width, height, style, scroll) {
    var _a, _b;
    const caret2 = this.at === at && this.caret && section.contains(this.caret) ? this.caret : (_a = domPoint(section, at)) == null ? void 0 : _a.node;
    if (!caret2) return;
    const font = ((_b = style.fontSize) == null ? void 0 : _b.endsWith("px")) ? parseFloat(style.fontSize) : 16;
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
    if ((selection == null ? void 0 : selection.rangeCount) && !selection.isCollapsed) {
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
      let i = 0;
      for (const el of this.hidden) {
        const h = heights[i++];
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
    var _a;
    const pending = Array.from(this.hidden).sort(
      (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1
    );
    this.capacity = 0;
    const sliceChars = 6e3;
    let chars = 0, started = performance.now();
    while (pending.length && !signal.aborted) {
      const el = pending.pop();
      const length = ((_a = el.textContent) == null ? void 0 : _a.length) || 0;
      if (length > sliceChars && el.childElementCount) {
        for (let i = el.children.length - 1; i >= 0; i--) {
          const child = el.children[i];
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
  const rect = ({ x, y, width, height }) => [x, y, width, height];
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
        for (let x = Math.floor(left * density / tileW); x < Math.ceil(right * density / tileW); x++) {
          const a = Math.max(x * tileW / pixels, -page.left / scale, 0);
          const b = Math.max(y * tileH / pixels, -page.top / scale, 0);
          const w = Math.min(
            (x + 1) * tileW / pixels,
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
function visibleRange(port, pages, shards) {
  var _a, _b, _c;
  const visible = visibleIn(port.getBoundingClientRect());
  const range = pages.ownerDocument.createRange();
  let first, last;
  for (const el of pages.querySelectorAll("article[data-shard]")) {
    if (!visible(sectionBounds(el))) continue;
    const source = (_a = shards.find((s) => s.id === el.dataset.shard)) == null ? void 0 : _a.start;
    if (!source) continue;
    if (source.kind === "page") {
      first ??= source;
      last = { ...source, char: Number.MAX_SAFE_INTEGER };
      continue;
    }
    const walker = pages.ownerDocument.createTreeWalker(el, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!((_b = node.textContent) == null ? void 0 : _b.trim())) continue;
      range.selectNodeContents(node);
      if (!Array.from(range.getClientRects()).some(visible)) continue;
      const block = (_c = node.parentElement) == null ? void 0 : _c.closest("[data-hb-o]");
      const point = {
        ...source,
        offset: Number((block == null ? void 0 : block.dataset.hbO) ?? source.offset)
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
var aobject = (value, label2) => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError((label2 === "object" ? "" : `"${label2}" `) + "expected object, got type=" + typeof value);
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
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function rotr(word, shift) {
  return word << 32 - shift | word >>> shift;
}
var hasHexBuiltin = /* @__PURE__ */ (() => (
  // @ts-ignore
  typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
))();
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
function bytesToHex(bytes2) {
  abytes(bytes2);
  if (hasHexBuiltin)
    return bytes2.toHex();
  let hex = "";
  for (let i = 0; i < bytes2.length; i++) {
    hex += hexes[bytes2[i]];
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
    for (let i = 0; i < outLen; i++)
      oview.setUint32(4 * i, state[i], isLE);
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
    for (let i = 0; i < 16; i++, offset += 4)
      SHA256_W[i] = view.getUint32(offset, false);
    for (let i = 16; i < 64; i++) {
      const W15 = SHA256_W[i - 15];
      const W2 = SHA256_W[i - 2];
      const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
      const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
      SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
    }
    let { A, B, C, D, E, F, G, H } = this;
    for (let i = 0; i < 64; i++) {
      const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
      const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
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
function createTranslationBatches(blocks, { maxCharacters = 4e3, maxBlocks = 30 } = {}) {
  if (![maxCharacters, maxBlocks].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new RangeError("翻译批次大小无效");
  const batches = [];
  let batch = [], size = 0;
  for (const { id, text } of blocks) {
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
  var _a;
  const flat = orderedToc(toc, compare2);
  const item = id !== void 0 ? flat.find((t) => t.id === id) : flat.filter((t) => compare2(t.target.source, at.source) <= 0).pop();
  requireData(id === void 0 || item, "章节不存在");
  const start = (item == null ? void 0 : item.target.source) ?? index.shards[0].start;
  const end = (_a = flat.find((t) => compare2(t.target.source, start) > 0)) == null ? void 0 : _a.target.source;
  return { start, end, title: item == null ? void 0 : item.title };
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
  const blocks = [];
  const first = shardIndex(index.shards, start);
  requireData(first >= 0, "未找到翻译起点");
  for (let i = first; i < index.shards.length && remaining > 0; i++) {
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
    const shard = index.shards[i], source = shard.start;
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
      blocks.push({ ...row, hash: bytesToHex(sha256(bytes.encode(row.text))) });
  }
  check(signal);
  const current = blocks.find(
    (b) => compare2(b.range.end.source, at.source) > 0
  );
  return {
    title,
    blocks,
    currentBlockId: current == null ? void 0 : current.id,
    range: blocks.length ? {
      start: blocks[0].range.start,
      end: blocks[blocks.length - 1].range.end
    } : void 0
  };
}
function createTranslationBatches2(blocks, options) {
  try {
    return createTranslationBatches(blocks, options);
  } catch (error) {
    if (error instanceof RangeError)
      throw new EbookError("corrupted", error.message);
    throw error;
  }
}

// src/view/translations.ts
function translationAreas(port) {
  const blocks = port.querySelectorAll("[data-translating]");
  if (!blocks.length) return [];
  const viewport = port.getBoundingClientRect();
  const visible = visibleIn(viewport);
  const areas = [];
  for (const block of blocks) {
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
    areas.forEach((rect, i) => {
      const el = layers[i] ?? doc.createElement("div");
      if (!layers[i]) {
        el.className = "translation-progress";
        el.setAttribute("role", "status");
        el.setAttribute("aria-label", "正在翻译");
        el.append(doc.createElement("span"));
        doc.body.append(el);
      }
      placeLayer(el, rect);
    });
    for (let i = areas.length; i < layers.length; i++) layers[i].remove();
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
    var _a;
    let geometry2 = false;
    for (const { id, state } of items) {
      geometry2 ||= state.status === "translated" || ((_a = this.states.get(id)) == null ? void 0 : _a.status) === "translated";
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
  if ((state == null ? void 0 : state.status) === "translated") {
    const value = rendered.get(block);
    if ((value == null ? void 0 : value.mode) === mode && value.text === state.text) return;
  } else if (existing && existing.dataset.translation === (state == null ? void 0 : state.status) && existing.dataset.mode === mode)
    return;
  rendered.delete(block);
  existing == null ? void 0 : existing.remove();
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
    const blocks = Array.from(el.querySelectorAll("[data-hb-o]"));
    for (const block of blocks.reverse()) {
      const id = translationId({
        ...source,
        offset: Number(block.dataset.hbO)
      });
      if (seen.has(id)) continue;
      seen.add(id);
      const state = active ? data.states.get(id) : void 0;
      block.toggleAttribute(
        "data-translating",
        (state == null ? void 0 : state.status) === "translating"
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
    var _a;
    if (data.mode === "original" || data.mode === "translated" && !(layer == null ? void 0 : layer.runs.length)) {
      panel == null ? void 0 : panel.remove();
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
      translating ||= (state == null ? void 0 : state.status) === "translating";
      const translated = (state == null ? void 0 : state.status) === "translated";
      const value = translated ? state.text : text;
      if (((_a = block.firstChild) == null ? void 0 : _a.textContent) !== value || translated && block.childElementCount) {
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
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = start; i < end; i++) {
    const b = boxes[i];
    x = Math.min(x, b.x);
    y = Math.min(y, b.y);
    right = Math.max(right, b.x + b.width);
    bottom = Math.max(bottom, b.y + b.height);
  }
  return { x, y, width: right - x, height: bottom - y };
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
    let i = 0;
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
    if ((boxes == null ? void 0 : boxes.length) === run.text.length) {
      let start = 0;
      for (const glyph of run.text) {
        const next = i + glyph.length;
        const b = boxes[i], ahead = boxes[next];
        if (!ahead || /\s/.test(glyph) || next - start >= 16 || Math.abs(b.y - ahead.y) > Math.max(b.height, ahead.height) || Math.abs(b.x + b.width - ahead.x) > Math.max(0.01, 3 * b.width)) {
          spanAt(run.text.slice(start, next), cover(boxes, start, next));
          start = next;
        }
        i = next;
      }
    } else spanAt(run.text, run);
    frag.append(row);
    char += run.text.length + 1;
  }
  el.append(frag);
}

// src/view/section.ts
function releaseSection(s) {
  var _a;
  (_a = s.tiles) == null ? void 0 : _a.dispose();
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
  var _a;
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
          section.translationIds = translate == null ? void 0 : translate();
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
        const replace = (v) => v.replace(
          /hb-res:\/\/([^")]+)/g,
          (_, id) => {
            var _a2;
            return ((_a2 = section.resources.get(decodeURIComponent(id))) == null ? void 0 : _a2.url) || "";
          }
        );
        const shadow = body.attachShadow({ mode: "open", clonable: true }), inner = doc.createElement("div");
        while (body.firstChild) inner.append(body.firstChild);
        for (const n of inner.querySelectorAll("[style]"))
          n.style.cssText = replace(n.style.cssText);
        const sheet = doc.createElement("style");
        sheet.textContent = replace(content.css) + "\n:host-context([data-touch-selection]) *{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}";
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
        var _a2, _b, _c, _d;
        const paired = isPdf && ((_a2 = options.translations) == null ? void 0 : _a2.mode) === "bilingual";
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
        (_b = section.tiles) == null ? void 0 : _b.fit(geometry2);
        const panel = translate == null ? void 0 : translate();
        if (panel) applyReaderStyle(panel, layout2.style, book.index.rendition);
        if (section.pdfPage) {
          section.pdfPage.style.visibility = ((_c = options.translations) == null ? void 0 : _c.mode) === "translated" && ((_d = section.textLayer) == null ? void 0 : _d.runs.length) ? "hidden" : "";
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
    (_a = section.fit) == null ? void 0 : _a.call(section, options);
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
      for (const i of [last + distance, first - distance]) {
        const info = shards[i];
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
    var _a;
    clearTimeout(this.timer);
    (_a = this.controller) == null ? void 0 : _a.abort();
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
    var _a;
    for (const [id, info] of this.targets) {
      if (signal.aborted) return;
      const current = this.mounted.get(id) ?? this.cache.get(id);
      let section;
      try {
        section = current ?? await this.load(info, signal);
        if (signal.aborted) return;
        await ((_a = section.tiles) == null ? void 0 : _a.refresh(signal, "prepare"));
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
  const x = (u) => sign > 0 ? u : w - u;
  const px = (n) => Math.round(n * 100) / 100 + "px";
  const point = (u, v) => vertical ? px(v) + " " + px(x(u)) : px(x(u)) + " " + px(v);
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
    const origin = x(spread ? w : 0);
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
          x(origin - offset),
          slope * offset
        )
      },
      light: {
        transform: matrix(
          sign * width2 / w,
          0,
          sign * slope,
          1,
          x(top - width2 / 2),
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
    (_, i) => pose((1 - Math.cos(Math.PI * i / 16)) / 2)
  );
}

// src/view/page-turn.ts
function copyFlow(article, pages, offset) {
  const blocks = article.children;
  if (blocks.length < 24 || !pages.classList.contains("flow-pages"))
    return article.cloneNode(true);
  const vertical = pages.style.writingMode.startsWith("vertical");
  const reverse = pages.style.direction === "rtl";
  const view = pages.parentElement.getBoundingClientRect();
  let lo = 0, hi = blocks.length;
  while (lo < hi) {
    const mid = lo + hi >>> 1;
    const r = blocks[mid].getBoundingClientRect();
    const beyond = reverse ? (vertical ? r.bottom - view.top : r.right - view.left) + offset <= 0 : (vertical ? r.top - view.bottom : r.left - view.right) + offset >= 0;
    if (r.width && r.height && beyond) hi = mid;
    else lo = mid + 1;
  }
  if (lo === blocks.length) return article.cloneNode(true);
  const range = article.ownerDocument.createRange();
  range.selectNodeContents(article);
  range.setEndAfter(blocks[lo]);
  const copy = article.cloneNode(false);
  copy.appendChild(range.cloneContents());
  return copy;
}
function copyLeaf(pages, layer, target = 0, bounds) {
  var _a, _b;
  const doc = pages.ownerDocument;
  const port = pages.parentElement;
  const copy = port.cloneNode(false);
  const content = pages.cloneNode(false);
  const panels = /* @__PURE__ */ new Map();
  if (target !== "empty")
    for (const article of pages.children) {
      if (article.classList.contains("flow")) {
        content.appendChild(copyFlow(article, pages, target));
        continue;
      }
      const pdf = article.querySelector("[data-pdf-page]");
      const page = article.cloneNode(!pdf);
      if (!pdf && article.classList.contains("fixed")) {
        const source = (_a = article.querySelector("[data-fixed-html]")) == null ? void 0 : _a.shadowRoot;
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
  const root = pages.getRootNode();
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
  const margin = (_b = root.getElementById("page-margin")) == null ? void 0 : _b.cloneNode(!target);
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
function canSlideColumns(pages) {
  const port = pages.parentElement;
  if (!port.hasAttribute("data-turn-container")) return true;
  const viewport = pages.ownerDocument.documentElement;
  return pages.style.writingMode.startsWith("vertical") ? port.clientHeight === viewport.clientHeight : port.clientWidth === viewport.clientWidth;
}
function prepareSlide(pages, vertical, slide) {
  const doc = pages.ownerDocument;
  const port = pages.parentElement;
  const overlay = doc.getElementById("overlay");
  const shield = turnShield(doc);
  const margin = doc.getElementById("page-margin");
  const previous = margin == null ? void 0 : margin.cloneNode(true);
  if (previous) {
    previous.removeAttribute("id");
    shield.append(previous);
  }
  const from = pages.style.transform;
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
        motion = pages.animate(
          [{ transform: from }, { transform: pages.style.transform }],
          timing
        );
      }
      return motion.finished;
    },
    remove() {
      motion == null ? void 0 : motion.cancel();
      marginMotion == null ? void 0 : marginMotion.cancel();
      if (overlay.parentElement === port) {
        port.after(overlay);
        port.style.overflow = overflow;
      }
      shield.remove();
      if (overlay.style.overflow) slide.mark();
    }
  };
}
function fitTurnSheet(pages, shield, spread) {
  if (pages.parentElement.hasAttribute("data-turn-container"))
    return { bounds: void 0, spread };
  const clips = pages.querySelectorAll("[data-pdf-clip]");
  if (!clips.length) return { bounds: void 0, spread };
  const viewport = pages.parentElement.getBoundingClientRect();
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
function turnPaper(pages) {
  var _a;
  const port = pages.parentElement;
  return port.style.getPropertyValue("--hb-turn-paper") || ((_a = pages.querySelector("article")) == null ? void 0 : _a.style.backgroundColor) || port.style.backgroundColor || port.style.getPropertyValue("--hb-image-paper") || "Canvas";
}
function prepareTurn(pages, sign, vertical, spread, effect) {
  const doc = pages.ownerDocument;
  const paper = turnPaper(pages);
  const shield = turnShield(doc);
  const sheet = fitTurnSheet(pages, shield, spread);
  if (!sheet) {
    shield.remove();
    return;
  }
  spread = sheet.spread;
  const copy = (layer) => copyLeaf(pages, layer, 0, sheet.bounds);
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
    var _a;
    (_a = this.stop) == null ? void 0 : _a.call(this);
  }
  // A new touch can skip an animation, but must not uncover a pending update.
  interrupt() {
    if (this.playing) this.cancel();
  }
  async play(pages, sign, spread, update, slide) {
    const doc = pages.ownerDocument;
    const effect = this.effect;
    if (doc.hidden || !pages.animate || !doc.documentElement.clientWidth || !doc.documentElement.clientHeight || doc.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return update();
    const vertical = pages.style.writingMode.startsWith("vertical");
    let turn;
    try {
      turn = slide ? prepareSlide(pages, vertical, slide) : prepareTurn(pages, sign, vertical, spread, effect);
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
function dragPage(pages, o) {
  const doc = pages.ownerDocument, win = doc.defaultView.parent;
  const port = pages.parentElement, overlay = doc.getElementById("overlay");
  const margin = doc.getElementById("page-margin");
  const vertical = pages.style.writingMode.startsWith("vertical");
  const translate = (n, unit = "px") => (vertical ? "translateY(" : "translateX(") + n + unit + ")";
  const controller = new AbortController(), { signal } = controller;
  const effect = doc.hidden || win.matchMedia("(prefers-reduced-motion: reduce)").matches ? "none" : o.effect;
  const slideColumns = effect === "slide" && canSlideColumns(pages);
  const direct = o.offset !== void 0 && slideColumns;
  const original = pages.style.transform;
  let progress = 0, tilt = 0, raf = 0;
  let shield;
  let render;
  let complete;
  let phase = "dragging";
  function reset() {
    if (direct) pages.style.transform = original;
    port.style.transform = overlay.style.transform = "";
    if (margin) margin.style.transform = "";
  }
  function cancel() {
    if (signal.aborted) return;
    controller.abort();
    win.cancelAnimationFrame(raf);
    complete == null ? void 0 : complete();
    if (phase !== "settled") reset();
    shield == null ? void 0 : shield.remove();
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
      const next = margin == null ? void 0 : margin.cloneNode(false);
      if (next) {
        next.removeAttribute("id");
        next.style.transform = translate(-o.offset);
        shield.append(next);
        o.previewMargin(next);
      }
      render = (p) => {
        const shift = translate(o.offset * p);
        pages.style.transform = original + " " + shift;
        overlay.style.transform = shift;
        if (margin && next) {
          margin.style.transform = shift;
          next.style.transform = translate(o.offset * (p - 1));
        }
      };
      return;
    }
    const sheet = fitTurnSheet(pages, shield, o.spread);
    if (!sheet) {
      shield.remove();
      return;
    }
    const { bounds, spread } = sheet;
    const root = turnLayer(shield);
    root.inert = true;
    root.style.visibility = "hidden";
    const paper = turnPaper(pages);
    const front = effect === "slide" && (bounds || !slideColumns) ? turnLayer(root) : void 0;
    if (front) {
      front.style.backgroundColor = paper;
      copyLeaf(pages, front, 0, bounds);
    }
    const incoming = turnLayer(root);
    incoming.style.backgroundColor = paper;
    const stage = turnLayer(incoming);
    stage.style.visibility = "hidden";
    const face = copyLeaf(pages, stage, o.offset ?? "empty", bounds);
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
      else copyLeaf(pages, ink, 0, bounds);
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
          const shift = translate(-o.sign * p * 100, "%");
          if (front) front.style.transform = shift;
          else {
            port.style.transform = overlay.style.transform = shift;
            if (margin) margin.style.transform = shift;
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
        if (!signal.aborted) render == null ? void 0 : render(target, 0);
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
      render == null ? void 0 : render(p, bias);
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
      complete == null ? void 0 : complete();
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
  let x = 0, y = 0, width = 0, height = 0;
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
    const start = vertical ? x : y;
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
    drag == null ? void 0 : drag.cancel();
    if (selecting) selection.clear();
    if (pointer !== void 0) blocked = true;
    stop();
  }
  function beginSelection(e, handle) {
    selecting = selection.begin(x, y, handle);
    if (selecting && e.isTrusted) port.setPointerCapture(e.pointerId);
    blocked = true;
  }
  function down(e) {
    var _a, _b;
    if (!e.isPrimary) return cancel();
    cancel();
    const touch = e.pointerType === "touch";
    const mouse = includeMouse && e.pointerType === "mouse";
    const native = ((_a = doc.getSelection()) == null ? void 0 : _a.isCollapsed) === false;
    port.toggleAttribute("data-touch-selection", custom && (touch || mouse));
    blocked = false;
    if (!custom && !enabled) return;
    blocked = touch && (native || e.button !== 0);
    const el = elementOf(e.composedPath()[0]);
    const handle = (_b = el == null ? void 0 : el.closest("[data-selection-handle]")) == null ? void 0 : _b.dataset.selectionHandle;
    const shield = enabled && (el == null ? void 0 : el.closest("[data-turn-shield]"));
    if (mouse && e.button === 0 && !e.ctrlKey && el && !el.closest(interactive) && port.contains(e.target)) {
      x = currentX = e.clientX;
      y = currentY = e.clientY;
      if (selection.beginMouse(x, y, e.shiftKey ? "extend" : "drag")) {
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
    x = currentX = e.clientX;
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
    const dx = currentX - x, dy = currentY - y;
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
      drag == null ? void 0 : drag.cancel();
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
    drag == null ? void 0 : drag.finish(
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
      var _a;
      if (!e.detail) return;
      if (!blocked) {
        if (!enabled || e.detail < 2 || e.button !== 0 || e.defaultPrevented || !((_a = elementOf(e.target)) == null ? void 0 : _a.closest("[data-turn-shield]")))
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
      const color = settings == null ? void 0 : settings.color;
      if (enabled !== gesture || vertical !== axis || reverse !== rtl || includeMouse !== !!(settings == null ? void 0 : settings.includeMouse) || custom !== !!color)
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
      includeMouse = custom && !!(settings == null ? void 0 : settings.includeMouse);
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
function visibleEnd(pages, direction) {
  var _a, _b, _c, _d;
  const doc = pages.ownerDocument, range = doc.createRange();
  const view = pages.parentElement.getBoundingClientRect();
  const visible = (r) => r.width > 0 && r.height > 0 && r.right > view.left && r.left < view.right && r.bottom > view.top && r.top < view.bottom;
  const fixed = pages.querySelectorAll("[data-fixed-html]");
  const root = (_b = (_a = fixed[direction < 0 ? 0 : fixed.length - 1]) == null ? void 0 : _a.shadowRoot) == null ? void 0 : _b.lastElementChild;
  const walker = doc.createTreeWalker(root ?? pages, 4);
  let found;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!((_c = n.textContent) == null ? void 0 : _c.trim()) || ((_d = n.parentElement) == null ? void 0 : _d.closest(generated))) continue;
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
    var _a;
    const el = elementOf(node);
    const host = node.getRootNode().host ?? el;
    const id = (_a = host == null ? void 0 : host.closest("[data-shard]")) == null ? void 0 : _a.dataset.shard;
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
  restore(pages, mounted, shards, root = pages) {
    var _a, _b;
    const home = mounted.get(this.id);
    const base = (home == null ? void 0 : home.textStart) || 0;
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
    for (let i = origin; shards[i]; i += step) {
      const id = shards[i].id, run = this.runs.get(id);
      const section = mounted.get(id);
      if (run) {
        let from = run.base, to = run.base + run.text.length;
        if (i === origin) {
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
    const walker = pages.ownerDocument.createTreeWalker(root, 4);
    let boundary2;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!((_a = node.textContent) == null ? void 0 : _a.trim()) || ((_b = node.parentElement) == null ? void 0 : _b.closest(generated)))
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
function trackSelectionDrag(frame, pages, options) {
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
  const doc = pages.ownerDocument, win = frame.ownerDocument.defaultView;
  const port = pages.parentElement;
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
      const anchor = saved.restore(pages, mounted, shards());
      const focus = visibleEnd(pages, direction);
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
      if (side && sel.anchorNode && pages.contains(sel.anchorNode)) {
        const focus = side === edge && end ? end : visibleEnd(pages, side);
        if (focus)
          setEnd({ node: sel.anchorNode, index: sel.anchorOffset }, focus);
      }
      origin == null ? void 0 : origin.finish();
      stop();
      if (sel.isCollapsed) origin = void 0;
      return;
    }
    if (!dragging) {
      origin = void 0;
      dragging = true;
    }
    if (sel.isCollapsed && initial && !origin && sel.focusNode && pages.contains(initial.node) && pages.contains(sel.focusNode) && (initial.node !== sel.focusNode || initial.index !== sel.focusOffset))
      sel.setBaseAndExtent(
        initial.node,
        initial.index,
        sel.focusNode,
        sel.focusOffset
      );
    if (sel.isCollapsed || !sel.anchorNode || !pages.contains(sel.anchorNode))
      return cancel();
    let direction;
    if (nativeEvents) {
      if (pointerY !== void 0)
        direction = edgeAt(pointerY, port.clientHeight, pressY);
    } else {
      if (sel.focusNode === (end == null ? void 0 : end.node) && sel.focusOffset === end.index) return;
      direction = hitArea();
    }
    if (direction !== edge) {
      cancel();
      if (!direction || !canStep(direction)) return;
      edge = direction;
      const focus = visibleEnd(pages, direction);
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
        if (pointerY === void 0 && sel.anchorNode && pages.contains(sel.anchorNode))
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
      top == null ? void 0 : top.remove();
      bottom == null ? void 0 : bottom.remove();
    }
  };
}

// src/view/touch-selection.ts
var gripRadius = 9;
var magnification = 1.35;
function fixedCaret(shadow, x, y) {
  const target = shadow.elementFromPoint(x, y);
  if (!target || target.getRootNode() !== shadow) return;
  const doc = shadow.ownerDocument;
  const walker = doc.createTreeWalker(target, 4);
  const range = doc.createRange();
  const hit = (r) => r.width && r.height && r.left <= x && x <= r.right && r.top - 4 <= y && y <= r.bottom + 4;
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
    const after = style.writingMode.startsWith("vertical") ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
    return { node, offset: after !== (style.direction === "rtl") ? end : lo };
  }
}
function caret(doc, x, y) {
  var _a, _b, _c, _d;
  const shadow = (_a = doc.elementFromPoint(x, y)) == null ? void 0 : _a.shadowRoot;
  const at = (_b = doc.caretPositionFromPoint) == null ? void 0 : _b.call(
    doc,
    x,
    y,
    shadow ? { shadowRoots: [shadow] } : void 0
  );
  const range = !at && ((_c = doc.caretRangeFromPoint) == null ? void 0 : _c.call(doc, x, y));
  const node = (at == null ? void 0 : at.offsetNode) ?? (range && range.startContainer);
  if (shadow && (!node || node.nodeType !== 3 || node.getRootNode() !== shadow))
    return fixedCaret(shadow, x, y);
  if (!node || node.nodeType !== 3 || !((_d = node.textContent) == null ? void 0 : _d.length)) return;
  const el = node.parentElement;
  if (!el || el.closest(generated) || !(el.closest("article[data-shard]") || shadow && node.getRootNode() === shadow))
    return;
  return {
    node,
    offset: (at == null ? void 0 : at.offset) ?? (range ? range.startOffset : 0)
  };
}
function wordAt(doc, x, y) {
  const point = caret(doc, x, y);
  if (!point) return;
  const { node, offset } = point;
  const range = doc.createRange();
  for (const index of [offset, offset - 1]) {
    if (index < 0 || index >= node.length) continue;
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const box = range.getBoundingClientRect();
    if (x < box.left - 1 || x > box.right + 1 || y < box.top - 5 || y > box.bottom + 5)
      continue;
    const segment = words == null ? void 0 : words.segment(node.data).containing(index);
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
  var _a;
  if (range.startContainer === range.endContainer)
    return Array.from(range.getClientRects());
  const doc = range.startContainer.ownerDocument;
  const walker = doc.createTreeWalker(range.commonAncestorContainer, 4);
  walker.currentNode = range.startContainer;
  const part = doc.createRange();
  const rects = [];
  do {
    const node = walker.currentNode;
    if (!((_a = node.parentElement) == null ? void 0 : _a.closest(generated))) {
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      if (!part.collapsed) rects.push(...part.getClientRects());
    }
    if (node === range.endContainer) break;
  } while (walker.nextNode());
  return rects;
}
function touchSelection(frame, pages, navigation, onError) {
  const { shards, mounted, refresh, emit, canStep, delayMs } = navigation;
  const win = frame.ownerDocument.defaultView;
  const doc = pages.ownerDocument;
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
    const rtl = pages.style.direction === "rtl";
    for (const [el, center, r, left2] of [
      [start, centers.start, first, !rtl],
      [end, centers.end, last, rtl]
    ]) {
      el.style.display = carried && el.dataset.selectionHandle !== edge ? "none" : "";
      center.x = left2 ? r.left : r.right;
      center.y = r.top + r.height / 2;
      center.height = r.height;
      const x = center.x + (left2 ? -gripRadius : gripRadius);
      const above = r.bottom + 2 * gripRadius - 2 > height;
      const y = above ? r.top - gripRadius + 2 : r.bottom + gripRadius - 2;
      el.toggleAttribute("data-left", left2);
      el.toggleAttribute("data-above", above);
      el.style.left = Math.max(gripRadius, Math.min(width - gripRadius, x)) + "px";
      el.style.top = Math.max(gripRadius, Math.min(height - gripRadius, y)) + "px";
    }
    if (!root.isConnected) doc.body.append(root);
    return true;
  }
  function magnify(x, y, moving) {
    var _a;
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
      paper.style.color = doc.defaultView.getComputedStyle(pages).color;
      paper.style.background = ((_a = pages.querySelector("article")) == null ? void 0 : _a.style.background) || pages.parentElement.style.background;
      glass2.style.background = paper.style.background || "Canvas";
      contents2.append(paper, marks.cloneNode(true));
      glass2.append(contents2);
      root.append(glass2);
      copyLeaf(pages, paper);
      lens = { glass: glass2, contents: contents2 };
    }
    const { glass, contents } = lens;
    const left = Math.max(0, Math.min(x - size / 2, width - size));
    const top = y > size + 38 ? y - size - 34 : Math.min(height - size, y + 40);
    glass.style.transform = "translate(" + left + "px," + top + "px)";
    const focus = moving ? centers[moving] : { x, y, height: 0 };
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
    lens == null ? void 0 : lens.glass.remove();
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
      navigation
    );
    if (!carried) return;
    const saved = carried;
    saved.remember(mounted);
    turning = true;
    lens == null ? void 0 : lens.glass.remove();
    lens = void 0;
    root.style.visibility = "hidden";
    try {
      await navigation.step(direction);
      if (carried !== saved) return;
      const focus = visibleEnd(pages, forward ? 1 : -1);
      const tree = focus == null ? void 0 : focus.node.getRootNode();
      const anchor = saved.restore(
        pages,
        mounted,
        shards(),
        tree === doc ? pages : (tree == null ? void 0 : tree.lastElementChild) ?? pages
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
      onError == null ? void 0 : onError(error);
    }
  }
  function atEdge(direction) {
    if (boundary2 === direction) return;
    stopCountdown();
    if (!direction || !origin || !canStep(direction)) return;
    if (edge && !carried && edge === "end" !== direction > 0) return;
    const focus = visibleEnd(pages, direction);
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
    beginMouse(x, y, mode) {
      const point = caret(doc, x, y);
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
          selected = wordAt(doc, x, y);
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
    begin(x, y, target) {
      if (turning) return false;
      mouse = false;
      pressY = y;
      if (!start.parentNode) root.append(start, end);
      released = false;
      root.style.visibility = "";
      dx = dy = 0;
      if (selected && (target === "start" || target === "end")) {
        const a = start.getBoundingClientRect(), b = end.getBoundingClientRect();
        const distance = (r) => Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y);
        edge = carried ? target : distance(a) <= distance(b) ? "start" : "end";
        dx = centers[edge].x - x;
        dy = centers[edge].y - y;
      } else {
        edge = void 0;
        selected = wordAt(doc, x, y);
        if (!selected || !draw()) {
          clear();
          return false;
        }
      }
      origin = selected.cloneRange();
      value = void 0;
      root.setAttribute("data-adjusting", "");
      magnify(x, y, edge);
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
      const x = clientX + dx, y = clientY + dy;
      const point = caret(doc, x, y);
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
  return (a == null ? void 0 : a.start.kind) === "entry" && (b == null ? void 0 : b.start.kind) === "entry" && a.start.href !== b.start.href;
}
var FlowPages = class {
  constructor(pages, port, source) {
    this.pages = pages;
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
      if ((following == null ? void 0 : following.kind) === "flow" && (double || !newDocument(shards[last], following)))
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
    const max = Math.max(0, Math.floor((dMax + 1 + 0.1) * factor));
    return [min, max];
  }
  groupAt(at, section) {
    var _a;
    if (((_a = this.anchor) == null ? void 0 : _a.at) !== at || !section.el.contains(this.anchor.range.startContainer)) {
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
    var _a;
    this.measure();
    const shards = this.source.index().shards;
    const id = (_a = shards[shardIndex(shards, at.source)]) == null ? void 0 : _a.id;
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
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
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
    var _a, _b, _c;
    const p = domPoint(section, loc);
    if (!p) return;
    const doc = section.ownerDocument, range = doc.createRange();
    range.selectNodeContents(section);
    const block = (_a = elementOf(p.node)) == null ? void 0 : _a.closest("[data-hb-o]");
    if (side === "before") {
      if (block && p.node.nodeType === 3) {
        const prefix = doc.createRange();
        prefix.selectNodeContents(block);
        prefix.setEnd(p.node, p.index);
        const skip = originalRangeText(prefix).length;
        const translated = (_b = elementOf(p.node)) == null ? void 0 : _b.closest(
          "[data-translation]"
        );
        if (translated) translated.dataset.base = String(p.index);
        if (skip) {
          block.dataset.hbBase = String(skip);
          block.dataset.continued = "";
        }
        if (block.localName === "span")
          (_c = block.closest("p")) == null ? void 0 : _c.setAttribute("data-continued", "");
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
    var _a, _b;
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
    let i = stopAtShardStart ? Math.max(0, focus - 1) : focus;
    const backLimit = mediaBack ? settings.double ? 2 : 1 : this.source.limit;
    if (trim === "after") {
      let documents2 = 1;
      while (i > 0 && focus - i + (stopAtShardStart ? 0 : 1) < backLimit && info()[i - 1].kind === "flow") {
        if (newDocument(info()[i - 1], info()[i]) && ++documents2 > (settings.double ? 2 : 1))
          break;
        i--;
      }
    }
    const first = info()[i];
    this.firstId = first.id;
    this.firstPage = trim === "before" ? at : { v: 1, source: first.start };
    let selected = 0;
    let previous;
    let previousShard, documents = 1;
    while (this.source.mounted.size < this.source.limit) {
      const shard = info()[i];
      if (!shard || shard.kind !== "flow") break;
      const nextDocument = newDocument(previousShard, shard);
      if (nextDocument && ++documents > (settings.double ? 2 : 1)) break;
      const section = await this.source.load(shard);
      if (this.source.signal.aborted) {
        releaseSection(section);
        return;
      }
      const isFocus = shard.id === ((_a = info()[shardIndex(info(), at.source)]) == null ? void 0 : _a.id);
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
      if (trim === "after" ? isFocus || stopAtShardStart && ((_b = info()[i + 1]) == null ? void 0 : _b.id) === focusInfo.id : this.pagesCount > (forceColumn ?? selected) + 1)
        break;
      const nextIdx = shardIndexById(info(), shard.id) + 1;
      if (nextIdx <= i) break;
      i = nextIdx;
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
    var _a;
    if (!this.start.trim && this.firstId === ((_a = this.source.index().shards[0]) == null ? void 0 : _a.id))
      return this.column + 1;
  }
  canStep(direction) {
    var _a, _b;
    if (direction < 0)
      return this.column > 0 || this.history.length > 0 || this.start.trim === "before" || ((_a = this.source.index().shards[0]) == null ? void 0 : _a.id) !== this.firstId;
    const shards = this.source.index().shards;
    return this.column + 1 < this.pagesCount || this.start.trim === "after" || ((_b = shards[shards.length - 1]) == null ? void 0 : _b.id) !== this.lastId;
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
    var _a;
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
        (_a = this.source.mounted.get(this.firstId)) == null ? void 0 : _a.mediaPage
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
  var _a;
  const index = book.index;
  const { width, height, style, double } = settings;
  const { color: _color, background: _background, imageCss: _imageCss, ...geometry2 } = style;
  let key = "";
  if (cache == null ? void 0 : cache.enabled) {
    await owner.fonts.ready;
    const ctx = owner.createElement("canvas").getContext("2d");
    if (ctx)
      ctx.font = (style.fontSize || "16px") + " " + (style.fontFamily || "serif");
    const metrics = ["中文排版", "Hamburgefonts 012345"].map(
      (t) => ctx == null ? void 0 : ctx.measureText(t).width
    );
    key = `pagination/v${layoutVersion}/` + JSON.stringify([width, height, double, geometry2, metrics, budgets.viewMountedShards]);
    const saved = await cache.get(key);
    if (signal.aborted) return;
    if (Array.isArray(saved == null ? void 0 : saved.starts) && saved.starts.length && Array.isArray(saved.windows) && saved.starts.every((s) => s && typeof s.kind === "string"))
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
    const pages = doc.getElementById("pages");
    const flow = new FlowPages(pages, port, {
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
      while (((_a = index.shards[next]) == null ? void 0 : _a.kind) === "flow") next++;
      await flow.open({ v: 1, source: shard.start }, settings);
      while (!signal.aborted) {
        if (lastSection !== pages.firstElementChild) {
          lastSection = pages.firstElementChild;
          windows.push({ first: starts.length, trimmed: flow.trimmed });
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
        starts.push(...flow.pageStarts(double));
        if (!flow.canStep(1)) break;
        if (performance.now() - yielded >= 8) {
          onProgress == null ? void 0 : onProgress(lookup.measuredPage);
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (signal.aborted) return;
          yielded = performance.now();
        }
        if (await flow.step(1, settings)) break;
      }
    }
    if (!signal.aborted) {
      const data = { starts, windows };
      if (key) await (cache == null ? void 0 : cache.set(key, data));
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
    var _a;
    clearTimeout(this.timer);
    this.timer = void 0;
    (_a = this.background) == null ? void 0 : _a.abort();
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
          var _a;
          this.frame = void 0;
          if (!this.holds) {
            try {
              this.flushPreview();
            } catch (error) {
              this.cancelBackground();
              (_a = this.pending) == null ? void 0 : _a.reject(error);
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
    var _a, _b;
    this.timer = void 0;
    const controller = new AbortController();
    this.background = controller;
    try {
      this.flushPreview();
      await this.finish(controller.signal);
      if (!controller.signal.aborted) (_a = this.pending) == null ? void 0 : _a.resolve();
    } catch (error) {
      if (!controller.signal.aborted) (_b = this.pending) == null ? void 0 : _b.reject(error);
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
    var _a;
    this.stopped = true;
    if (this.frame !== void 0) cancelAnimationFrame(this.frame);
    this.cancelBackground();
    (_a = this.pending) == null ? void 0 : _a.resolve();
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
      if (link == null ? void 0 : link.isConnected) activate(link);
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
    return (last == null ? void 0 : last.shadowRoot) ? hit(last.shadowRoot, state) : last;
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
    const target = (start == null ? void 0 : start.target) ?? hit(doc, ":hover");
    focusHost();
    if (!(target == null ? void 0 : target.isConnected) || (start == null ? void 0 : start.hovered) && !target.matches(":hover") || !target.closest("img,svg") || target.closest("a[data-hb-ext],a[data-hb-href],a[data-link]"))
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
function reconcileWindow(pages, children) {
  let next = pages.firstElementChild;
  for (const child of children) {
    if (next === child) next = child.nextElementSibling;
    else pages.insertBefore(child, next);
  }
  while (next) {
    const old = next;
    next = next.nextElementSibling;
    old.remove();
  }
}
function anchorInset(port, section, info, loc) {
  var _a;
  const source = loc.source, el = section.el;
  const view = port.getBoundingClientRect(), rect = sectionBounds(el);
  let x = rect.left, y = rect.top;
  if (source.kind === "page") {
    const full = ((_a = section.pdfPage) == null ? void 0 : _a.getBoundingClientRect()) || rect;
    if (source.x !== void 0)
      x = Math.max(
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
        x = glyph.left;
        y = glyph.top;
      }
    }
  }
  return { x: x - view.left, y: y - view.top };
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
    var _a;
    if (!node || sel.isCollapsed) return;
    const section = (_a = elementOf(node)) == null ? void 0 : _a.closest("[data-shard]");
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
      var _a;
      const node = range.startContainer;
      if ((_a = node.parentElement) == null ? void 0 : _a.closest("a")) return;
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
      const a = anchor == null ? void 0 : anchor(), b = focus == null ? void 0 : focus();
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
  for (let i = 1; i < offsets.length; i++) {
    const start = offsets[i], end = offsets[i - 1];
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
function annotationAt(marks, x, y) {
  let hit;
  for (const { left, top, right, bottom, annotation } of marks) {
    if (x < left || y < top || x >= right || y >= bottom) continue;
    hit = preferred(hit, annotation);
  }
  return hit == null ? void 0 : hit.id;
}
function glyphRects(section, annotation, first, last, pageRect, targets) {
  var _a, _b, _c, _d;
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
        const b = ((_a = run.charBoxes) == null ? void 0 : _a.length) === run.text.length ? cover(run.charBoxes, from, to) : run;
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
    if (!((_b = range.startContainer.parentElement) == null ? void 0 : _b.closest("[data-translation]"))) {
      targets == null ? void 0 : targets.add(range, annotation);
      if (!section.pdfPage) {
        const rects = range.getClientRects();
        for (let i = 0; i < rects.length; i++) boxes.push(rects[i]);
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
    if (!((_c = firstNode.parentElement) == null ? void 0 : _c.closest("[data-translation]"))) {
      part.selectNodeContents(firstNode);
      part.setStart(firstNode, range.startOffset);
      if (firstNode === range.endContainer) part.setEnd(firstNode, range.endOffset);
      if (!part.collapsed) {
        targets == null ? void 0 : targets.add(part, annotation);
        if (!section.pdfPage) {
          const rects = part.getClientRects();
          for (let i = 0; i < rects.length; i++) boxes.push(rects[i]);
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
    if ((_d = node.parentElement) == null ? void 0 : _d.closest("[data-translation]")) continue;
    part.selectNodeContents(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    if (!part.collapsed) {
      targets == null ? void 0 : targets.add(part, annotation);
      if (!section.pdfPage) {
        const rects = part.getClientRects();
        for (let i = 0; i < rects.length; i++) boxes.push(rects[i]);
      }
    }
    if (node === range.endContainer) break;
  }
  return boxes;
}
function drawAnnotations(overlay, notes, port, shards, annotations, mounted, prepared, view = port.getBoundingClientRect()) {
  var _a;
  const doc = overlay.ownerDocument, fragment = doc.createDocumentFragment();
  const buttons = notes.ownerDocument.createDocumentFragment();
  const marks = [];
  const targets = prepared && prepareTargets(prepared, mounted, shards, doc);
  if (!annotations.length || !mounted.size) {
    overlay.replaceChildren(fragment);
    notes.replaceChildren(buttons);
    targets == null ? void 0 : targets.apply();
    return marks;
  }
  const active = [];
  let minIdx = Infinity, maxIdx = -1;
  for (const [id, section] of mounted) {
    const i = shardIndexById(shards, id);
    if (i < 0) continue;
    if (i < minIdx) minIdx = i;
    if (i > maxIdx) maxIdx = i;
    active.push({
      index: i,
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
      const { index: i, section, clip, pdfPageRect } = active[m];
      if (i < first || i > last) continue;
      const from = section.visibleFrom, until = section.visibleUntil;
      if (from && i === last && compare(a.range.end, from) <= 0 || until && i === first && compare(a.range.start, until) >= 0)
        continue;
      const startsHere = i === first && (!from || compare(a.range.start, from) >= 0);
      const endsHere = i === last && (!until || compare(a.range.end, until) <= 0);
      const boxes = glyphRects(
        section,
        a,
        startsHere,
        endsHere,
        pdfPageRect,
        (targets == null ? void 0 : targets.fresh.has(section)) ? targets : void 0
      );
      const vLeft = Math.max(clip.left, view.left), vTop = Math.max(clip.top, view.top), vRight = Math.min(clip.right, view.right), vBottom = Math.min(clip.bottom, view.bottom);
      const styleName = a.style || "underline";
      const hasNote = !!((_a = a.note) == null ? void 0 : _a.trim()) && endsHere;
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
  targets == null ? void 0 : targets.apply();
  return marks;
}

// src/view/annotation-clicks.ts
function listenForAnnotationClicks(frame, handlers) {
  if (!handlers.nativeEvents) return listenForActiveTarget(frame, handlers);
  const { signal, hitTest, select } = handlers;
  const doc = frame.contentDocument;
  const selected = () => {
    var _a;
    return ((_a = doc.getSelection()) == null ? void 0 : _a.isCollapsed) === false;
  };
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
      var _a;
      if (blocked || e.defaultPrevented || e.button !== 0 || selected()) return;
      if ((_a = elementOf(e.composedPath()[0])) == null ? void 0 : _a.closest("a")) return;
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
    var _a;
    if (host.activeElement !== frame || !doc.body.matches(":active")) return;
    win.cancelAnimationFrame(pending);
    const root = ((_a = doc.querySelector("article.fixed > div:active")) == null ? void 0 : _a.shadowRoot) ?? doc;
    const target = root.querySelector(
      "[data-annotation-target]:active"
    );
    const sel = doc.getSelection();
    const blocked = !sel.isCollapsed;
    function release() {
      if (host.activeElement === frame) surface.focus({ preventScroll: true });
      if (blocked || !(target == null ? void 0 : target.isConnected) || !sel.isCollapsed) return;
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
  var _a;
  const doc = svg.ownerDocument.implementation.createDocument(null, "");
  const copy = doc.importNode(svg, true);
  const embedded = /* @__PURE__ */ new Map();
  for (const image of copy.querySelectorAll("image")) {
    image.removeAttribute("href");
    const resource = section.resources.get(image.dataset.hbRes);
    if (resource == null ? void 0 : resource.blob.type.startsWith("image/"))
      embedded.set(image, resource.blob);
  }
  for (const el of [copy, ...copy.querySelectorAll("[style]")])
    if ((_a = el.getAttribute("style")) == null ? void 0 : _a.includes("blob:"))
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
function label(image) {
  var _a, _b;
  return image.getAttribute("alt") || image.getAttribute("aria-label") || image.getAttribute("title") || ((_b = (_a = image.querySelector(":scope > title")) == null ? void 0 : _a.textContent) == null ? void 0 : _b.trim()) || "";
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
      alt: label(svg2),
      width: width2,
      height: height2,
      rect,
      getBlob: svgSource(svg2, section, budgets.resourceMaxBytes)
    };
  }
  const resource = section.resources.get(image.getAttribute("data-hb-res"));
  if (!(resource == null ? void 0 : resource.blob.type.startsWith("image/"))) return;
  const { blob, width, height } = resource;
  const svg = image.closest("svg");
  return {
    alt: label(image) || (svg ? label(svg) : ""),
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
  let doc, port, pages, overlay, ready = false, moving = false;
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
    controls == null ? void 0 : controls.cancel();
    swipe == null ? void 0 : swipe.cancel();
    pageTurn.cancel();
  }
  function configureTouch() {
    controls == null ? void 0 : controls.configure(
      gestureEnabled && mode === "paginated" && (index().rendition.layout !== "fixed" || zoom <= 1),
      selectionOptions,
      pages.style.writingMode.startsWith("vertical"),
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
      const css = doc.defaultView.getComputedStyle(pages);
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
    refresh: () => selectionWatcher == null ? void 0 : selectionWatcher.refresh()
  };
  function observeSelection() {
    if (!pages || disposed) return;
    if (!selectionChanged.size && !selectionEdge.size) {
      drag == null ? void 0 : drag.dispose();
      selectionWatcher == null ? void 0 : selectionWatcher.dispose();
      drag = selectionWatcher = void 0;
      return;
    }
    if (selectionWatcher) return;
    drag = trackSelectionDrag(frame, pages, {
      ...selectionNavigation,
      nativeEvents
    });
    selectionWatcher = watchSelection(
      frame,
      nativeEvents,
      () => {
        drag == null ? void 0 : drag.update();
        return selection();
      },
      selectionChanged.emit,
      () => touch == null ? void 0 : touch.value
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
    w: Math.max(1, (size == null ? void 0 : size.width) || viewport.clientWidth || container.clientWidth),
    h: Math.max(
      1,
      (size == null ? void 0 : size.height) || viewport.clientHeight || container.clientHeight
    )
  });
  const layout2 = new LayoutUpdates(previewLayout, finishLayout);
  function schedule(fn, source) {
    prerender == null ? void 0 : prerender.pause();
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
    prepareLinks == null ? void 0 : prepareLinks(section.textRoot ?? section.el);
    return section;
  }
  const pairedPdf = () => {
    var _a;
    return book.format === "pdf" && ((_a = o.translations) == null ? void 0 : _a.mode) === "bilingual";
  };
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
    pagination == null ? void 0 : pagination.abort();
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
  function rowHeight(shards, i, geometry2) {
    const left = estimate(shards[i], geometry2);
    return geometry2.doublePage && shards[i + 1] ? Math.max(left, estimate(shards[i + 1], geometry2)) : left;
  }
  function where(reason, preferred2) {
    var _a;
    if (disposed || !ready) return;
    if (reason !== "layout" && !(touch == null ? void 0 : touch.turning)) touch == null ? void 0 : touch.clear();
    configureTouch();
    const ix = index(), { w, h } = dimensions(), rect = port.getBoundingClientRect();
    let loc = preferred2 || (flowPages == null ? void 0 : flowPages.location);
    if (!loc) {
      const ordered = Array.from(
        pages.querySelectorAll("article[data-shard]"),
        (el) => mounted.get(el.dataset.shard)
      );
      const candidates = ordered.filter((s) => {
        const r = sectionBounds(s.el);
        return r.bottom > rect.top && r.top < rect.bottom && r.right > rect.left && r.left < rect.right;
      });
      const last = candidates[candidates.length - 1];
      const atPdfEnd = book.format === "pdf" && mode === "scroll" && port.scrollTop > 0 && port.scrollTop + port.clientHeight >= port.scrollHeight - 1 && (last == null ? void 0 : last.el.dataset.shard) === ((_a = ix.shards[ix.shards.length - 1]) == null ? void 0 : _a.id);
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
        const r = visible == null ? void 0 : visible.getBoundingClientRect(), range = r && (caret2 == null ? void 0 : caret2.call(
          doc,
          Math.max(2, Math.min(w - 2, r.left + 2)),
          Math.max(2, Math.min(h - 2, r.top + 4))
        ));
        if (range && section.el.contains(range.startContainer))
          loc = pointAt(range.startContainer, range.startOffset, ix.shards);
        if (!loc)
          loc = {
            v: 1,
            source: {
              ...info.start,
              offset: Number((visible == null ? void 0 : visible.dataset.hbO) ?? offsetOf(info.start))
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
        measuredPage: (measuredPage == null ? void 0 : measuredPage(loc.source)) ?? (!doublePage() && mode === "paginated" ? flowPages == null ? void 0 : flowPages.pageFromStart : mode === "scroll" && port.scrollTop === 0 ? 1 : void 0),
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
        } : flowPages == null ? void 0 : flowPages.screen
      } : {}
    };
    relocated.emit(location);
    selectionWatcher == null ? void 0 : selectionWatcher.refresh();
  }
  let marks = [];
  let preparedTargets;
  function mark(offset) {
    var _a;
    scrollbars == null ? void 0 : scrollbars(style.color);
    (_a = o.translations) == null ? void 0 : _a.updateProgress(port);
    if (!overlay || !annotations.length && !overlay.firstChild && !preparedTargets)
      return;
    if (!nativeEvents) preparedTargets ??= /* @__PURE__ */ new WeakSet();
    const bounds = port.getBoundingClientRect();
    if (offset) {
      if (pages.style.writingMode.startsWith("vertical")) {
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
    if (!(cache == null ? void 0 : cache.enabled) || translated()) return;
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
    pages.className = scrollFlow ? "scroll-flow" : "";
    Object.assign(pages.style, {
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
    if (!(section == null ? void 0 : section.el.isConnected)) return;
    const inset = anchorInset(port, section, info, loc);
    const scrolledText = mode === "scroll" && (location == null ? void 0 : location.scroll) && loc.source.kind !== "page" && sectionBounds(section.el).bottom > port.getBoundingClientRect().top;
    if (!scrolledText && inset.y < -32 || inset.y >= port.clientHeight)
      inset.y = 0;
    if (inset.x < -32 || inset.x >= port.clientWidth) inset.x = 0;
    return inset;
  }
  function measureWindow(needed, pair) {
    const boxes = needed.map((p) => sectionBounds(mounted.get(p.id).el));
    let measured = 0, chars = 0;
    needed.forEach((p, i) => {
      const height = Math.max(
        1,
        !pair && boxes[i + 1] ? boxes[i + 1].top - boxes[i].top : boxes[i].height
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
    let top = 0, bottom = 0, slice = performance.now();
    for (let i = 0; i < shards.length; i += stride) {
      if (i < start) top += rowHeight(shards, i, geometry2);
      else if (i >= end) bottom += rowHeight(shards, i, geometry2);
      if (i % 256 === 0 && performance.now() - slice > 5) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        slice = performance.now();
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
    var _a, _b, _c;
    if (disposed || signal.aborted) return;
    const foreground = signal === abort.signal;
    prerender == null ? void 0 : prerender.pause();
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
          pages.style.cssText = "";
          flowPages = new FlowPages(pages, port, {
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
        pages.style.cssText = "";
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
      const oldOrder = pages.querySelectorAll(
        "article[data-shard]"
      );
      const changed = oldOrder.length !== needed.length || needed.some((p, i) => oldOrder[i].dataset.shard !== p.id);
      if (!prerender) evict2();
      const staged = /* @__PURE__ */ new Map();
      try {
        let bytes2 = 0;
        for (const p of needed) {
          if (!mounted.has(p.id)) {
            const s = (prepared == null ? void 0 : prepared.get(p.id)) ?? (prerender == null ? void 0 : prerender.take(p.id)) ?? await load(p, signal, bytes2);
            prepared == null ? void 0 : prepared.delete(p.id);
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
              await ((_a = section == null ? void 0 : section.tiles) == null ? void 0 : _a.refresh(signal, "prepare"));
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
          for (const section of staged.values()) (_b = section.fit) == null ? void 0 : _b.call(section, geometry2);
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
        reconcileWindow(pages, children);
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
        const paddingTop = parseFloat(doc.defaultView.getComputedStyle(pages).paddingTop) || 0;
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
        await ((_c = section.tiles) == null ? void 0 : _c.refresh(
          signal,
          (prerender == null ? void 0 : prerender.has(id)) ? "retain" : "visible"
        ));
        if (!foreground && !signal.aborted) readScroll();
        if (signal.aborted) return;
      }
      ready = true;
      where(reason, lastColumn ? void 0 : loc);
      mark();
      remember();
      prerender == null ? void 0 : prerender.queue(jumped);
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
    var _a, _b;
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
    prerender == null ? void 0 : prerender.pause();
    if (layout2.isPending) layout2.restart();
    else if (Array.from(mounted.values()).some((s) => s.tiles))
      layout2.request(false, 0);
    (_a = o.onReadingGesture) == null ? void 0 : _a.call(o);
    where("user");
    mark();
    if (!location || mode !== "scroll") return;
    const loc = location.locator, at = shardIndex(index().shards, loc.source);
    const stride = doublePage() ? 2 : 1;
    const visible = () => Array.from(mounted.values()).some((s) => {
      const r = sectionBounds(s.el);
      return r.bottom > 0 && r.top < dimensions().h;
    });
    const previousTop = (_b = location.scroll) == null ? void 0 : _b.top;
    function loadScrolledPage(target) {
      void schedule(
        () => draw(target, "user"),
        (touch == null ? void 0 : touch.turning) ? "selection" : void 0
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
      for (let i = 0; i < shards.length; i += stride) {
        sum += rowHeight(shards, i, geometry2);
        if (sum > current) {
          loadScrolledPage({ v: 1, source: shards[i].start });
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
    preview == null ? void 0 : preview.clear();
    await render(l, r, last, abort.signal, prepared);
    if (port) rememberProgrammaticScroll();
  }
  let preview, scriptRevision = 0, scriptUpdate, paintChinese, previewGeometry = false, measureGeometry = false, styleChanged = false;
  function previewLayout() {
    var _a, _b;
    if (!port || disposed) return;
    const loc = location == null ? void 0 : location.locator, shards = index().shards, info = loc && shards[shardIndex(shards, loc.source)];
    const section = info && mounted.get(info.id);
    const inset = previewGeometry && !flowPages && info && loc ? visibleInset(info, loc) : void 0;
    if (previewGeometry && (section == null ? void 0 : section.el.className) === "flow" && loc && renderedMode === mode) {
      const { w, h } = dimensions();
      (preview ??= new FlowPreview(pages)).focus(
        section.el,
        loc,
        w,
        h,
        style,
        mode === "scroll"
      );
    }
    paintChinese == null ? void 0 : paintChinese();
    paintChinese = void 0;
    applyRoot();
    const geometry2 = sectionLayout();
    for (const section2 of mounted.values()) (_a = section2.fit) == null ? void 0 : _a.call(section2, geometry2);
    if (!previewGeometry) return (_b = o.translations) == null ? void 0 : _b.updateProgress(port);
    prerender == null ? void 0 : prerender.clear();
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
    var _a;
    readScroll();
    const loc = location == null ? void 0 : location.locator;
    if (!ready || !loc || disposed || signal.aborted) return;
    if (!measureGeometry) {
      for (const [id, section] of mounted) {
        await ((_a = section.tiles) == null ? void 0 : _a.refresh(
          signal,
          (prerender == null ? void 0 : prerender.has(id)) ? "retain" : "visible"
        ));
        if (signal.aborted) return;
      }
      if (styleChanged) where("layout", loc);
      prerender == null ? void 0 : prerender.queue();
    } else if (flowPages && renderedMode === mode) {
      const current = flowPages;
      await (preview == null ? void 0 : preview.restorePages(signal, () => {
        current.align(loc);
        mark();
      }));
      if (signal.aborted) return;
      await flowPages.fill(loc, flowSettings(), signal);
      if (signal.aborted) return;
      loadedIndex = index();
      where("layout", loc);
      mark();
    } else {
      const shards = index().shards, info = shards[shardIndex(shards, loc.source)];
      const inset = info && visibleInset(info, loc);
      preview == null ? void 0 : preview.clear();
      if (info) compensate(info, loc, inset);
      await render(loc, "layout", false, signal);
    }
    if (!signal.aborted) measureGeometry = styleChanged = false;
  }
  function reflow(geometry2 = true) {
    cancelTurn();
    if (geometry2) touch == null ? void 0 : touch.clear();
    if (geometry2) {
      prerender == null ? void 0 : prerender.pause();
      resetPagination();
    }
    clearTimeout(cacheTimer);
    previewGeometry ||= geometry2;
    measureGeometry ||= geometry2;
    styleChanged = true;
    layout2.request();
  }
  function reportTap(target, x, y) {
    const host = target.getRootNode().host ?? target;
    if (swipe || !port.contains(host) || target.closest(
      "a,[data-hb-ext],[data-hb-href],img,image,svg,button,input,select,textarea,[data-retry],[data-selection-handle]"
    ) || annotationAt(marks, x, y) !== void 0)
      return;
    tapped.emit({ x: x / frame.clientWidth, y: y / frame.clientHeight });
  }
  const init = schedule(async () => {
    var _a;
    await loaded;
    if (disposed) return;
    doc = frame.contentDocument;
    port = doc.getElementById("port");
    requireData(port, "阅读器沙箱无法访问");
    pages = doc.getElementById("pages");
    nativeEvents = supportsFrameEvents(doc);
    scrollbars = createScrollbars(surface, port, abort.signal);
    if (nativeEvents) {
      touch = touchSelection(frame, pages, selectionNavigation, o.onTurnError);
      controls = bindTouchControls(port, {
        signal: abort.signal,
        selection: touch,
        begin: beginSwipe,
        interrupt() {
          swipe == null ? void 0 : swipe.interrupt();
          pageTurn.interrupt();
        },
        retap(x, y) {
          var _a2;
          const el = doc.elementFromPoint(x, y);
          if (el) reportTap(((_a2 = el.shadowRoot) == null ? void 0 : _a2.elementFromPoint(x, y)) ?? el, x, y);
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
    const saved = await (cache == null ? void 0 : cache.get("layouts"));
    for (const [id, n] of ((_a = saved == null ? void 0 : saved.find((g) => g.key === layoutKey())) == null ? void 0 : _a.heights) || [])
      heights.set(id, n);
    stopScroll = listenForScroll(
      port,
      container.ownerDocument,
      canScroll,
      scrolled
    );
    notes.addEventListener("click", (e) => {
      var _a2, _b;
      const note = (_b = (_a2 = elementOf(e.target)) == null ? void 0 : _a2.closest(
        "[data-note]"
      )) == null ? void 0 : _b.dataset.note;
      if (note !== void 0) annotationSelected.emit(note);
    });
    prepareLinks = listenForClicks(
      frame,
      port,
      abort.signal,
      (target, event) => {
        var _a2, _b, _c;
        const retry = (_a2 = target.closest("[data-retry]")) == null ? void 0 : _a2.dataset.retry;
        if (retry) {
          if (event) {
            event.preventDefault();
            (_b = o.translations) == null ? void 0 : _b.retry.emit(retry);
          }
          return;
        }
        const a = target.closest(
          "[data-hb-ext],[data-hb-href],a[data-link]"
        );
        if (!a) {
          if (((_c = doc.getSelection()) == null ? void 0 : _c.isCollapsed) === false || (touch == null ? void 0 : touch.active))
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
        event == null ? void 0 : event.preventDefault();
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
      hitTest: (x, y) => annotationAt(marks, x, y)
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
    var _a;
    if (swipe || !canStep(direction) || mode !== "paginated" || (preview == null ? void 0 : preview.active) || layout2.isPending)
      return;
    const spread2 = doublePage();
    const stride = spread2 ? 2 : 1;
    const offset = flowPages == null ? void 0 : flowPages.previewOffset(direction, spread2);
    const next = center - center % stride + direction * stride;
    const staged = /* @__PURE__ */ new Map();
    let nextFlow;
    function previewMargin(layer) {
      var _a2;
      const flow = nextFlow ?? flowPages;
      const delta = nextFlow ? 0 : direction;
      const at = flow ? flow.locationAt(delta) : { v: 1, source: index().shards[next].start };
      const fromStart = spread2 ? void 0 : flow == null ? void 0 : flow.pageFromStart;
      (_a2 = o.pageMargin) == null ? void 0 : _a2.preview(
        layer,
        at,
        (measuredPage == null ? void 0 : measuredPage(at.source)) ?? (fromStart ? fromStart + delta : void 0)
      );
    }
    let complete = false;
    (_a = o.onReadingGesture) == null ? void 0 : _a.call(o);
    pageTurn.cancel();
    layout2.hold();
    prerender == null ? void 0 : prerender.pause();
    notes.hidden = true;
    if (offset && annotations.length && pageTurn.effect === "slide" && canSlideColumns(pages))
      mark(offset);
    swipe = dragPage(pages, {
      effect: pageTurn.effect,
      sign: index().rendition.pageProgression === "rtl" ? -direction : direction,
      offset,
      spread: spread2,
      previewMargin,
      async prepare(face, signal) {
        var _a2;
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
            const section = (prerender == null ? void 0 : prerender.take(p.id)) ?? await load(p, signal, bytes2);
            if (signal.aborted) {
              releaseSection(section);
              return false;
            }
            staged.set(p.id, section);
            await ((_a2 = section.tiles) == null ? void 0 : _a2.refresh(signal, "prepare"));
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
        if (!disposed) prerender == null ? void 0 : prerender.queue();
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
        var _a;
        if (!ready) return;
        if ((preview == null ? void 0 : preview.active) && location) {
          const loc = location.locator, shards = index().shards, info = shards[shardIndex(shards, loc.source)];
          const inset = !flowPages && info ? visibleInset(info, loc) : void 0;
          preview.clear();
          if (flowPages) flowPages.align(loc);
          else if (info) compensate(info, loc, inset);
        }
        const turning = animate && mode === "paginated" && doublePage() === (stride === 2) && canStep(direction);
        if (turning) (_a = o.onReadingGesture) == null ? void 0 : _a.call(o);
        if (turning && pageTurn.enabled) {
          const sign = index().rendition.pageProgression === "rtl" ? -direction : direction;
          const offset = gestureEnabled && pageTurn.effect === "slide" && canSlideColumns(pages) && !(extendPaper && annotations.length) ? flowPages == null ? void 0 : flowPages.previewOffset(direction, stride === 2) : void 0;
          return pageTurn.play(
            pages,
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
    if (mode === "scroll" && (location == null ? void 0 : location.locator.source.kind) === "page") {
      const target2 = index().shards[location.locator.source.page - 1 + direction];
      if (target2) await draw({ v: 1, source: target2.start }, "user");
      return;
    }
    if (mode === "scroll") {
      const old = port.scrollTop;
      port.scrollTop += direction * dimensions().h * 0.9;
      if (old !== port.scrollTop) {
        programmaticScroll = void 0;
        if (touch == null ? void 0 : touch.turning) readScroll();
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
      if (ready && !disposed) return visibleRange(port, pages, index().shards);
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
        const i = shardIndex(index().shards, at.source);
        return i < 0 ? void 0 : i + 1;
      }
      return typeof pageAt === "function" ? pageAt(at.source).current : void 0;
    },
    pageStart(page) {
      var _a;
      const point = index().rendition.layout === "fixed" ? (_a = index().shards[page - 1]) == null ? void 0 : _a.start : typeof pageAt === "function" ? pageAt.starts[page - 1] : void 0;
      return point ? { v: 1, source: point } : void 0;
    },
    get location() {
      return location;
    },
    async whenReady() {
      await init;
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
      if (gesture === gestureEnabled && (options == null ? void 0 : options.color) === (selectionOptions == null ? void 0 : selectionOptions.color) && (options == null ? void 0 : options.includeMouse) === (selectionOptions == null ? void 0 : selectionOptions.includeMouse))
        return;
      if (gesture !== gestureEnabled) cancelTurn();
      if (!!options !== !!selectionOptions || (options == null ? void 0 : options.includeMouse) !== (selectionOptions == null ? void 0 : selectionOptions.includeMouse))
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
            for (const panel of pages.querySelectorAll(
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
      if ((size == null ? void 0 : size.width) === (value == null ? void 0 : value.width) && (size == null ? void 0 : size.height) === (value == null ? void 0 : value.height))
        return;
      size = value;
      reflow();
    },
    getMetrics() {
      const sections = [...mounted.values(), ...(prerender == null ? void 0 : prerender.detached) ?? []];
      return {
        mountedShards: mounted.size,
        decodedImageBytes: sections.reduce((n, s) => n + s.bytes, 0),
        resourceUrls: sections.reduce(
          (n, s) => {
            var _a;
            return n + s.resources.size + (((_a = s.tiles) == null ? void 0 : _a.count) || 0);
          },
          0
        )
      };
    },
    onDidChangeSelection: (listener) => subscribeSelection(selectionChanged.on(listener)),
    onDidChangeSelectionEdge: (listener) => subscribeSelection(selectionEdge.on(listener)),
    clearSelection() {
      var _a;
      touch == null ? void 0 : touch.clear();
      drag == null ? void 0 : drag.reset();
      (_a = doc == null ? void 0 : doc.getSelection()) == null ? void 0 : _a.removeAllRanges();
      selectionWatcher == null ? void 0 : selectionWatcher.refresh();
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
      const prefetch = prerender == null ? void 0 : prerender.dispose();
      abort.abort();
      const background = layout2.dispose();
      observer.disconnect();
      stopScroll == null ? void 0 : stopScroll();
      selectionWatcher == null ? void 0 : selectionWatcher.dispose();
      drag == null ? void 0 : drag.dispose();
      selectionEdge.clear();
      selectionChanged.clear();
      indexSub.dispose();
      cancelAnimationFrame(scrollFrame);
      clearTimeout(cacheTimer);
      closing = Promise.all([chain, background, prefetch]).then(() => {
        preview == null ? void 0 : preview.clear();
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
        onDispose == null ? void 0 : onDispose();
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
    var _a, _b, _c, _d, _e;
    const kind = pdf ? "pdf" : "book";
    let url = pdf ? (_a = options.worker) == null ? void 0 : _a.pdfScriptUrl : (_b = options.worker) == null ? void 0 : _b.scriptUrl;
    if (!url) {
      url = inlineScripts.get(kind);
      if (!url) {
        url = URL.createObjectURL(
          new Blob([pdf ? '(()=>{var ae=class extends Error{constructor(a,e,s){super(e);this.code=a;this.cause=s;this.name="EbookError",this.retryable=a==="source-failed"||a==="aborted"}};function Ee(l){if(l!=null&&l.aborted)throw new ae("aborted","操作已取消")}function Y(l,o){if(!l)throw new ae("corrupted",o)}function ie(l,o){if(!l)throw new ae("budget-exceeded",o)}var Ke=1024,Ge=Ke*Ke,un="3",ln={totalTargetBytes:500*Ge,sourceInFlightBytes:16*Ge,inflateWindowBytes:4*Ge,shardCacheBytes:32*Ge,resourceCacheBytes:64*Ge,resourceMaxBytes:32*Ge,resourceMaxPixels:48*1e3*1e3,indexBuildBytes:32*Ge,pdfEngineBytes:256*Ge,pdfFullLoadMaxBytes:16*Ge,pdfRenderPixels:16*1e3*1e3,viewMountedShards:5,viewDecodedImageBytes:128*Ge},vt={layout:"reflowable",pageProgression:"ltr",writingMode:"horizontal-tb",spread:"auto"},At=l=>({title:l,authors:[],identifiers:[],subjects:[]}),$e=new TextEncoder,ke=new TextDecoder,Ie=l=>new DataView(l.buffer,l.byteOffset,l.byteLength),Te=l=>l.kind==="page"?l.page:l.offset,$a=/[&<>"]/;function Et(l){if(!$a.test(l))return l;let o="",a=0;for(let e=0;e<l.length;e++){let s=l.charCodeAt(e),u;if(s===38)u="&amp;";else if(s===60)u="&lt;";else if(s===62)u="&gt;";else if(s===34)u="&quot;";else continue;e>a&&(o+=l.slice(a,e)),o+=u,a=e+1}return a<l.length?o+l.slice(a):o}function Rt(l){return l>=11904&&l<=40959||l>=44032&&l<=55215}function Nt(l){return l<128?l===32||l>=9&&l<=13:l===160||l===5760||l>=8192&&l<=8202||l===8232||l===8233||l===8239||l===8287||l===12288||l===65279}function cn(l){let o=l.length,a=0;for(let e=0;e<o;){let s=l.charCodeAt(e);if(Rt(s))e++,a++;else if(Nt(s))e++;else{let u=0;for(;e<o&&u<32;){let F=l.charCodeAt(e);if(Rt(F)||Nt(F))break;if(F>=55296&&F<=56319&&e+1<o){let f=l.charCodeAt(e+1);f>=56320&&f<=57343?e+=2:e+=1}else e+=1;u++}a++}}return a}function Mn(l,o=l.reduce((a,e)=>a+e.length,0)){let a=new Uint8Array(o),e=0;for(let s of l)a.set(s,e),e+=s.length;return a}var _t=class{constructor(o){this.max=o;this.entries=new Map;this.bytes=0}get(o){let a=this.entries.get(o);return a&&(this.entries.delete(o),this.entries.set(o,a)),a==null?void 0:a.value}put(o,a,e){let s=this.entries.get(o);if(s&&(this.entries.delete(o),this.bytes-=s.size),!(e>this.max)){for(;this.bytes+e>this.max;){let u=this.entries.keys().next().value;this.bytes-=this.entries.get(u).size,this.entries.delete(u)}this.entries.set(o,{value:a,size:e}),this.bytes+=e}}};function fr(l,o,a){Y(Number.isSafeInteger(o)&&Number.isSafeInteger(a)&&o>=0&&a>=0&&o+a<=l,"读取范围超出文件边界")}var Xa=new WeakMap;function dr(l){let o={size:l.size,async read(a,e,s){Ee(s),fr(l.size,a,e);let u=await l.slice(a,a+e).arrayBuffer();return Ee(s),new Uint8Array(u)}};return Xa.set(o,l),o}var sn=class{constructor(o,a){this.source=o;this.budgets=a;this.log=[];this.reads=0;this.readBytes=0;this.merged=0;this.inFlight=0;this.peakInFlight=0;this.queue=[];this.active=[];this.scheduled=!1;this.size=o.size,ie(Number.isSafeInteger(this.size)&&this.size<=4294967295&&this.size>0,"文件为空或超过 4 GiB")}async read(o,a,e,s=Math.min(4096,Math.ceil(this.size/4))){if(Ee(e),fr(this.size,o,a),!a)return new Uint8Array;let u=this.budgets.sourceInFlightBytes;if(ie(u>=1,"区间读取预算不足"),a>u){let g=new Uint8Array(a);for(let h=0;h<a;h+=u)g.set(await this.read(o+h,Math.min(a-h,u),e),h);return g}let F=this.last,f=o+a;return F&&o>=F.start&&f<=F.start+F.bytes.length?(this.merged++,F.bytes.subarray(o-F.start,f-F.start)):new Promise((g,h)=>{let b={start:o,end:f,windowBytes:s,signal:e,resolve:g,reject:h,cancel:()=>{h(new ae("aborted","读取已取消"));let P=this.active.find(p=>p.jobs.includes(b));P&&P.jobs.every(p=>{var y;return(y=p.signal)==null?void 0:y.aborted})&&P.controller.abort()}};e==null||e.addEventListener("abort",b.cancel,{once:!0});let _=this.active.find(P=>!P.controller.signal.aborted&&o>=P.start&&f<=P.end);if(_){_.jobs.push(b),this.merged++;return}this.queue.push(b),this.schedule()})}schedule(){this.scheduled||(this.scheduled=!0,queueMicrotask(()=>{this.scheduled=!1,this.drain()}))}drain(){this.queue=this.queue.filter(a=>{var e;return!((e=a.signal)!=null&&e.aborted)}).sort((a,e)=>a.start-e.start);let o=this.budgets.sourceInFlightBytes;for(;this.queue.length&&this.active.length<8;){let a=this.queue[0],e=o-this.inFlight;if(a.end-a.start>e)return;this.queue.shift();let s=a.start,u=[a],F=a.end;for(;this.queue.length;){let g=this.queue[0],h=Math.max(F,g.end);if(g.start-F>128*Ke||h-s>e)break;u.push(this.queue.shift()),F=h,this.merged++}F=Math.min(this.size,s+e,Math.max(F,s+Math.min(a.windowBytes,128*Ke)));let f={start:s,end:F,jobs:u,controller:new AbortController};this.active.push(f),this.fetch(f)}}async fetch(o){var f,g;let{start:a,end:e,jobs:s,controller:u}=o,F=e-a;this.inFlight+=F,this.peakInFlight=Math.max(this.peakInFlight,this.inFlight),this.readBytes+=F,this.reads++,this.log.length===256&&this.log.shift(),this.log.push({offset:a,length:F});try{let h=await this.source.read(a,F,u.signal);if(h.length!==F)throw Error("文件读取不完整");F<=128*Ke&&(this.last={start:a,bytes:h});for(let b of s)(f=b.signal)!=null&&f.aborted||b.resolve(h.subarray(b.start-a,b.end-a))}catch(h){let b=h instanceof ae?h:new ae("source-failed",String(h),h);for(let _ of s)_.reject(b)}finally{for(let h of s)(g=h.signal)==null||g.removeEventListener("abort",h.cancel);this.inFlight-=F,this.active.splice(this.active.indexOf(o),1),this.schedule()}}};var Ja=l=>"ebook/v4/"+encodeURIComponent(l)+"/",et=512*Ke,_r=Ge,Ht=72,Kt=66,$t=67,Fn=49,zt=50,Xt=52,mn=53,In=54,Za=new TextDecoder("utf-8",{ignoreBOM:!0}),jn=new WeakMap;function Pr(l){return jn.get(l)}function Ya(l,o=0,a=l.length){let e=2166136261;for(let s=o;s<a;s++)e=Math.imul(e^l[s],16777619);return e>>>0}function Jt(l,o,a,e=0,s=a.length){let u=2166136261;u=Math.imul(u^o&255,16777619),u=Math.imul(u^o>>>8&255,16777619),u=Math.imul(u^o>>>16&255,16777619),u=Math.imul(u^o>>>24&255,16777619);for(let F=0;F<l.length;F++)u=Math.imul(u^l[F],16777619);u=Math.imul(u^255,16777619);for(let F=e;F<s;F++)u=Math.imul(u^a[F],16777619);return u>>>0}function Zt(l,o,a,e=0,s=a.length){let u=(2216829733^Math.imul(o|0,2654435761))>>>0;for(let F=0;F<l.length;F++)u=Math.imul(u^l[F],2246822519),u^=u>>>15;u=Math.imul(u^255,2246822519),u^=u>>>15;for(let F=e;F<s;F++)u=Math.imul(u^a[F],2246822519),u^=u>>>15;return u=Math.imul(u^s-e^o<<24,3266489917),u^=u>>>16,u>>>0}function gr(l){return Ya(l).toString(36)}function Dr(l,o,a){return o+"-"+Jt(l,o,a).toString(36)+"-"+Zt(l,o,a).toString(36)}function Wt(l,o,a){let e=new Uint8Array(12+a.length);e[0]=Ht,e[1]=Kt,e[2]=$t,e[3]=o;let s=Ie(e);return s.setUint32(4,Jt(l,o,a),!0),s.setUint32(8,Zt(l,o,a),!0),e.set(a,12),e}function Vt(l,o,a,e){let s=Ie(a);return Jt(l,o,a,e,a.length)===s.getUint32(4,!0)&&Zt(l,o,a,e,a.length)===s.getUint32(8,!0)}function br(l){if(!l||typeof l!="object")return!1;let o=l;if(!Array.isArray(o.blocks))return!1;for(let a in o)if(Object.prototype.hasOwnProperty.call(o,a)&&a!=="blocks")return!1;return!0}var qa=/[\\ud800-\\udfff]/;function Qa(l){if(!qa.test(l))return!1;for(let o=0;o<l.length;o++){let a=l.charCodeAt(o);if(a>=55296&&a<=56319){if(o+1>=l.length||l.charCodeAt(o+1)<56320||l.charCodeAt(o+1)>57343)return!0;o++}else if(a>=56320&&a<=57343)return!0}return!1}function hr(l,o){let a=o.blocks,e=a.length,s="";for(let _=0;_<e;_++){let P=a[_];if(!P||typeof P!="object"||typeof P.offset!="number"||!Number.isInteger(P.offset)||P.offset<0||P.offset>4294967295||typeof P.text!="string"||P.headingLevel!==void 0&&(!Number.isInteger(P.headingLevel)||P.headingLevel<1||P.headingLevel>65535))return;for(let p in P)if(Object.prototype.hasOwnProperty.call(P,p)&&p!=="offset"&&p!=="text"&&p!=="headingLevel")return;s+=P.text}if(Qa(s))return;let u=$e.encode(s),F=16+e*14;if(F+u.length>et)return;let f=new Uint8Array(F+u.length);f[0]=Ht,f[1]=Kt,f[2]=$t,f[3]=Xt;let g=Ie(f);g.setUint32(12,e,!0);let h=16,b=jn.get(o);for(let _=0;_<e;_++){let P=a[_],p=b&&b.length===e?b[_]:cn(P.text);g.setUint32(h,P.offset,!0),g.setUint16(h+4,P.headingLevel??0,!0),g.setUint32(h+6,P.text.length,!0),g.setUint32(h+10,p,!0),h+=14}return f.set(u,F),g.setUint32(4,Jt(l,Xt,f,12,f.length),!0),g.setUint32(8,Zt(l,Xt,f,12,f.length),!0),f}function ei(l,o){if(o.length<16||!Vt(l,Xt,o,12))return;let a=Ie(o),e=a.getUint32(12,!0),s=16+e*14;if(s>o.length)return;let u=Za.decode(o.subarray(s)),F=new Array(e),f=new Uint32Array(e),g=16,h=0;for(let _=0;_<e;_++){let P=a.getUint32(g,!0),p=a.getUint16(g+4,!0),y=a.getUint32(g+6,!0);if(f[_]=a.getUint32(g+10,!0),g+=14,h+y>u.length)return;F[_]=p?{offset:P,text:u.slice(h,h+y),headingLevel:p}:{offset:P,text:u.slice(h,h+y)},h+=y}if(h!==u.length)return;let b={blocks:F};return jn.set(b,f),b}function Bn(l,o,a){let e=[],s=[];for(let u=0,F=0;u<a.length;u+=et,F++){let f=a.slice(u,u+et),g=Dr(o,F,f);e.push(g),s.push({key:l+"/"+g,value:f})}return{chunks:e,entries:s}}function pr(l,o){let a=l.txt,e=JSON.stringify([o,l.fileName||"",a==null?void 0:a.encoding,a==null?void 0:a.chapterPatterns,a==null?void 0:a.volumePatterns,a==null?void 0:a.unwrapHardLines]);return l.cacheKey?Ja(l.cacheKey)+un+"/"+gr($e.encode(e))+"/":""}var fn=class{constructor(o,a){this.store=o;this.prefix=a;this.staged=new Map;this.queuedBytes=0;this.writes=Promise.resolve()}get enabled(){return!!this.store&&!!this.prefix}async putBatch(o){if(!o.length||!this.enabled)return;if(!this.store.setMany){for(let s of o)await this.store.set(s.key,s.value);return}let a=[],e=0;for(let s=0;s<o.length;s++){let u=o[s],F=u.value.byteLength;a.length&&e+F>_r&&(await this.store.setMany(a),a=[],e=0),a.push(u),e+=F}a.length&&await this.store.setMany(a)}async readIndexedChunks(o,a,e,s){if(!Array.isArray(e)||!Number.isSafeInteger(s)||s<0||s>128*1024*1024||e.length!==Math.ceil(s/et))return;let u=s,F=[];for(let f=0;f<e.length;f++){let g=e[f];if(typeof g!="string")return;let h=f+1<e.length?et:u-f*et,b=await this.store.get(o+"/"+g);if(!b||b.length!==h||Dr(a,f,b)!==g)return;F.push(b)}return u?Mn(F,u):new Uint8Array(0)}async get(o){if(!this.enabled)return;let a=this.staged.get(o);if(a)return a.value;try{let e=this.prefix+o,s=await this.store.get(e);if(!s||s.length<2)return;if(s.length>=12&&s[0]===Ht&&s[1]===Kt&&s[2]===$t){let h=$e.encode(e),b=s[3];if(b===Xt)return ei(h,s);if(b===Fn)return Vt(h,Fn,s,12)?JSON.parse(ke.decode(s.subarray(12))):void 0;if(b===mn){if(!Vt(h,mn,s,12))return;let{chunks:_,length:P}=JSON.parse(ke.decode(s.subarray(12))),p=await this.readIndexedChunks(e,h,_,P);return p?JSON.parse(ke.decode(p)):void 0}return}let{chunks:u,length:F}=JSON.parse(ke.decode(s));if(!Array.isArray(u)||!Number.isSafeInteger(F)||F<0||F>128*1024*1024||u.length!==Math.ceil(F/et))return;let f=[],g=0;for(let h of u){if(typeof h!="string")return;let b=await this.store.get(e+"/"+h);if(!b||gr(b)!==h)return;g+=b.length,f.push(b)}return g!==F?void 0:JSON.parse(ke.decode(Mn(f,F)))}catch{return}}async getRaw(o){if(this.enabled)try{let a=this.prefix+o,e=await this.store.get(a);if(!e||e.length<12||e[0]!==Ht||e[1]!==Kt||e[2]!==$t)return;let s=$e.encode(a);if(e[3]===zt){if(e.length<16||!Vt(s,zt,e,12))return;let u=Ie(e).getUint32(12,!0);if(16+u>e.length)return;let F=JSON.parse(ke.decode(e.subarray(16,16+u))),f=16+u<e.length?e.subarray(16+u):void 0;return{meta:F,binary:f}}if(e[3]===In){if(!Vt(s,In,e,12))return;let u=JSON.parse(ke.decode(e.subarray(12)));if(!u||typeof u!="object")return;let F=await this.readIndexedChunks(a,s,u.chunks,u.length);return F?{meta:u.meta,binary:F.length?F:void 0}:void 0}}catch{return}}async setRaw(o,a,e){if(await this.flush(),!!this.enabled)try{let s=this.prefix+o,u=$e.encode(s),F=$e.encode(JSON.stringify(a)),f=(e==null?void 0:e.length)??0;if(16+F.length+f<=et){let _=new Uint8Array(16+F.length+f);_[0]=Ht,_[1]=Kt,_[2]=$t,_[3]=zt;let P=Ie(_);P.setUint32(12,F.length,!0),_.set(F,16),e&&f&&_.set(e,16+F.length),P.setUint32(4,Jt(u,zt,_,12,_.length),!0),P.setUint32(8,Zt(u,zt,_,12,_.length),!0),await this.store.set(s,_);return}let{chunks:g,entries:h}=e?Bn(s,u,e):{chunks:[],entries:[]},b=Wt(u,In,$e.encode(JSON.stringify({meta:a,length:f,chunks:g})));if(b.length>et)return;await this.putBatch(h),await this.store.set(s,b)}catch{this.store=void 0}}async stage(o,a,e){if(!this.enabled)return;let s=this.staged.get(o);this.queuedBytes+=e-((s==null?void 0:s.bytes)||0),this.staged.set(o,{value:a,bytes:e}),this.staged.size>=32||this.queuedBytes>=4*1024*1024?await this.flush():this.timer||(this.timer=setTimeout(()=>{this.flush()},500))}flush(){clearTimeout(this.timer),this.timer=void 0;let o=this.staged;return this.staged=new Map,this.queuedBytes=0,o.size&&(this.writes=this.writes.then(async()=>{if(!this.enabled)return;if(!this.store.setMany){for(let[u,F]of o)await this.write(u,F.value);return}let a=[],e=0,s=async()=>{a.length&&(await this.store.setMany(a),a=[],e=0)};for(let[u,F]of o){let f=this.prefix+u,g=$e.encode(f),h;if(u.startsWith("text/")&&br(F.value)&&(h=hr(g,F.value)),!h){let b=$e.encode(JSON.stringify(F.value));if(12+b.length<=et)h=Wt(g,Fn,b);else{let{chunks:_,entries:P}=Bn(f,g,b),p=Wt(g,mn,$e.encode(JSON.stringify({length:b.length,chunks:_})));if(p.length>et)continue;await this.putBatch(P),h=p}}a.length&&e+h.byteLength>_r&&await s(),a.push({key:f,value:h}),e+=h.byteLength}await s()}).catch(()=>{this.store=void 0})),this.writes}async set(o,a){await this.flush();try{await this.write(o,a)}catch{this.store=void 0}}async write(o,a){if(!this.enabled)return;let e=this.prefix+o,s=$e.encode(e);if(o.startsWith("text/")&&br(a)){let h=hr(s,a);if(h){await this.store.set(e,h);return}}let u=$e.encode(JSON.stringify(a));if(12+u.length<=et){await this.store.set(e,Wt(s,Fn,u));return}let{chunks:F,entries:f}=Bn(e,s,u),g=Wt(s,mn,$e.encode(JSON.stringify({length:u.length,chunks:F})));g.length>et||(await this.putBatch(f),await this.store.set(e,g))}};var Yt=l=>({v:1,source:l});var yr=new WeakSet;function dn(l,o){return Yt({...l.source,char:(l.source.char??0)+o})}function Mt(l,o,a){return{...l,text:l.text.slice(o,a),location:o?dn(l.location,o):l.location}}async function*ti(l,o,a){let e=l.adapter.units[o].start,s=0;for await(let u of l.texts(o,a)){let F=Pr(u),f=F&&F.length===u.blocks.length?F:void 0;for(let g=0;g<u.blocks.length;g++){let h=u.blocks[g];Ee(a);let{offset:b,text:_,headingLevel:P}=h,p=e.kind==="page"?{...e,char:s}:{...e,offset:b,char:0},y=Yt(p);(h.continued||u.continued&&g===0)&&yr.add(y),yield{block:{text:_,location:y,type:P?"heading":e.kind==="page"?"text":"paragraph",headingLevel:P},tokens:f?f[g]:void 0},s+=_.length+1}}}function ni(l){let o=[],a=l.length;for(let e=0;e<a;){let s=l.charCodeAt(e);if(Rt(s))e++,o.push(e);else if(Nt(s))e++;else{let u=0;for(;e<a&&u<32;){let F=l.charCodeAt(e);if(Rt(F)||Nt(F))break;if(F>=55296&&F<=56319&&e+1<a){let f=l.charCodeAt(e+1);f>=56320&&f<=57343?e+=2:e+=1}else e+=1;u++}o.push(e)}}return o}var Ln="content/starts/v2";function vr(l,o){return Array.isArray(l)&&l.length>0&&l.every(a=>!!a&&typeof a=="object"&&Number.isInteger(a.unit)&&a.unit>=0&&a.unit<o&&!!a.point&&typeof a.point.kind=="string"&&Number.isInteger(a.block)&&a.block>=0)}async function*_n(l,o,a,e,s){let{units:u,rendition:F}=l.adapter,f=F.layout==="fixed",g=!f&&s===void 0&&l.cache.enabled,h=g?await l.cache.get(Ln):void 0,b=vr(h,u.length)?h:[],_=b[o-1],P=f||_?o:1,p=[],y=0,T=0,E,N=g&&!b.length,S=A=>{var Q;let V=((Q=p[0])==null?void 0:Q.location)??Yt(A),re={page:P++,blocks:p,location:V};return N&&b.push({unit:T,point:V.source,block:E??0}),p=[],y=0,E=void 0,re},w=s??(f?o-1:(_==null?void 0:_.unit)??0),C=s===void 0?u.length:s+1,B=!_;for(let A=w;A<C;A++){Ee(e);let V=u[A],re=f||V.fixed;if(re&&p.length){let fe=S(V.start);if(fe.page>=o&&(yield fe),P>a)return}let Q=0;for await(let fe of ti(l,A,e)){let O=Q++,H=fe.block,he=fe.tokens;if(re){p.push(H);continue}if(!B&&_&&A===_.unit){if(O<_.block)continue;B=!0,O===_.block&&_.point.char&&(H=Mt(H,_.point.char),he=void 0)}let Fe=he??cn(H.text);if(y&&(y>=1e3||Fe<=1e3&&y+Fe>1e3)){let _e=S(V.start);if(_e.page>=o&&(yield _e),P>a)return}if(y+Fe<=1e3){p.length||(T=A,E=O),y+=Fe,p.push(H);continue}let le=ni(H.text),ge=0;for(let _e=0;_e<le.length;){p.length||(T=A,E=O);let Ce=Math.min(1e3-y,le.length-_e);if(y+=Ce,_e+=Ce,_e===le.length)break;p.push(Mt(H,ge,le[_e-1])),ge=le[_e-1];let Se=S(V.start);if(Se.page>=o&&(yield Se),P>a)return}p.length||(T=A,E=O),p.push(ge?Mt(H,ge):H)}if(re){T=A;let fe=S(V.start);if(fe.page>=o&&(yield fe),P>a)return}}if(p.length||P===1){let A=S(u[w].start);A.page>=o&&(yield A)}N&&await l.cache.set(Ln,b)}async function Ar(l,o){if(l.adapter.rendition.layout==="fixed")return l.adapter.units.length;let a=await l.cache.get(Ln);if(vr(a,l.adapter.units.length))return a.length;let e=0;for await(let s of _n(l,1,1/0,o))e=s.page;return e}async function Er(l,o,a){Y(Number.isSafeInteger(o)&&o>=1,"页码无效");for await(let e of _n(l,o,o,a))return e;throw new RangeError("页码超出书籍范围")}async function wr(l,o,a,e,s,u){let F=o.source,f=l.unitFor(F);Y(f>=0&&f<l.adapter.units.length,"位置无效");let g=[];if(!a&&!e)return{location:o,blocks:g};let h=Math.floor((s-1)/2),b=s-1-h,_=S=>_n(l,1,1/0,u,S),P=[],p=0;function y(S,w){if(!a||!w)return;let C=S.blocks.reduce((B,A)=>B+A.text.length,0);for(P.push({blocks:S.blocks,size:C}),p+=C;P.length>w||p-P[0].size>=a;)p-=P.shift().size}function T(S){for(let w=S.length-1;w>=0&&a>0;w--){let C=S[w],B=Math.max(0,C.text.length-a);g.unshift(B?Mt(C,B):C),a-=C.text.length-B}}function E(S){for(let w of S){if(e<=0)break;g.push(w.text.length>e?Mt(w,0,e):w),e-=w.text.length}}let N=!1;for await(let S of _(f)){if(N)E(S.blocks),b--;else{let w=S.blocks.findIndex(({location:re,text:Q})=>{let fe=Te(re.source)-Te(F);return fe>0||fe===0&&(F.char??0)<(re.source.char??0)+Q.length});if(w<0){y(S,h+1);continue}N=!0;let C=S.blocks[w],B=C.location.source,A=Te(B)===Te(F)?Math.max(0,(F.char??0)-(B.char??0)):0,V=Math.max(0,A-a);(V<A||e)&&g.push(Mt(C,V,A+e)),a-=A-V,e-=C.text.length-A,T(S.blocks.slice(0,w)),e>0&&E(S.blocks.slice(w+1))}if(!b||e<=0)break}!N&&P.length&&T(P.pop().blocks);for(let S=f+1;b>0&&e>0&&S<l.adapter.units.length;S++)for await(let w of _(S))if(E(w.blocks),--b===0||e<=0)break;for(let S=f-1;a>0&&h>0;S--){for(;P.length&&a>0&&h>0;)T(P.pop().blocks),h--;if(S<0||!a||!h)break;p=0;for await(let w of _(S))y(w,h)}return{location:o,blocks:g}}async function*Sr(l,o,a,e){let{fromPage:s=1,toPage:u=1/0,limit:F=1/0,signal:f}=a;if(Y(Number.isSafeInteger(s)&&s>=1&&u>=s&&(u===1/0||Number.isSafeInteger(u))&&(F===1/0||Number.isSafeInteger(F)&&F>=0),"搜索范围无效"),!o||!F)return;e&&(o=e(o));let g=new RegExp(o.replace(/[.*+?^${}()|[\\]\\\\]/g,"\\\\$&"),a.caseSensitive?"gu":"giu"),h=!1,b=!0,_=!1,P=!1;for(let w=0;w<o.length;w++){let C=o.charCodeAt(w);C>=55296&&C<=56319?w+1<o.length&&o.charCodeAt(w+1)>=56320&&o.charCodeAt(w+1)<=57343?(b=!1,w++):(h=!0,b=!1):C>=56320&&C<=57343?(h=!0,b=!1):C<128?(C>=65&&C<=90||C>=97&&C<=122)&&(_=!0,(C===83||C===115)&&(P=!0)):Rt(C)||(b=!1)}let p=!!a.caseSensitive&&!h||!a.caseSensitive&&b&&!_,y=!p&&!a.caseSensitive&&b,T=p?o:y?o.toLowerCase():"",E=o.length,N=0,S=[];for await(let w of _n(l,s,u,f))for(let C of w.blocks){Ee(f);let B=C.location.source;(B.kind==="page"||!B.char&&!yr.has(C.location))&&(S=[]);let A;if(S.length===0)A=C.text;else if(S.length===1)A=S[0].text+C.text;else{let O="";for(let H=0;H<S.length;H++)O+=S[H].text;A=O+C.text}S.push({text:C.text,at:C.location,page:w.page});let V=0,re=e?e(A):A,Q;if(p)Q=re;else if(y){let O=re.toLowerCase();O.length===re.length&&(!P||!re.includes("ſ"))&&(Q=O)}if(Q!==void 0){let O=Q.indexOf(T,0);for(;O>=0;){let H=O>24?O-24:0,he=O+E;V=he;let Fe=O,le=S[0];for(let ge=0;ge<S.length;ge++){let _e=S[ge];if(Fe<_e.text.length){le=_e;break}Fe-=_e.text.length}if(yield{page:le.page,location:dn(le.at,Fe),excerpt:A.slice(H,he+24),matchOffset:O-H,matchLength:E},++N>=F)return;O=Q.indexOf(T,he)}}else for(let O of re.matchAll(g)){let H=O.index,he=Math.max(H-24,0),Fe=H+O[0].length;V=Fe;let le=H,ge=S.find(Ce=>le<Ce.text.length?!0:(le-=Ce.text.length,!1)),_e=dn(ge.at,le);if(yield{page:ge.page,location:_e,excerpt:A.slice(he,Fe+24),matchOffset:H-he,matchLength:O[0].length},++N>=F)return}let fe=Math.max(V,A.length-E+1);for(;S.length&&fe>=S[0].text.length;)fe-=S.shift().text.length;if(fe&&S.length){let O=S[0];O.text=O.text.slice(fe),O.at=dn(O.at,fe)}}}function xr(l){let o=new Map,a=new Map;for(let[e,s,u,F]of l){let f=e.charCodeAt(0)*65536;for(let g of u)o.set(f+g.charCodeAt(0),s.charCodeAt(0));for(let g of F)a.set(f+g.charCodeAt(0),s.charCodeAt(0))}return(e,s)=>{let u=e.charCodeAt(s)*65536;return o.get(u+e.charCodeAt(s-1))??a.get(u+e.charCodeAt(s+1))}}function Gr(l,o,a){let e=0,s="";for(let u=0;u<l.length;u++){let F=l.charCodeAt(u),f=(a==null?void 0:a(l,u))??o[F];!f||f===F||(s+=l.slice(e,u)+String.fromCharCode(f),e=u+1)}return e?s+l.slice(e):l}function kr(l){let o=new Uint16Array(65536),a=new Uint16Array(65536),e=new Uint16Array(65536);function s(f){for(;e[f];)f=e[f];return f}function u(f,g){for(let h=0;h<f.length;h+=2){let b=f.charCodeAt(g==="simplified"?h+1:h),_=f.charCodeAt(g==="simplified"?h:h+1);g!=="traditional"&&(o[_]=b),g!=="simplified"&&(a[b]=_);let P=s(b),p=s(_);P!==p&&(e[p]=P)}}u(l.pairs,"both"),u(l.toSimplified,"simplified"),u(l.toTraditional,"traditional");for(let f=13312;f<=40959;f++)e[f]&&(e[f]=s(f));let F={simplified:xr([["乾","乾","康","坤隆卦元綱"]]),traditional:xr([["发","髮","头頭理毛剪染假秀洗脱脫短卷鬓鬢","型丝絲梢髻辫辮际際廊夹夾"],["后","后","皇太王帝母","妃羿稷"],["干","乾","晒曬饼餅晾烘擦吹风風","净淨燥杯旱脆湿濕粮糧洗枯涸坤隆"],["干","干","若无無","涉扰擾预預戈支"],["制","製","复複定订訂印录錄研","作造品药藥衣"],["复","複","重繁","杂雜制製数數印合写寫"],["钟","鐘","分时時秒闹鬧点點警敲","表錶声聲楼樓摆擺"],["表","錶","手钟鐘怀懷腕秒","盘盤带帶"],["面","麵","拉泡煮吃炒汤湯碗","粉包条條饼餅馆館团團"],["松","鬆","轻輕放宽寬蓬","开開弛散软軟"],["历","曆","日月公农農阴陰阳陽","法"],["里","里","公英千百十万萬邻鄰乡鄉","程"],["系","係","关關",""],["系","繫","联聯维維牵牽","紧緊带帶"],["台","颱","","风風"],["只","隻","一两兩三四五六七八九十每",""],["签","簽","","名字订訂证證署收约約"]])};return{fold:f=>Gr(f,e),display(f,g){return Gr(f,g==="simplified"?o:a,F[g])}}}function qt(l){let{width:o,height:a,rgba:e}=l,s=new Uint8Array(54),u=new DataView(s.buffer);s.set([66,77]),u.setUint32(2,s.length+e.length,!0),u.setUint32(10,s.length,!0),u.setUint32(14,40,!0),u.setInt32(18,o,!0),u.setInt32(22,-a,!0),u.setUint16(26,1,!0),u.setUint16(28,32,!0),u.setUint32(34,e.length,!0);for(let F=0;F<e.length;F+=4){let f=e[F];e[F]=e[F+2],e[F+2]=f}return new Blob([s,e],{type:"image/bmp"})}function Cr(l,o=!0){let{width:a,height:e,rgba:s}=l;if(typeof OffscreenCanvas<"u"){let u;try{u=new OffscreenCanvas(a,e);let F=u.getContext("2d",{alpha:!1});if(F)return F.putImageData(new ImageData(s,a,e),0,0),{canvas:u,context:F,width:a,height:e,bytes:a*e*4};u.width=u.height=0}catch{u&&(u.width=u.height=0)}}return{width:a,height:e,bytes:0,fallback:qt(o?l:{width:a,height:e,rgba:s.slice()})}}function Tr(l){l.canvas&&(l.canvas.width=l.canvas.height=0)}function Or(l,o,a){if(l.fallback)return Ee(o),Promise.resolve(l.fallback);let{canvas:e,context:s,width:u,height:F}=l;return!e||!s?Promise.reject(new Error("Staged bitmap missing canvas")):new Promise((f,g)=>{let h=!1,b=()=>{o==null||o.removeEventListener("abort",p),T==null||T(),e.width=e.height=0},_=N=>{h||(h=!0,b(),g(N))},P=N=>{h||(h=!0,b(),f(N))},p=()=>_(new ae("aborted","操作已取消")),y=()=>_(new ae("corrupted","PDF 已关闭")),T=a==null?void 0:a(y);if(o!=null&&o.aborted){p();return}o==null||o.addEventListener("abort",p,{once:!0});let E;try{E=e.convertToBlob({type:"image/png"})}catch(N){E=Promise.reject(N)}E.then(N=>{if(h||o!=null&&o.aborted){e.width=e.height=0;return}P(N)},()=>{if(h||o!=null&&o.aborted){e.width=e.height=0;return}try{let N=s.getImageData(0,0,u,F);P(qt({width:u,height:F,rgba:N.data}))}catch(N){_(N)}})})}async function Rr(l,o=!0){if(typeof OffscreenCanvas<"u"){let{width:a,height:e,rgba:s}=l,u;try{u=new OffscreenCanvas(a,e);let F=u.getContext("2d",{alpha:!1});if(F)return F.putImageData(new ImageData(s,a,e),0,0),await u.convertToBlob({type:"image/png"})}catch{}finally{u&&(u.width=u.height=0)}}return qt(o?l:{width:l.width,height:l.height,rgba:l.rgba.slice()})}function Ir(l,o){return l.kind===o.kind&&(l.kind!=="entry"||o.kind==="entry"&&l.href===o.href)}var Br=new WeakMap,Mr=new WeakSet;function Un(l,o,a){(Number.isNaN(a)||l.offsets.length&&a<l.offsets[l.offsets.length-1])&&(l.monotonic=!1),l.indices.push(o),l.offsets.push(a)}function ri(l){let o=new Map,a=!0,e,s,u;for(let f=0;f<l.length;f++){let g=l[f];o.has(g.id)||o.set(g.id,f);let h=g.start;if(h.kind==="page")h.page!==f+1&&(a=!1),e||(e={indices:[],offsets:[],monotonic:!0}),Un(e,f,h.page);else if(h.kind==="text")a=!1,s||(s={indices:[],offsets:[],monotonic:!0}),Un(s,f,h.offset);else{a=!1,u||(u=new Map);let b=u.get(h.href);b||(b={indices:[],offsets:[],monotonic:!0},u.set(h.href,b)),Un(b,f,h.offset)}}let F={length:l.length,byId:o,allPageLinear:a,pages:e,texts:s,entries:u};return Br.set(l,F),F}function oi(l){let o=Br.get(l);if(o&&o.length===l.length)return o;if(!Mr.has(l)){Mr.add(l);return}return ri(l)}function Nn(l,o){let a=oi(l);if(a)return a.byId.get(o)??-1;for(let e=0;e<l.length;e++)if(l[e].id===o)return e;return-1}var ai=/\\s/,jr="text/v2/",Lr="part/v2/";function ii(l){let o=0,a=!1;for(let e=0;e<l.length;e++){let s=l.charCodeAt(e);s>=11904&&s<=40959||s>=44032&&s<=55215?(o++,a=!1):(s<128?s===32||s>=9&&s<=13:ai.test(l[e]))?a=!1:a||(o++,a=!0)}return o}function si(l){let o=0,a=0;for(let e=0;e<l.length;e++){let s=l[e].text;o+=ii(s),a+=s.length+(e>0?1:0)}return{chars:o,textLen:a}}var bn=class{constructor(o,a,e){this.reader=o;this.adapter=a;this.cache=e;this.done=new Set;this.entryUnits=new Map;this.unitIds=new Set;this.foreground=Promise.resolve();this.totalShards=0;this.revision=0;this.tocVersion=0;this.cachedTocVersion=-1;this.cachedToc=[];this.cachedChapters=[];this.shardsVersion=0;this.cachedShardsVersion=-1;this.cachedShards=[];this.cachedStarts=[];this.cachedTotal=1;this.closed=!1;this.content=new _t(o.budgets.shardCacheBytes),this.resources=new _t(o.budgets.resourceCacheBytes),this.groups=a.units.map((s,u)=>(this.unitIds.add(s.id),s.start.kind==="entry"&&!this.entryUnits.has(s.start.href)&&this.entryUnits.set(s.start.href,u),[{id:s.id,start:s.start,unit:u,kind:s.fixed?"fixed":"flow",linear:s.linear!==!1,chapterStart:!0,breakBefore:!0,pageSpread:s.spread,chars:{value:s.size,exact:!1}}])),this.totalShards=this.groups.length}replaceGroup(o,a){let e=this.groups[o];e.length===a.length&&a.every((s,u)=>e[u]===s)||((this.adapter.hrefPoint||!this.adapter.chapters.length||this.hasTocData(e)||this.hasTocData(a))&&this.tocVersion++,this.totalShards+=a.length-e.length,this.groups[o]=a,this.shardsVersion++)}setShard(o,a,e){let s=this.groups[o],u=s[a];u!==e&&((this.adapter.hrefPoint||!this.adapter.chapters.length&&a===0||u&&this.shardHasTocData(u)||this.shardHasTocData(e))&&this.tocVersion++,!u&&a>=s.length&&(this.totalShards+=a-s.length+1),s[a]=e,this.shardsVersion++)}validUnitShards(o,a){var s;if(!Array.isArray(a)||!a.length)return!1;let e=new Set;for(let u=0;u<a.length;u++){let F=a[u];if(!F||typeof F.id!="string"||!F.id||F.unit!==o||!((s=F.chars)!=null&&s.exact)||!F.start)return!1;let f=this.shardId(o,F.start,u,e);if(F.id!==f)return!1;e.add(F.id)}return!0}async restore(){var a,e;let o=await this.cache.get("index");if((o==null?void 0:o.length)===this.groups.length&&o.every((s,u)=>this.validUnitShards(u,s))){let s=new Set;for(let F=0;F<o.length;F++)for(let f of o[F]){if(s.has(f.id))return;s.add(f.id)}this.groups=o;let u=0;for(let F=0;F<o.length;F++){let f=o[F];u+=f.length,(e=(a=this.adapter).restoreUnit)==null||e.call(a,F,f),this.done.add(F)}this.totalShards=u,this.shardsVersion++,this.tocVersion++,this.changed()}}changed(){this.revision++,this.snapshot=void 0}shardHasTocData(o){var a;if((a=o.headings)!=null&&a.length)return!0;if(o.anchors){for(let e in o.anchors)if(Object.prototype.hasOwnProperty.call(o.anchors,e))return!0}return!1}hasTocData(o){for(let a=0;a<o.length;a++)if(this.shardHasTocData(o[a]))return!0;return!1}get index(){if(this.snapshot)return this.snapshot;let o=this.adapter,a=o.format==="pdf",e,s,u;if(this.cachedShardsVersion===this.shardsVersion)e=this.cachedShards,s=this.cachedStarts,u=this.cachedTotal;else{e=new Array(this.totalShards);let h=0;for(let _=0;_<this.groups.length;_++){let P=this.groups[_];for(let p=0;p<P.length;p++)e[h++]=P[p]}h!==e.length&&(e.length=h);let b=0;if(s=new Array(e.length),a){for(let _=0;_<e.length;_++)s[_]=_+1;u=e.length}else{for(let _=0;_<e.length;_++)s[_]=Math.floor(b/1e3)+1,b+=e[_].chars.value;u=Math.max(1,Math.ceil(b/1e3),s[s.length-1]||1)}this.cachedShards=e,this.cachedStarts=s,this.cachedTotal=u,this.cachedShardsVersion=this.shardsVersion}let F,f;if(this.cachedTocVersion===this.tocVersion)F=this.cachedChapters,f=this.cachedToc;else{F=[],f=[];let h,b=P=>{var E,N,S;let p=(E=o.hrefPoint)==null?void 0:E.call(o,P);if(p)return p;if(P.kind!=="entry")return P;if(!P.fragment)return{...P,offset:0};let y=(N=o.fragmentOffset)==null?void 0:N.call(o,P.href,P.fragment);if(y!==void 0)return{kind:"entry",href:P.href,offset:y};if(!h){h=new Map;for(let w=0;w<e.length;w++){let C=e[w];if(C.start.kind!=="entry"||!C.anchors)continue;let B=h.get(C.start.href);B||(B=new Map,h.set(C.start.href,B));for(let A in C.anchors)Object.prototype.hasOwnProperty.call(C.anchors,A)&&!B.has(A)&&B.set(A,C.anchors[A])}}let T=(S=h.get(P.href))==null?void 0:S.get(P.fragment);if(T!==void 0)return{kind:"entry",href:P.href,offset:T}},_=P=>P.map(p=>({...p,resolved:b(p.target),children:_(p.children)}));if(o.chapters.length)F.push(...o.chapters.map(P=>({...P,resolved:b(P.start)}))),f.push(..._(o.toc));else{let P;for(let p of e)for(let y of p.headings||[]){let T={kind:"text",offset:y.offset},E={id:"h"+y.offset,label:y.title,target:T,resolved:T,children:[]};F.push({title:y.title,depth:y.depth,start:T,resolved:T}),y.depth===1||!P?f.push(E):P.children.push(E),y.depth===1&&(P=E)}if(!F.length&&o.format!=="pdf")for(let p of this.groups){let y=p[0];F.push({title:this.groups.length===1?o.metadata.title:"§ "+(y.unit+1),depth:1,start:y.start,resolved:y.start})}}this.cachedToc=f,this.cachedChapters=F,this.cachedTocVersion=this.tocVersion}let g=this.done.size===this.groups.length;return this.snapshot={engineVersion:un,revision:this.revision,completeness:g?"complete":this.revision?"partial":"skeleton",metadata:o.metadata,rendition:o.rendition,toc:f,chapters:F,shards:e,pages:{total:u,exact:a||g,shardStarts:s},printedPages:o.printedPages},this.snapshot}shardId(o,a,e,s){let u=this.adapter.units[o];if(e===0)return u.id;let F=Te(a),f=u.id.replace(/@\\d+$/,"@"+F),g=this.adapter.units[o+1];return F<Te(u.start)||g!==void 0&&Ir(u.start,g.start)&&F>=Te(g.start)||this.unitIds.has(f)||s!=null&&s.has(f)?f+"-"+o+"-"+e:f}async*scan(o,a){var g,h;Ee(a),Y(!this.closed,"书籍已关闭");let e=this.adapter.units[o],s=0,u=[],F=new Set,f=this.adapter.parts(e,a);try{for await(let b of f){Ee(a);let _=s++,P=this.shardId(o,b.start,_,F);F.add(P);let{chars:p,textLen:y}=si(b.text.blocks),T={id:P,start:b.start,end:b.end,unit:o,kind:b.content.kind==="flow"?"flow":"fixed",linear:e.linear!==!1,chapterStart:s===1||!!((g=b.headings)!=null&&g.length),breakBefore:s===1,pageSpread:e.spread,chars:{value:p,exact:!0},anchors:b.anchors,headings:b.headings,...b.sourceBytes===void 0?{}:{sourceBytes:b.sourceBytes},...b.content.kind==="fixed-page"?{fixedSize:{width:b.content.width,height:b.content.height}}:{}};if(u.push(T),!this.done.has(o)){this.setShard(o,s-1,T);let N=Te(b.end),S=Te(e.start)+(b.sourceBytes??e.size)-N;T.kind==="flow"&&N>Te(b.start)&&S>0&&!((h=this.groups[o][s])!=null&&h.end)&&this.setShard(o,s,{...T,id:this.shardId(o,b.end,s,F),start:b.end,end:void 0,anchors:void 0,headings:void 0,chapterStart:!1,breakBefore:!1,chars:{value:S,exact:!1}}),this.changed()}let E=(y+("html"in b.content?b.content.html.length:0))*2+512;this.content.put(P,b,E),this.cache.enabled&&(await this.cache.stage(jr+P,b.text,y*2),(e.size>256*1024||this.adapter.format==="mobi")&&await this.cache.stage(Lr+P,b,E)),yield{id:P,part:b}}}catch(b){if(!(b instanceof ae)||b.code!=="corrupted"&&b.code!=="budget-exceeded"||this.adapter.format!=="epub")throw b;let _=u.length?u[u.length-1].end:e.start,P={start:_,end:_},p={...P,content:{kind:"flow",span:P,html:"",resources:[],diagnostics:[{severity:"error",code:b.code,message:b.message}]},text:{blocks:[]}},y=this.shardId(o,p.start,s,F);F.add(y),u.push({...this.groups[o][0],id:y,...P,chars:{value:0,exact:!0}}),this.content.put(y,p,512),yield{id:y,part:p}}this.done.has(o)||(this.replaceGroup(o,u),this.done.add(o),this.changed(),this.cache.enabled&&await this.cache.stage("unit/"+o,u,u.length*256))}unitFor(o){if(o.kind==="entry")return this.entryUnits.get(o.href)??-1;if(o.kind==="page")return o.page-1;let a=0,e=this.adapter.units.length;for(;a+1<e;){let s=a+e>>1;Te(this.adapter.units[s].start)<=o.offset?a=s:e=s}return a>0&&this.groups[a][0].start.kind==="text"&&Te(this.groups[a][0].start)>o.offset&&a--,a}locate(o,a,e,s=0){let u=this.foreground.then(async()=>{var g,h,b,_,P,p;Y(o>=0&&o<this.groups.length,"目标超出书籍范围"),Ee(e),(!this.cursor||this.cursor.unit!==o||this.cursor.end>s||(g=this.cursor.signal)!=null&&g.aborted)&&(await((_=(h=this.cursor)==null?void 0:(b=h.iterator).return)==null?void 0:_.call(b)),this.cursor={unit:o,end:-1,iterator:this.scan(o,e)[Symbol.asyncIterator](),signal:e});let F=this.cursor,f;try{for(;;){Ee(e);let y=await F.iterator.next();if(y.done){this.cursor=void 0;break}if(f=y.value,F.end=Te(f.part.end),a(f.part,f.id))return f}}catch(y){throw this.cursor=void 0,await((p=(P=F.iterator).return)==null?void 0:p.call(P)),y}if(!f){let y=this.groups[o],T=y[y.length-1].id,E=this.content.get(T);if(E)return{id:T,part:E}}return Y(f,"分片不存在"),f});return this.foreground=u.then(()=>{},()=>{}),u}async resolve(o,a){var b,_,P,p,y;Ee(a);let e,s,u="v"in o?o:void 0;if("v"in o?(e=o.source,e.kind==="entry"&&e.fragment&&(s=e.fragment,e={kind:"entry",href:e.href,offset:e.offset})):o.kind==="entry"?(e=((_=(b=this.adapter).hrefPoint)==null?void 0:_.call(b,o))||{kind:"entry",href:o.href,offset:0},s=o.fragment):e=o,e.kind==="entry"&&s){let T=(p=(P=this.adapter).fragmentOffset)==null?void 0:p.call(P,e.href,s);T!==void 0&&(e={...e,offset:T},s=void 0)}let F=this.unitFor(e);(F<0||F>=this.groups.length)&&(F=Math.max(0,Math.min(this.groups.length-1,Math.floor(((u==null?void 0:u.progression)||0)*this.groups.length))),e=this.adapter.units[F].start);let f=this.groups[F],g=Te(e),h=f.find(T=>s?T.anchors&&Object.prototype.hasOwnProperty.call(T.anchors,s):T.end&&(T.start.kind==="page"||g>=Te(T.start)&&g<Te(T.end)));if(!h){let T=await this.locate(F,E=>s?!!E.anchors&&Object.prototype.hasOwnProperty.call(E.anchors,s):E.start.kind==="page"||g<Te(E.end),a,s?0:g);h=this.groups[F].find(E=>E.id===T.id)||this.groups[F][0]}return s&&e.kind==="entry"&&(e={...e,offset:((y=h.anchors)==null?void 0:y[s])??Te(h.start)}),{shardId:h.id,locator:{...u,v:1,source:e}}}validCachedText(o,a){if(!Array.isArray(a.blocks))return!1;let e=this.index.shards,s=Nn(e,o),u=s>=0?e[s]:void 0;return!(u!=null&&u.end&&u.start.kind==="text"&&a.blocks.length>0&&(a.blocks[0].offset<Te(u.start)||a.blocks[0].offset>=Te(u.end)))}async part(o,a){Ee(a);let e=this.content.get(o);if(e)return e;let s=await this.cache.get(Lr+o);if(s!=null&&s.content&&s.text&&this.validCachedText(o,s.text))return s;let u=this.index.shards,F=Nn(u,o),f=F>=0?u[F]:void 0;Y(f,"未知分片 "+o);let g=await this.locate(f.unit,(h,b)=>b===o,a,Te(f.start));return Y(g.id===o,"分片已变更"),g.part}async text(o,a){Ee(a);let e=this.content.get(o);if(e)return e.text;let s=await this.cache.get(jr+o);return s&&this.validCachedText(o,s)?s:(await this.part(o,a)).text}async resource(o,a){Ee(a),Y(this.adapter.resource,"该书没有资源");let e=this.resources.get(o);if(e)return e;let s=await this.adapter.resource(o,a);return this.resources.put(o,s,s.bytes.length),s}async textLayer(o,a){Ee(a),Y(this.adapter.layer&&/^p@\\d+$/.test(o),"该分片没有 PDF 文字层");let e="layer/"+o,s=await this.cache.get(e);if(s)return Ee(a),s;let u=await this.adapter.layer(Number(o.slice(2)),a),F=u.runs.reduce((f,g)=>{var h;return f+g.text.length*2+(((h=g.charBoxes)==null?void 0:h.length)||0)*40},128);return await this.cache.stage(e,u,F),u}async restoreUnit(o){var e,s;if(this.done.has(o))return!0;let a=await this.cache.get("unit/"+o);return!a||!this.validUnitShards(o,a)?!1:(this.replaceGroup(o,a),(s=(e=this.adapter).restoreUnit)==null||s.call(e,o,a),this.done.add(o),this.tocVersion++,this.changed(),!0)}async build(o,a){let e=performance.now(),s=this.cache.enabled;for(let u=0;u<this.groups.length;u++)if(Ee(o),!(this.done.has(u)||s&&await this.restoreUnit(u)))for await(let{part:F}of this.scan(u,o)){let f=0,g=F.text.blocks;for(let b=0;b<g.length;b++)f+=g[b].text.length;let h=(f+("html"in F.content?F.content.html.length:0))*2+256;ie(h<=this.reader.budgets.indexBuildBytes,"建索引工作集超过预算"),performance.now()-e>16&&(a==null||a(),await new Promise(b=>setTimeout(b,0)),e=performance.now())}s&&await this.cache.set("index",this.groups),a==null||a()}async*texts(o,a){if(this.done.has(o)||this.cache.enabled&&await this.restoreUnit(o))for(let e of this.groups[o])yield await this.text(e.id,a);else for await(let{part:e}of this.scan(o,a))yield e.text}flushCache(){return this.cache.flush()}metrics(){var a,e;let o=this.reader;return{inFlightBytes:o.inFlight,pdfHeapBytes:((e=(a=this.adapter).heapBytes)==null?void 0:e.call(a))||0,reads:o.reads,bytes:o.readBytes,merged:o.merged,peakInFlight:o.peakInFlight,shardCacheBytes:this.content.bytes,resourceCacheBytes:this.resources.bytes,ranges:o.log.slice()}}close(){var o,a,e,s,u;this.closed||(this.closed=!0,(e=(o=this.cursor)==null?void 0:(a=o.iterator).return)==null||e.call(a),this.cursor=void 0,(u=(s=this.adapter).close)==null||u.call(s))}};var Ye=Uint8Array,It=Uint16Array,ui=Int32Array,Ur=new Ye([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),Nr=new Ye([0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),li=new Ye([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),zr=function(l,o){for(var a=new It(31),e=0;e<31;++e)a[e]=o+=1<<l[e-1];for(var s=new ui(a[30]),e=1;e<30;++e)for(var u=a[e];u<a[e+1];++u)s[u]=u-a[e]<<5|e;return{b:a,r:s}},Wr=zr(Ur,2),Vr=Wr.b,ci=Wr.r;Vr[28]=258,ci[258]=28;var Hr=zr(Nr,0),Fi=Hr.b,es=Hr.r,Vn=new It(32768);for(Oe=0;Oe<32768;++Oe)Dt=(Oe&43690)>>1|(Oe&21845)<<1,Dt=(Dt&52428)>>2|(Dt&13107)<<2,Dt=(Dt&61680)>>4|(Dt&3855)<<4,Vn[Oe]=((Dt&65280)>>8|(Dt&255)<<8)>>1;var Dt,Oe,Qt=(function(l,o,a){for(var e=l.length,s=0,u=new It(o);s<e;++s)l[s]&&++u[l[s]-1];var F=new It(o);for(s=1;s<o;++s)F[s]=F[s-1]+u[s-1]<<1;var f;if(a){f=new It(1<<o);var g=15-o;for(s=0;s<e;++s)if(l[s])for(var h=s<<4|l[s],b=o-l[s],_=F[l[s]-1]++<<b,P=_|(1<<b)-1;_<=P;++_)f[Vn[_]>>g]=h}else for(f=new It(e),s=0;s<e;++s)l[s]&&(f[s]=Vn[F[l[s]-1]++]>>15-l[s]);return f}),en=new Ye(288);for(Oe=0;Oe<144;++Oe)en[Oe]=8;var Oe;for(Oe=144;Oe<256;++Oe)en[Oe]=9;var Oe;for(Oe=256;Oe<280;++Oe)en[Oe]=7;var Oe;for(Oe=280;Oe<288;++Oe)en[Oe]=8;var Oe,Kr=new Ye(32);for(Oe=0;Oe<32;++Oe)Kr[Oe]=5;var Oe;var mi=Qt(en,9,1);var fi=Qt(Kr,5,1),zn=function(l){for(var o=l[0],a=1;a<l.length;++a)l[a]>o&&(o=l[a]);return o},lt=function(l,o,a){var e=o/8|0;return(l[e]|l[e+1]<<8)>>(o&7)&a},Wn=function(l,o){var a=o/8|0;return(l[a]|l[a+1]<<8|l[a+2]<<16)>>(o&7)},di=function(l){return(l+7)/8|0},hn=function(l,o,a){return(o==null||o<0)&&(o=0),(a==null||a>l.length)&&(a=l.length),new Ye(l.subarray(o,a))};var _i=["unexpected EOF","invalid block type","invalid length/literal","invalid distance","stream finished","no stream handler",,"no callback","invalid UTF-8 data","extra field too long","date not in range 1980-2099","filename too long","stream finishing","invalid zip data"],ct=function(l,o,a){var e=new Error(o||_i[l]);if(e.code=l,Error.captureStackTrace&&Error.captureStackTrace(e,ct),!a)throw e;return e},bi=function(l,o,a,e){var s=l.length,u=e?e.length:0;if(!s||o.f&&!o.l)return a||new Ye(0);var F=!a,f=F||o.i!=2,g=o.i;F&&(a=new Ye(s*3));var h=function(R){var K=a.length;if(R>K){var W=new Ye(Math.max(K*2,R));W.set(a),a=W}},b=o.f||0,_=o.p||0,P=o.b||0,p=o.l,y=o.d,T=o.m,E=o.n,N=s*8;do{if(!p){b=lt(l,_,1);var S=lt(l,_+1,3);if(_+=3,S)if(S==1)p=mi,y=fi,T=9,E=5;else if(S==2){var A=lt(l,_,31)+257,V=lt(l,_+10,15)+4,re=A+lt(l,_+5,31)+1;_+=14;for(var Q=new Ye(re),fe=new Ye(19),O=0;O<V;++O)fe[li[O]]=lt(l,_+O*3,7);_+=V*3;for(var H=zn(fe),he=(1<<H)-1,Fe=Qt(fe,H,1),O=0;O<re;){var le=Fe[lt(l,_,he)];_+=le&15;var w=le>>4;if(w<16)Q[O++]=w;else{var ge=0,_e=0;for(w==16?(_e=3+lt(l,_,3),_+=2,ge=Q[O-1]):w==17?(_e=3+lt(l,_,7),_+=3):w==18&&(_e=11+lt(l,_,127),_+=7);_e--;)Q[O++]=ge}}var Ce=Q.subarray(0,A),Se=Q.subarray(A);T=zn(Ce),E=zn(Se),p=Qt(Ce,T,1),y=Qt(Se,E,1)}else ct(1);else{var w=di(_)+4,C=l[w-4]|l[w-3]<<8,B=w+C;if(B>s){g&&ct(0);break}f&&h(P+C),a.set(l.subarray(w,B),P),o.b=P+=C,o.p=_=B*8,o.f=b;continue}if(_>N){g&&ct(0);break}}f&&h(P+131072);for(var U=(1<<T)-1,L=(1<<E)-1,M=_;;M=_){var ge=p[Wn(l,_)&U],j=ge>>4;if(_+=ge&15,_>N){g&&ct(0);break}if(ge||ct(2),j<256)a[P++]=j;else if(j==256){M=_,p=null;break}else{var z=j-254;if(j>264){var O=j-257,X=Ur[O];z=lt(l,_,(1<<X)-1)+Vr[O],_+=X}var te=y[Wn(l,_)&L],ee=te>>4;te||ct(3),_+=te&15;var Se=Fi[ee];if(ee>3){var X=Nr[ee];Se+=Wn(l,_)&(1<<X)-1,_+=X}if(_>N){g&&ct(0);break}f&&h(P+131072);var J=P+z;if(P<Se){var Z=u-Se,I=Math.min(Se,J);for(Z+P<0&&ct(3);P<I;++P)a[P]=e[Z+P]}for(;P<J;++P)a[P]=a[P-Se]}}o.l=p,o.p=M,o.b=P,o.f=b,p&&(b=1,o.m=T,o.d=y,o.n=E)}while(!b);return P!=a.length&&F?hn(a,0,P):a.subarray(0,P)};var hi=new Ye(0);var $r=(function(){function l(o,a){typeof o=="function"&&(a=o,o={}),this.ondata=a;var e=o&&o.dictionary&&o.dictionary.subarray(-32768);this.s={i:0,b:e?e.length:0},this.o=new Ye(32768),this.p=new Ye(0),e&&this.o.set(e)}return l.prototype.e=function(o){if(this.ondata||ct(5),this.d&&ct(4),!this.p.length)this.p=o;else if(o.length){var a=new Ye(this.p.length+o.length);a.set(this.p),a.set(o,this.p.length),this.p=a}},l.prototype.c=function(o){this.s.i=+(this.d=o||!1);var a=this.s.b,e=bi(this.p,this.s,this.o);this.ondata(hn(e,a,this.s.b),this.d),this.o=hn(e,this.s.b-32768),this.s.b=this.o.length,this.p=hn(this.p,this.s.p/8|0),this.s.p&=7},l.prototype.push=function(o,a){this.e(o),this.c(a)},l})();var Pi=typeof TextDecoder<"u"&&new TextDecoder,gi=0;try{Pi.decode(hi,{stream:!0}),gi=1}catch{}function Di(l=ln.inflateWindowBytes){let o=Math.max(1,Math.min(4096,Math.floor(l/1032))),a=new Uint8Array(0),e=0,s=new Uint8Array(0),u=!1,F=!1,f=new $r((g,h)=>{s=g,F=h});return{write(g){Y(e===a.length&&!u,"解压输入未消费"),a=g,e=0},pull(g){for(ie(g>0,"解压窗口不足");!s.length&&!F&&(e<a.length||u);){let b=Math.min(a.length,e+o);f.push(a.subarray(e,b),u&&b===a.length),e=b}let h=s.subarray(0,g);return s=s.subarray(h.length),h},finish(){u=!0},get ended(){return F&&!s.length},dispose(){a=s=new Uint8Array(0)}}}function pi(l,o){let a=new Uint8Array(o),e=l.length,s=0;for(let u=0;u<e;){let F=l[u++];if(F>=1&&F<=8){Y(u+F<=e,"PalmDOC 字面量不完整"),ie(s+F<=o,"PalmDOC 记录超过预算");for(let f=u+F;u<f;)a[s++]=l[u++]}else if(F<128)ie(s<o,"PalmDOC 记录超过预算"),a[s++]=F;else if(F>=192)ie(s+2<=o,"PalmDOC 记录超过预算"),a[s++]=32,a[s++]=F^128;else{Y(u<e,"PalmDOC 引用不完整");let f=F<<8|l[u++],g=f>>3&2047,h=(f&7)+3;Y(g>0&&g<=s,"PalmDOC 引用无效"),ie(s+h<=o,"PalmDOC 记录超过预算");for(let b=0;b<h;b++)a[s]=a[s-g],s++}}return s===o?a:a.slice(0,s)}function yi({huff:l,cdic:o}){let a=Ie(l),e=a.getUint32(8),s=a.getUint32(12);Y(ke.decode(l.subarray(0,4))==="HUFF"&&e+1024<=l.length&&s+256<=l.length,"HUFF 码表无效");let u=new Uint32Array(256);for(let h=0;h<256;h++)u[h]=a.getUint32(e+h*4);let F=new Uint32Array(32),f=new Uint32Array(32);for(let h=0;h<32;h++)F[h]=a.getUint32(s+h*8),f[h]=a.getUint32(s+h*8+4);let g=[];for(let h of o){let b=Ie(h),_=b.getUint32(4),P=b.getUint32(12);Y(ke.decode(h.subarray(0,4))==="CDIC"&&P<=20,"CDIC 码表无效");let p=Math.min(2**P,b.getUint32(8)-g.length);ie(g.length+p<=1048576,"CDIC 词典过大");for(let y=0;y<p;y++){let T=_+b.getUint16(_+y*2),E=b.getUint16(T);Y(T+2+(E&32767)<=h.length,"CDIC 项不完整"),g.push({literal:!!(E&32768),data:h.subarray(T+2,T+2+(E&32767))})}}return{decode(h,b){let _=new Uint8Array(b),P=0,p=0,y=b*16+128;function T(E,N){ie(N<48,"HUFF 递归过深");let S=E.length*8,w=E.length;for(let C=0;C<S;){ie(++p<y,"HUFF 展开次数超限");let B=C>>>3,A=C&7,V=E[B]||0,re=B+1<w?E[B+1]:0,Q=B+2<w?E[B+2]:0,fe=B+3<w?E[B+3]:0,O=B+4<w?E[B+4]:0,H=((V<<24|re<<16|Q<<8|fe)<<A|(A?O>>>8-A:0))>>>0,he=u[H>>>24],Fe=he&31,le=he>>>8;if(Y(Fe>0,"HUFF 码长无效"),!(he&128)){for(;Fe<=32&&H>>>32-Fe<F[Fe-1];)Fe++;Y(Fe<=32,"HUFF 无匹配码字"),le=f[Fe-1]}if(C+=Fe,C>S)break;let ge=g[le-(H>>>32-Fe)];if(Y(ge,"HUFF 词典引用无效"),ge.literal){let _e=ge.data.length;ie(P+_e<=b,"HUFF 记录过大"),_.set(ge.data,P),P+=_e}else T(ge.data,N+1)}}return T(h,0),P===b?_:_.slice(0,P)}}}var Xr={createRawInflate:Di,decompressPalmDoc:pi,createHuffCdicDecoder:yi};function Jr(l,o){if(/^[a-z][a-z0-9+.-]*:|^[/\\\\]|[\\\\\\u0000-\\u001f]/i.test(o))return;let a=l.split("/");a.pop();for(let e of o.split("/"))if(!(!e||e==="."))if(e===".."){if(!a.length)return;a.pop()}else a.push(e);return a.join("/")}function tt(l,o){let a=o.indexOf("#");try{let e=decodeURIComponent(a<0?o:o.slice(0,a)),s=e?Jr(l,e):l;if(s)return{kind:"entry",href:s,...a<0?{}:{fragment:decodeURIComponent(o.slice(a+1))}}}catch{}}var vi="ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";function tn(l,o){let a=l.getUint32(o+4,!0);return ie(a===0,"ZIP64 条目超过 4 GiB"),l.getUint32(o,!0)}var ot=new Uint32Array(256),Zr=new Uint32Array(256),Yr=new Uint32Array(256),qr=new Uint32Array(256),Qr=new Uint32Array(256),eo=new Uint32Array(256),to=new Uint32Array(256),no=new Uint32Array(256);for(let l=0;l<256;l++){let o=l;for(let a=0;a<8;a++)o=o>>>1^(o&1?3988292384:0);ot[l]=o>>>0}for(let l=0;l<256;l++){let o=ot[l]>>>8^ot[ot[l]&255],a=o>>>8^ot[o&255],e=a>>>8^ot[a&255],s=e>>>8^ot[e&255],u=s>>>8^ot[s&255],F=u>>>8^ot[u&255],f=F>>>8^ot[F&255];Zr[l]=o>>>0,Yr[l]=a>>>0,qr[l]=e>>>0,Qr[l]=s>>>0,eo[l]=u>>>0,to[l]=F>>>0,no[l]=f>>>0}function Ai(l,o){let a=l|0,e=o.length,s=0,u=e-7;for(;s<u;){let F=a^(o[s]|o[s+1]<<8|o[s+2]<<16|o[s+3]<<24);a=no[F&255]^to[F>>>8&255]^eo[F>>>16&255]^Qr[F>>>24]^qr[o[s+4]]^Yr[o[s+5]]^Zr[o[s+6]]^ot[o[s+7]],s+=8}for(;s<e;)a=a>>>8^ot[(a^o[s++])&255];return a}var Pn=class{constructor(o,a){this.reader=o;this.codecs=a;this.entries=new Map}async init(o){let a=this.reader;Y(a.size>=22,"ZIP 文件尾缺失");let e=await a.read(a.size-22,22,o),s=Ie(e),u=0;if(s.getUint32(0,!0)!==101010256||s.getUint16(20,!0)!==0){let b=Math.min(a.size,65557);for(e=await a.read(a.size-b,b,o),s=Ie(e),u=b-22;u>=0&&!(s.getUint32(u,!0)===101010256&&u+22+s.getUint16(u+20,!0)===b);u--);Y(u>=0,"ZIP 中央目录缺失")}let F=s.getUint16(u+10,!0),f=s.getUint32(u+12,!0),g=s.getUint32(u+16,!0);if(Y(s.getUint16(u+4,!0)===0&&s.getUint16(u+6,!0)===0,"不支持多卷 ZIP"),F===65535||f===4294967295||g===4294967295){let b=Ie(await a.read(a.size-e.length+u-20,20,o));Y(b.getUint32(0,!0)===117853008,"ZIP64 定位器无效");let _=Ie(await a.read(tn(b,8),56,o));Y(_.getUint32(0,!0)===101075792,"ZIP64 目录无效"),F=tn(_,32),f=tn(_,40),g=tn(_,48)}ie(F<=2e4&&f<=16*Ge,"ZIP 目录超过预算");let h=await a.read(g,f,o);s=Ie(h),u=0;for(let b=0;b<F;b++){Y(u+46<=f&&s.getUint32(u,!0)===33639248,"ZIP 条目头无效");let _=s.getUint16(u+8,!0),P=s.getUint16(u+28,!0),p=u+46+P,y=p+s.getUint16(u+30,!0),T=y+s.getUint16(u+32,!0);Y(T<=f,"ZIP 条目不完整");let E=h.subarray(u+46,p),N=ke.decode(E);!(_&2048)&&N.includes("�")&&(N=Array.from(E,w=>w<128?String.fromCharCode(w):vi[w-128]).join(""));let S={name:N,size:s.getUint32(u+24,!0),compressed:s.getUint32(u+20,!0),offset:s.getUint32(u+42,!0),method:s.getUint16(u+10,!0),flags:_,crc:s.getUint32(u+16,!0)};for(let w=p;w+4<=y;){let C=s.getUint16(w,!0),B=s.getUint16(w+2,!0);if(w+=4,Y(w+B<=y,"ZIP 扩展字段不完整"),C===1){let A=w;for(let V of["size","compressed","offset"])S[V]===4294967295&&(Y(A+8<=w+B,"ZIP64 尺寸缺失"),S[V]=tn(s,A),A+=8)}else C===28789&&B>=5&&(S.name=ke.decode(h.subarray(w+5,w+B)));w+=B}Jr("",S.name)===S.name&&this.entries.set(S.name,S),u=T}return this}async*stream(o,a){let e=this.entries.get(o);if(Y(e,"ZIP 缺少条目 "+o),e.flags&1)throw new ae("drm","ZIP 条目已加密");Y(e.method===0||e.method===8,"不支持的 ZIP 压缩方式"),ie(e.size<=192*Ge&&e.size<=Math.max(Ge,e.compressed*1100),"ZIP 条目解压超限");let s=Ie(await this.reader.read(e.offset,30,a));Y(s.getUint32(0,!0)===67324752,"ZIP 本地文件头无效");let u=e.offset+30+s.getUint16(26,!0)+s.getUint16(28,!0),F=u+e.compressed,f=this.reader.budgets.inflateWindowBytes,g=Math.min(32*Ke,f);ie(g>=1,"解压窗口不足");let h=e.method===8?this.codecs.createRawInflate(f):void 0,b=0,_=-1,P=p=>(Ee(a),b+=p.length,Y(b<=e.size,"ZIP 声明尺寸错误"),_=Ai(_,p),p);try{for(;u<F;){Ee(a);let p=await this.reader.read(u,Math.min(g,F-u),a);if(u+=p.length,!h){yield P(p);continue}h.write(p);for(let y=h.pull(g);y.length;y=h.pull(g))yield P(y)}if(h)for(h.finish();!h.ended;){let p=h.pull(g);p.length?yield P(p):Y(h.ended,"ZIP 数据流不完整")}Y(b===e.size&&~_>>>0===e.crc,"ZIP 条目校验失败")}finally{h==null||h.dispose()}}async bytes(o,a,e){let s=this.entries.get(o);Y(s,"找不到书内资源 "+o),ie(s.size<=a&&s.compressed<=a,"条目超过读取预算 "+o);let u,F=0;for await(let f of this.stream(o,e))u??=new Uint8Array(s.size),u.set(f,F),F+=f.length;return u??new Uint8Array}};var gn=class{constructor(o){this.reader=o;this.offsets=[]}async init(o){let a=await this.reader.read(0,78,o);Y(ke.decode(a.subarray(60,68))==="BOOKMOBI","PDB 类型错误");let e=Ie(a).getUint16(76),s=Ie(await this.reader.read(78,e*8,o));Y(e>1,"MOBI 缺少记录");for(let u=0;u<e;u++){let F=s.getUint32(u*8);Y(F>=78+e*8&&F<=this.reader.size&&(!u||F>=this.offsets[u-1]),"PDB 记录范围不正确"),this.offsets.push(F)}return this.offsets.push(this.reader.size),this}record(o,a,e,s){Y(Number.isInteger(o)&&o>=0&&o+1<this.offsets.length,"PDB 记录号无效");let u=this.offsets[o],F=this.offsets[o+1]-u;if(ie(F<=a,"PDB 记录超出预算"),s===void 0)return this.reader.read(u,F,e);let f=this.offsets[s+1]??u;return this.reader.read(u,F,e,Math.min(64*Ke,f-u))}};async function Dn(l,o){let a=await l(o),e=Ie(a),s=e.getUint32(4),u=e.getUint32(24);Y(ke.decode(a.subarray(0,4))==="INDX"&&ke.decode(a.subarray(s,s+4))==="TAGX","KF8 索引头错误");let F=s+e.getUint32(s+4),f=e.getUint32(s+8);Y(F<=a.length&&f<=64,"KF8 标签表错误");let g=[];for(let y=0;y<u;y++){let T=await l(o+y+1),E=Ie(T),N=E.getUint32(20),S=E.getUint32(24);ie(S+g.length<=1e5,"KF8 索引项过多");for(let w=0;w<S;w++){let Q=function(){let H=0;for(let he=0;he<5;he++){Y(V<T.length,"KF8 整数不完整");let Fe=T[V++];if(H=H*128+(Fe&127),Fe&128)return H}throw new Error("KF8 整数溢出")};var p=Q;let C=E.getUint16(N+4+w*2),B=ke.decode(T.subarray(C+1,C+1+T[C])),A=C+1+T[C],V=A+f,re=0,fe=[];for(let H=s+12;H+4<=F;H+=4){let[he,Fe,le,ge]=a.subarray(H,H+4);if(ge){re++;continue}if(!le)continue;let _e=T[A+re]&le,Ce=le&-le,Se=_e===le&&le!==Ce;fe.push({id:he,count:Se?0:_e/Ce*Fe,bytes:Se?Q():0})}let O=Object.create(null);for(let H of fe){let he=[],Fe=V+H.bytes;for(let le=0;le<H.count||V<Fe;le++)he.push(Q());O[H.id]=he}g.push({name:B,tags:O})}}let h=new Map,b=e.getUint32(28)===1252?"windows-1252":"utf-8",_=new TextDecoder(b),P=e.getUint32(52);ie(P<=256,"CNCX 字符串表过大");for(let y=0;y<P;y++){let T=await l(o+u+1+y);for(let E=0;E<T.length;){let N=y*65536+E,S=0,w=!1;for(let C=0;C<5&&E<T.length;C++){let B=T[E++];if(S=S*128+(B&127),B&128){w=!0;break}}if(!w&&!S&&E===T.length)break;Y(w&&E+S<=T.length,"CNCX 字符串不完整"),h.set(N,_.decode(T.subarray(E,E+S))),E+=S}}return{rows:g,labels:h}}var pn=l=>l.replace(/&(#x[\\da-f]+|#\\d+|amp|lt|gt|quot|apos|nbsp);/gi,(o,a)=>{if(a[0]==="#"){let e=a[1].toLowerCase()==="x"?parseInt(a.slice(2),16):Number(a.slice(1));return e>0&&e<=1114111&&!(e>=55296&&e<=57343)?String.fromCodePoint(e):"�"}return{amp:"&",lt:"<",gt:">",quot:\'"\',apos:"\'",nbsp:" "}[a]||o}),Ei=new Set("img image br hr meta link input area col source wbr mbp:pagebreak".split(" ")),pt=class{constructor(o=0,a=u=>$e.encode(u).length,e=!0,s=!1){this.offset=o;this.byteLength=a;this.htmlVoids=e;this.captureRawText=s;this.rest=""}*write(o,a=!1){this.rest+=o;let e=0;for(;e<this.rest.length;){let s=this.rest,u=e,F,f="text",g=!1,h="",b=!1,_=Object.create(null);if(s[u]!=="<"){let y=s.indexOf("<",u);if(F=y<0?s.length:y,F-u>2048){F=u+2048,s.charCodeAt(F-1)>=55296&&s.charCodeAt(F-1)<=56319&&F--;let T=s.lastIndexOf("&",F-1);if(T>u&&F-T<16){let E=s.indexOf(";",T);(E>=F||E<0&&!a&&y<0)&&(F=T)}}else if(!a&&y<0)break}else if(s.startsWith("<!--",u)||s.startsWith("<![CDATA[",u)){let y=s.startsWith("<!--",u),T=y?"-->":"]]>",E=s.indexOf(T,u+4);if(E<0&&!a)break;F=E<0?s.length:E+3,g=y}else{let y="",T=u+1;for(;T<s.length;T++){let S=s[T];if(y)S===y&&(y="");else if(S===\'"\'||S==="\'")y=S;else if(S===">")break}if(T===s.length&&!a)break;F=Math.min(T+1,s.length);let E=s.slice(u+1,T),N=/^(\\/?)\\s*([a-zA-Z][\\w:.-]*)/.exec(E);if(N){h=N[2].toLowerCase(),f=N[1]?"end":"start",b=/\\/\\s*$/.test(E)||this.htmlVoids&&Ei.has(h);let S=/([^\\s=/>]+)(?:\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+)))?/g;S.lastIndex=N[0].length;let w;for(;w=S.exec(E);)_[w[1].toLowerCase()]=pn(w[2]??w[3]??w[4]??"")}else g=/^[!?]/.test(E)}let P=s.slice(u,F),p=this.offset;this.offset+=this.byteLength(P),e=F,g||(yield{kind:f,name:h,attrs:_,value:f==="text"?P.startsWith("<![CDATA[")?P.slice(9,-3):pn(P):"",rawText:this.captureRawText&&f==="text"?P:void 0,offset:p,end:this.offset,empty:b})}this.rest=this.rest.slice(e),ie(this.rest.length<=256*1024,"标记长度超过预算")}};function Hn(l){let o={name:"",attrs:{},children:[],value:""},a=[o];for(let e of new pt(0,void 0,!1).write(l,!0)){let s=a[a.length-1];if(e.kind==="text")s.value+=e.value;else if(e.kind==="start"){let u={name:e.name.split(":").pop(),attrs:e.attrs,children:[],value:""};s.children.push(u),e.empty||a.push(u),ie(a.length<=128,"XML 嵌套过深")}else{let u=e.name.split(":").pop();for(let F=a.length-1;F>0;F--)if(a[F].name===u){a.length=F;break}}}return o}function Be(l,o){let a=[];function e(s){s.name===o&&a.push(s),s.children.forEach(e)}return e(l),a}var bt=l=>l?(l.value+l.children.map(bt).join("")).trim():"";function Kn(l){return(l==null?void 0:l.kind)==="start"&&l.name==="p"&&!l.empty&&Object.keys(l.attrs).every(o=>o==="class")}function ro(l,o,a,e){var b;let s=((b=a[0])==null?void 0:b.kind)==="text"&&/^[\\t\\n\\r ]*$/.test(a[0].value)?1:0,u=a[s],F=a[s+1],f=a[s+2],g=a[s+3];if(!Kn(u)||u.attrs.class!==l.attrs.class||(F==null?void 0:F.kind)!=="start"||F.name!=="a"||F.empty||Object.keys(F.attrs).length!==1||!/^p\\d+$/.test(F.attrs.id)||e.has(F.attrs.id)||(f==null?void 0:f.kind)!=="end"||f.name!=="a"||(g==null?void 0:g.kind)!=="text")return;let h=o.trim();if(!(h.length<40)&&(/[a-zA-Z,-]$/.test(h)&&/^[a-z]/.test(g.value)||/\\b(?:of|and)$/i.test(h)&&/^[A-Z]/.test(g.value)))return{paragraph:u,skip:s+1,space:!/[-\\s]$/.test(o)}}var oo=new Set("p h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd table thead tbody tfoot tr th td pre figure figcaption hr aside div section".split(" ")),wi=new Set("a em strong i b u s sub sup small code br ruby rt rp img span col colgroup".split(" ")),ao=new Set("svg g path rect circle ellipse line polyline polygon text tspan image math mrow mi mn mo mtext msqrt mfrac msup msub msubsup mtable mtr mtd munderover mover munder".split(" ")),io=new Set("head script style iframe frame object embed form input button textarea select audio video foreignobject template noscript".split(" ")),Si=/^(?:position|(?:min-|max-)?(?:width|height)|top|right|bottom|left|display|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|color|background(?:-color|-image|-size|-position|-repeat)?|font(?:-family|-size|-weight|-style)?|src|line-height|letter-spacing|text-align|text-indent|white-space|writing-mode|direction|vertical-align|transform(?:-origin)?|opacity|overflow|z-index|border(?:-[a-z]+)?)$/;function so(l,o,a,e){let s=[];for(let u of l.replace(/\\/\\*[\\s\\S]*?\\*\\//g,"").matchAll(/([^{}]+)\\{([^{}]*)\\}/g)){let F=u[1].trim();if(F!=="@font-face"&&!/^[\\w.#,\\s>:+*~-]+$/.test(F))continue;let f=[];for(let g of u[2].split(";")){let h=g.indexOf(":"),b=g.slice(0,h).trim().toLowerCase(),_=g.slice(h+1).trim();if(!Si.test(b)||/[\\\\@<>{}\\u0000-\\u001f]|(?:expression|image-set|var|attr|image|paint)\\s*\\(/i.test(_))continue;let P=!0;_=_.replace(/url\\(\\s*([\'"]?)([^()\'"]+)\\1\\s*\\)/gi,(p,y,T)=>{let E=tt(o,T.trim()),N=E&&a(E.href);return N?(e.set(N.id,N),\'url("hb-res://\'+encodeURIComponent(N.id)+\'")\'):(P=!1,"")}),P&&!/url\\s*\\(/i.test(_.replace(/url\\("hb-res:\\/\\/[^"]+"\\)/g,""))&&f.push(b+":"+_)}f.length&&s.push(F+"{"+f.join(";")+"}")}return s.join(`\n`)}function uo(l,o,a,e){let s=l.rawText,u=s.startsWith("<![CDATA["),F=u?s.slice(9,-3):s,f=l.offset+(u?9:0),g=-1,h=0;for(let _=0;_<F.length&&f<a;){let P=F.codePointAt(_),p=!u&&P===38&&/^&(?:#\\d+|#x[\\da-f]+|amp|lt|gt|quot|apos|nbsp);/i.exec(F.slice(_,_+32)),y=p?p[0].length:P>65535?2:1;f>=o&&(g===-1&&(g=_),h=_+y),f+=p||e?y:P<128?1:P<2048?2:P<65536?3:4,_+=y}let b=g<0?"":F.slice(g,h);return u?b:pn(b)}async function*yn(l){let{unit:o,base:a,resource:e,fixed:s}=l,u=l.textWindow,F=new TextDecoder(l.encoding||"utf-8",{ignoreBOM:!0}),f=l.start??Te(o.start),g=new pt(f,l.byteLength,!0,!!u),h=U=>o.start.kind==="entry"?{kind:"entry",href:o.start.href,offset:U}:{kind:"text",offset:U},b=[],_=[],P="",p=f,y=f,T=0,E=!1,N=!1,S=[],w=new Map,C=Object.create(null),B=[],A=!1,V=l.lang,re=l.dir,Q=(U,L)=>" "+U+\'="\'+Et(L)+\'"\';function fe(){let U=P+b.slice().reverse().map(z=>"</"+z.name+">").join(""),L=s?{kind:"fixed-html",html:U,css:s.styles.map(z=>so(z.css,z.base,e,w)).join(`\n`),viewport:{width:s.width,height:s.height},resources:Array.from(w.values()),diagnostics:B}:{kind:"flow",span:{start:h(p),end:h(y)},html:U,lang:V,dir:re,resources:Array.from(w.values()),diagnostics:B},M={start:h(p),end:h(y),content:L,text:{blocks:S.filter(z=>z.text.trim()),...A&&S[0].text.trim()&&{continued:!0}},anchors:C},j=S[S.length-1];A=!1,S=[],w=new Map,C=Object.create(null),B=[];for(let z of b)!s&&z.name==="p"&&!z.open.includes(" data-hb-continued")&&(z.open=z.open.replace("<p",\'<p data-hb-continued=""\')),z.open=z.open.replace(/ data-hb-id="[^"]*"/,""),z.block!==void 0&&(z.continued||=z.name==="p"&&(j==null?void 0:j.offset)===z.block&&!!j.text.trim(),z.block=y,z.open=z.open.replace(/data-hb-o="\\d+"/,\'data-hb-o="\'+y+\'"\'));return P=b.map(z=>z.open).join(""),T=0,p=y,E=!1,N=!0,M}let O;function*H(U,L=!1){var ee,J,Z;if(_.length){if(l.epubChapters&&_.length===1&&_[0]==="head"&&U.name==="meta"&&U.attrs.name==="generator"&&/^pdftohtml\\b/i.test(U.attrs.content)&&!O){O=new Set;for(let{start:I}of l.epubChapters)I.kind==="entry"&&I.href===a&&I.fragment&&O.add(I.fragment)}U.kind==="end"&&U.name===_[_.length-1]?_.pop():U.kind==="start"&&io.has(U.name)&&!U.empty&&_.push(U.name),ie(_.length<128,"HTML 嵌套过深"),y=U.end;return}if(U.kind==="start"&&io.has(U.name)){U.empty||_.push(U.name),y=U.end;return}if(!s&&E&&(T>=12e3||P.length>=48e3||U.name==="mbp:pagebreak")&&(y=U.offset,yield fe()),y=U.end,U.kind==="text"){if(!U.value)return;P+=Et(U.value),T+=U.value.length,E=!0;let I=b.slice().reverse().find(W=>W.block!==void 0),R=(I==null?void 0:I.block)??p,K=S[S.length-1];!K&&(I!=null&&I.continued)&&(A=!0),(K==null?void 0:K.offset)===R?K.text+=U.value:S.push({offset:R,text:U.value,headingLevel:I&&/^h[1-6]$/.test(I.name)?Number(I.name[1]):void 0});return}U.kind==="start"&&(U.name==="html"||U.name==="body")&&(V=U.attrs.lang||U.attrs["xml:lang"]||V,/^(rtl|ltr)$/.test(U.attrs.dir)&&(re=U.attrs.dir));let M=U.name;if(M==="mbp:pagebreak"&&(M="hr"),M==="a"&&b.some(I=>I.name==="svg")&&(M="g"),!oo.has(M)&&!wi.has(M)&&!ao.has(M)&&!(M==="title"&&b.some(I=>I.name==="svg")))return;if(U.kind==="end"){let I=b.length-1;for(;I>=0&&b[I].name!==M;)I--;if(I>=0)for(;b.length>I;)P+="</"+b.pop().name+">";return}let j=U.attrs,z=[],X=oo.has(M)||L?U.offset:void 0;if(L&&S.push({offset:U.offset,text:"",continued:!0}),X!==void 0&&z.push(Q("data-hb-o",String(X))),j.id||j.name&&M==="a"){let I=j.id||j.name;C[I]=U.offset,z.push(Q("data-hb-id",I))}for(let I of["lang","dir","alt","colspan","rowspan"])j[I]&&z.push(Q(I,j[I]));if(M==="img"||M==="image"||M==="svg")for(let I of["aria-label","title"])j[I]&&z.push(Q(I,j[I]));if(j["xml:lang"]&&!j.lang&&z.push(Q("lang",j["xml:lang"])),/^(center|right)$/.test(j.align||"")&&z.push(Q("data-hb-align",j.align)),/^(footnote|noteref|pagebreak)$/.test(j["epub:type"]||"")&&z.push(Q("data-hb-role",j["epub:type"])),U.name==="a"){let I=j.href||j["xlink:href"],R=j.filepos&&/^\\d+$/.test(j.filepos)&&((ee=l.link)==null?void 0:ee.call(l,"filepos:"+j.filepos));if(R)z.push(Q("data-hb-href",R.href));else if(I&&/^(https?:\\/\\/|mailto:)/i.test(I)&&!/[\\u0000-\\u001f]/.test(I))z.push(Q("data-hb-ext",I));else if(I){let K=((J=l.link)==null?void 0:J.call(l,I))||tt(a,I);K&&z.push(Q("data-hb-href",K.href+(K.fragment?"#"+K.fragment:"")))}}if(M==="img"||M==="image"){let I=j.src||j["xlink:href"]||j.href||(j.recindex?"resource-"+Number(j.recindex):""),R=/^kindle:embed:[\\da-v]+/i.exec(I),K=R?"resource-"+parseInt(R[0].slice(13),32):(Z=tt(a,I))==null?void 0:Z.href,W=K?e(K):void 0;W?(z.push(Q("data-hb-res",W.id)),w.set(W.id,W)):B.push({severity:"warning",code:"missing-image",message:"图片缺失或地址不可用",target:I});for(let[G,k]of[["width","data-hb-w"],["height","data-hb-h"]])/^\\d+$/.test(j[G])&&z.push(Q(k,j[G]))}if(ao.has(M))for(let I of["viewbox","d","x","y","x1","x2","y1","y2","cx","cy","r","rx","ry","width","height","points","fill","stroke","stroke-width","transform"])j[I]&&/^[\\w\\s.,#%()+-]+$/.test(j[I])&&!/url/i.test(j[I])&&z.push(Q(I==="viewbox"?"viewBox":I,j[I]));if(s&&(j.class&&z.push(Q("class",j.class)),j.id&&z.push(Q("id",j.id)),j.style)){let I=so("x{"+j.style+"}",a,e,w);I&&z.push(Q("style",I.slice(2,-1)))}let te="<"+M+z.join("")+">";P+=te,E=!0,U.empty?["img","br","hr","col"].includes(M)||(P+="</"+M+">"):(b.push({name:M,open:te,block:X,continued:L}),ie(b.length<=128,"HTML 嵌套过深"))}let he=[],Fe;function*le(U){for(U&&he.push(U);he.length&&(!U||he.length>=6);){let L=he.shift();if(L.kind==="end"&&L.name==="p"&&Fe){let M=S[S.length-1],j=(M==null?void 0:M.offset)===Fe.offset&&ro(Fe,M.text,he,O);if(j){j.space&&(P+=" ",M.text+=" ",T++),he.splice(0,j.skip),Fe=void 0,yield*H({...j.paragraph,name:"span"},!0);continue}}L.kind!=="text"&&(Fe=!b.length&&!_.length&&/^(en|eng)(?:[-_]|$)/i.test(V||"")&&Kn(L)?L:void 0),yield*H(L)}}let ge=!u;function _e(){ge||!u||(y=u.start,fe(),N=!1,ge=!0)}function*Ce(U){if(!u){O?yield*le(U):yield*H(U);return}if(U.offset<u.start){let L=U.kind==="text"&&U.end>u.start,M=L?{...U,end:u.start,value:uo(U,U.offset,u.start,l.encoding==="windows-1252")}:U;for(let j of H(M));if(!L)return}_e(),!(U.offset>=u.end)&&(U.kind==="text"&&(U.offset<u.start||U.end>u.end)&&(U={...U,value:uo(U,u.start,u.end,l.encoding==="windows-1252")}),yield*H(U))}let Se=!0;e:for await(let U of l.input){Ee(l.signal);for(let L of g.write(F.decode(U,{stream:!0})))if(yield*Ce(L),u&&L.end>=u.end){Se=!1;break e}s&&ie(P.length<=4*1024*1024,"固定版式页面超过预算")}if(Se)for(let U of g.write(F.decode(),!0))yield*Ce(U);O&&(yield*le()),_e(),u&&(y=u.end),(E||!N)&&(yield fe())}function xi(l,o){let a=new Set("svg g path defs symbol use rect circle ellipse line polyline polygon text tspan title desc lineargradient radialgradient stop clippath".split(" ")),e={lineargradient:"linearGradient",radialgradient:"radialGradient",clippath:"clipPath",viewbox:"viewBox",preserveaspectratio:"preserveAspectRatio",gradientunits:"gradientUnits",gradienttransform:"gradientTransform"},s=new Set("id viewbox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin opacity transform preserveaspectratio gradientunits gradienttransform offset stop-color stop-opacity clip-path href xlink:href".split(" ")),u=[],F="",f=0,g=300,h=150,b=!1;for(let _ of new pt(0,void 0,!1).write(ke.decode(l),!0)){if(f){_.kind==="start"&&!_.empty&&f++,_.kind==="end"&&f--;continue}if(_.kind==="text"){u.length&&(F+=Et(_.value));continue}if(!a.has(_.name)){_.kind==="start"&&!_.empty&&(f=1);continue}let P=e[_.name]||_.name;if(_.kind==="end"){let p=u.lastIndexOf(P);if(p>=0)for(;u.length>p;)F+="</"+u.pop()+">";continue}if(!b){if(P!=="svg")continue;b=!0;let p=(_.attrs.viewbox||"").split(/[ ,]+/).map(Number);g=parseFloat(_.attrs.width)||p[2]||300,h=parseFloat(_.attrs.height)||p[3]||150,ie(g>0&&h>0&&g*h<=o,"SVG 超过解码像素上限")}if(!(!u.length&&P!=="svg")){F+="<"+P+(P==="svg"?\' xmlns="http://www.w3.org/2000/svg"\':"");for(let[p,y]of Object.entries(_.attrs))!s.has(p)||/[\\\\<>]/.test(y)||(p==="href"||p==="xlink:href")&&!/^#[\\w.-]+$/.test(y)||/url\\s*\\(/i.test(y)&&!/^url\\(#[\\w.-]+\\)$/.test(y)||(F+=" "+(p==="xlink:href"?"href":e[p]||p)+\'="\'+Et(y)+\'"\');F+=">",_.empty?F+="</"+P+">":(u.push(P),ie(u.length<128,"SVG 嵌套过深"))}}for(;u.length;)F+="</"+u.pop()+">";return{bytes:$e.encode(F),mediaType:"image/svg+xml",width:g,height:h}}function vn(l,o,a){let e=Ie(l),s=0,u=0;if(o==="image/svg+xml")return xi(l,a);if(l.length>=26&&e.getUint16(0)===16973)o="image/bmp",s=e.getInt32(18,!0),u=Math.abs(e.getInt32(22,!0));else if(l.length>=24&&e.getUint32(0)===2303741511)o="image/png",s=e.getUint32(16),u=e.getUint32(20);else if(l.length>=10&&e.getUint16(0)===18249)o="image/gif",s=e.getUint16(6,!0),u=e.getUint16(8,!0);else if(l.length>=4&&e.getUint16(0)===65496){o="image/jpeg";let F=2;for(;F+8<l.length&&l[F]===255;){let f=l[++F];if(F++,f===255||f===216){F--;continue}if(f===218||f===217)break;if(f>=192&&f<=207&&![196,200,204].includes(f)){u=e.getUint16(F+3),s=e.getUint16(F+5);break}let g=e.getUint16(F);if(g<2)break;F+=g}}else if(l.length>=30&&e.getUint32(8)===1464156752){o="image/webp";let F=e.getUint32(12);if(F===1448097880&&(s=1+(e.getUint32(24,!0)&16777215),u=1+(l[27]|l[28]<<8|l[29]<<16)),F===1448097824&&(s=e.getUint16(26,!0)&16383,u=e.getUint16(28,!0)&16383),F===1448097868){let f=e.getUint32(21,!0);s=1+(f&16383),u=1+(f>>>14&16383)}}return o.startsWith("image/")&&o!=="image/svg+xml"&&ie(s>0&&u>0&&s*u<=a,"图片尺寸未知或超过解码像素上限"),{bytes:l,mediaType:o,...s?{width:s,height:u}:{}}}function lo(l,o,a){let e=0;function s(u){let F=[];for(let f of u.children.filter(g=>g.name===(a?"navpoint":"li"))){let g=a?f.children.find(P=>P.name==="content"):f.children.find(P=>P.name==="a"),h=s(a?f:f.children.find(P=>P.name==="ol")||{...f,children:[]}),b=g&&tt(o,a?g.attrs.src||"":g.attrs.href||""),_=bt(a?f.children.find(P=>P.name==="navlabel"):g||f.children.find(P=>P.name==="span"));(b||h.length)&&F.push({id:"nav-"+e++,label:_,target:b||h[0].target,children:h})}return F}return s(l)}async function co(l,o,a){var Se,U,L,M,j,z,X,te,ee,J,Z,I,R,K,W;let e=async(G,k)=>Hn(ke.decode(await l.bytes(G,4*Ge,k))),s=await e("META-INF/container.xml",a),u=(Se=Be(s,"rootfile")[0])==null?void 0:Se.attrs["full-path"];Y(u,"EPUB 缺少包描述");let F=await e(u,a),f=Be(F,"metadata")[0]||F,g=G=>Be(f,G).map(bt).filter(Boolean),h=Be(f,"meta"),b=G=>bt(h.find(k=>k.attrs.property===G)),_=((U=Be(F,"manifest")[0])==null?void 0:U.children.filter(G=>G.name==="item").map(G=>{var k;return{id:G.attrs.id,path:((k=tt(u,G.attrs.href))==null?void 0:k.href)||"",type:G.attrs["media-type"]||"",properties:(G.attrs.properties||"").split(/\\s+/)}}))||[],P=new Map(_.map(G=>[G.id,G])),p=new Map(_.map(G=>[G.path,G])),y=(L=h.find(G=>G.attrs.name==="cover"))==null?void 0:L.attrs.content,T=_.find(G=>G.properties.includes("cover-image"))||P.get(y||""),E=Be(f,"identifier"),N=(M=Be(F,"package")[0])==null?void 0:M.attrs["unique-identifier"],S=bt(E.find(G=>G.attrs.id===N)||E[0]),w=new Map;if(l.entries.has("META-INF/encryption.xml"))for(let G of Be(await e("META-INF/encryption.xml",a),"encrypteddata")){let k=(j=Be(G,"encryptionmethod")[0])==null?void 0:j.attrs.algorithm,q=(z=Be(G,"cipherreference")[0])==null?void 0:z.attrs.uri;if(!q||!["http://www.idpf.org/2008/embedding","http://ns.adobe.com/pdf/enc#RC"].includes(k))throw new ae("drm","EPUB 正文已加密");w.set(((X=tt("",q))==null?void 0:X.href)||q,k)}let C={...At(g("title")[0]||o),authors:g("creator"),subjects:g("subject"),identifiers:E.map(G=>({value:bt(G),scheme:G.attrs["opf:scheme"]})),language:g("language")[0],publisher:g("publisher")[0],publishedAt:g("date")[0],description:g("description")[0],cover:T==null?void 0:T.path},B=Be(F,"spine")[0];Y(B,"EPUB 缺少阅读顺序");let A=b("rendition:spread"),V=b("primary-writing-mode")||((te=h.find(G=>G.attrs.name==="primary-writing-mode"))==null?void 0:te.attrs.content)||"",re={...vt,layout:b("rendition:layout")==="pre-paginated"?"fixed":"reflowable",pageProgression:B.attrs["page-progression-direction"]==="rtl"?"rtl":"ltr",writingMode:V.includes("vertical-lr")?"vertical-lr":V.includes("vertical")?"vertical-rl":"horizontal-tb",spread:A==="none"||A==="landscape"||A==="both"?A:"auto"},Q=[];for(let G of B.children){let k=P.get(G.attrs.idref);if(!k)continue;let q=(G.attrs.properties||"").split(/\\s+/);Q.push({id:"e"+Q.length+"@0",start:{kind:"entry",href:k.path,offset:0},size:((ee=l.entries.get(k.path))==null?void 0:ee.size)||0,linear:G.attrs.linear!=="no",fixed:q.includes("rendition:layout-pre-paginated")||re.layout==="fixed"&&!q.includes("rendition:layout-reflowable"),spread:q.includes("page-spread-left")?"left":q.includes("page-spread-right")?"right":void 0})}Y(Q.length,"EPUB 阅读顺序为空");let fe=[],O=[],H=_.find(G=>G.properties.includes("nav")),he=P.get(B.attrs.toc)||_.find(G=>G.type==="application/x-dtbncx+xml");if(H||he){let G=H||he;if(l.entries.has(G.path)){let k=await e(G.path,a);if(H){let q=Be(k,"nav"),me=(ve,ce)=>(ve.attrs["epub:type"]||"").split(/\\s+/).includes(ce),se=q.find(ve=>me(ve,"toc"))||q[0],r=se&&Be(se,"ol")[0];r&&(fe=lo(r,G.path,!1));let ue=q.find(ve=>me(ve,"page-list"));if(ue)for(let ve of Be(ue,"a")){let ce=tt(G.path,ve.attrs.href||"");ce&&O.push({label:bt(ve),target:ce})}}else{let q=Be(k,"navmap")[0];q&&(fe=lo(q,G.path,!0));for(let me of Be(k,"pagetarget")){let se=tt(G.path,((J=Be(me,"content")[0])==null?void 0:J.attrs.src)||"");se&&O.push({label:bt(Be(me,"navlabel")[0]),target:se})}}}}let Fe=b("belongs-to-collection")||((Z=h.find(G=>G.attrs.name==="calibre:series"))==null?void 0:Z.attrs.content);if(Fe){let G=b("group-position")||((I=h.find(k=>k.attrs.name==="calibre:series_index"))==null?void 0:I.attrs.content);C={...C,series:{name:Fe,position:G&&Number.isFinite(Number(G))?Number(G):void 0}}}if(!C.cover&&Q[0].start.kind==="entry"){let G=Q[0].start.href,k=(R=p.get(G))!=null&&R.type.startsWith("image/")?G:void 0;if(!k&&l.entries.has(G)){let q=new pt,me=new TextDecoder,se=0;try{e:for await(let r of l.stream(G,a)){for(let ue of q.write(me.decode(r,{stream:!0})))if(ue.kind==="start"&&(ue.name==="img"||ue.name==="image")){k=(K=tt(G,ue.attrs.src||ue.attrs.href||ue.attrs["xlink:href"]||""))==null?void 0:K.href;break e}if((se+=r.length)>=65536)break}}catch(r){if(!(r instanceof ae)||r.code!=="corrupted"&&r.code!=="budget-exceeded")throw r}}k&&((W=p.get(k))!=null&&W.type.startsWith("image/"))&&(C={...C,cover:k})}let le=[];function ge(G,k){for(let q of G)le.push({title:q.label,depth:k,start:q.target}),ge(q.children,k+1)}if(ge(fe,1),!le.length)for(let G of Q)G.start.kind==="entry"&&le.push({title:G.start.href.split("/").pop(),depth:1,start:{kind:"entry",href:G.start.href}});let _e=G=>{let k=p.get(G);if(k&&l.entries.has(G))return{id:G,mediaType:k.type}};async function Ce(G,k){let q=_e(G);Y(q,"书内资源不存在");let me=await l.bytes(G,l.reader.budgets.resourceMaxBytes,k),se=w.get(G);if(se){let r=se.includes("idpf"),ue=S.replace(/^urn:uuid:/i,"").replace(/-/g,""),ve=r?new Uint8Array(await crypto.subtle.digest("SHA-1",new TextEncoder().encode(S.replace(/\\s/g,"")))):new Uint8Array((ue.match(/../g)||[]).map(ce=>parseInt(ce,16)));Y(ve.length,"EPUB 字体混淆缺少标识符");for(let ce=0;ce<Math.min(me.length,r?1040:1024);ce++)me[ce]^=ve[ce%ve.length]}return vn(me,q.mediaType,l.reader.budgets.resourceMaxPixels)}return{format:"epub",metadata:C,rendition:re,toc:fe,chapters:le,printedPages:O,units:Q,resource:Ce,async*parts(G,k){var ce,xe,De,je,Je;Ee(k);let q=G.start;Y(q.kind==="entry","EPUB 分片无效");let me=q.href,se=p.get(me),r={...q,offset:G.size},ue=l.stream(me,k),ve;if(G.fixed){if(se.type.startsWith("image/")){let Ne=await Ce(me,k);yield{start:q,end:r,content:{kind:"fixed-page",width:Ne.width||800,height:Ne.height||1e3,hasText:!1,image:{id:me,mediaType:Ne.mediaType}},text:{blocks:[]}};return}let Ft=await l.bytes(me,4*Ge,k),ne=Hn(ke.decode(Ft)),we=((ce=Be(ne,"meta").find(Ne=>Ne.attrs.name==="viewport"))==null?void 0:ce.attrs.content)||"",Ve=Number((xe=/width\\s*=\\s*(\\d+)/i.exec(we))==null?void 0:xe[1])||800,ht=Number((De=/height\\s*=\\s*(\\d+)/i.exec(we))==null?void 0:De[1])||1e3,He=Be(ne,"style").map(Ne=>({css:Ne.value,base:me}));for(let Ne of Be(ne,"link")){let at=(je=tt(me,Ne.attrs.href||""))==null?void 0:je.href;at&&Ne.attrs.rel==="stylesheet"&&l.entries.has(at)&&He.push({css:ke.decode(await l.bytes(at,Ge,k)),base:at})}let We=[...Be(ne,"img"),...Be(ne,"image")],ze=Be(ne,"body")[0],[Le,yt]=Be(ne,"svg");if(We.length===1&&ze&&!bt(ze)&&!Be(ze,"a").length&&(!Le||!yt&&Le.children.length===1&&Le.children[0]===We[0])){let Ne=We[0].attrs,at=(Je=tt(me,Ne.src||Ne.href||Ne["xlink:href"]||""))==null?void 0:Je.href,mt=at&&_e(at);if(mt){let nn=({attrs:Ze})=>Ze.alt||Ze["aria-label"]||Ze.title;yield{start:q,end:r,content:{kind:"fixed-page",width:Ve,height:ht,hasText:!1,image:{...mt,alt:nn(We[0])||Le&&nn(Le)}},text:{blocks:[]}};return}}ve={width:Ve,height:ht,styles:He},ue=(async function*(){yield Ft})()}yield*yn({unit:G,base:me,resource:_e,input:ue,fixed:ve,epubChapters:ve?void 0:le,lang:C.language,signal:k})}}}async function Fo(l,o,a,e){var _e,Ce,Se,U;let s=(L,M)=>l.record(L,4*Ge,M);function u(L){let M=Ie(L);if(Y(ke.decode(L.subarray(16,20))==="MOBI","MOBI 头无效"),M.getUint16(12)!==0)throw new ae("drm","MOBI 正文已加密");let j=M.getUint32(20),z=R=>R+4<=16+j?M.getUint32(R):4294967295,X=z(28)===65001?"utf-8":"windows-1252",te=R=>new TextDecoder(X).decode(R),ee=new Map,J=16+j;if(J+12<=L.length&&ke.decode(L.subarray(J,J+4))==="EXTH"){let R=J+12;for(let K=0;K<M.getUint32(J+8);K++){Y(R+8<=L.length,"EXTH 字段缺失");let W=M.getUint32(R),G=M.getUint32(R+4);Y(G>=8&&R+G<=L.length,"EXTH 长度无效");let k=ee.get(W)||[];k.push(L.subarray(R+8,R+G)),ee.set(W,k),R+=G}}let Z=R=>(ee.get(R)||[]).map(te);return{get:z,encoding:X,text:Z,number:R=>{var W;let K=(W=ee.get(R))==null?void 0:W[0];return K&&K.length>=4?Ie(K).getUint32(0):void 0},title:Z(503)[0]||te(L.subarray(z(84),z(84)+z(88))),version:z(36),compression:M.getUint16(0),count:M.getUint16(8),size:M.getUint32(4),recordSize:M.getUint16(10)||4096,trailing:j>=228?M.getUint16(242):0}}let F=0,f=u(await s(0,e)),g=f.get(108),h=f.number(121);f.version<8&&h!==void 0&&h!==4294967295&&(F=h,f=u(await s(F,e)));let b=(L,M)=>s(L+F,M),_=f.version>=8;Y(f.count>0&&f.recordSize<=65535,"MOBI 文本记录无效");let P=f.compression===17480?await(async()=>{let L=f.get(116);ie(L>1&&L<128,"HUFF 码表数无效");let M=await b(f.get(112),e),j=[];for(let z=1;z<L;z++)j.push(await b(f.get(112)+z,e));return o.createHuffCdicDecoder({huff:M,cdic:j})})():void 0;if(![1,2,17480].includes(f.compression))throw new ae("unsupported","MOBI 压缩方式未知");let p=new Map,y=[0];function T(L,M){for(p.set(L,M);p.has(y.length-1);)y.push(y[y.length-1]+p.get(y.length-1))}let E=L=>({kind:"entry",href:"filepos/"+L});function N(L){if(_||L.kind!=="entry"||!/^filepos\\/\\d+$/.test(L.href))return;let M=Number(L.href.slice(8)),j=y.length-1,z,X;if(M>=y[j]){let te=M-y[j];z=j+Math.floor(te/f.recordSize),X=te%f.recordSize,z>=f.count&&(z=f.count-1,X=p.get(z)||0)}else{let te=0,ee=j;for(;te+1<ee;){let J=te+ee>>>1;y[J]<=M?te=J:ee=J}z=te,X=M-y[te]}return{kind:"text",offset:(z+1)*4096+X}}let S=new _t(256*1024),w=-1;async function C(L,M){let j=S.get(String(L));if(j)return j;let z=F+L+1,X=await l.record(z,4*Ge,M,L===w?F+f.count:void 0);w=L+1;for(let ee=f.trailing>>>1;ee;ee>>>=1)if(ee&1){let J=0;for(let Z=Math.max(0,X.length-4);Z<X.length;Z++)X[Z]&128&&(J=0),J=J*128+(X[Z]&127);Y(J>0&&J<=X.length,"MOBI 尾部数据无效"),X=X.subarray(0,X.length-J)}f.trailing&1&&(X=X.subarray(0,X.length-((X[X.length-1]&3)+1)));let te=P?P.decode(X,f.recordSize):f.compression===2?o.decompressPalmDoc(X,f.recordSize):X.slice();return _||T(L,te.length),S.put(String(L),te,te.length),te}let B=[],A=[],V=new Map;if(_&&f.get(252)!==4294967295&&f.get(252)>0){let L=(await Dn(z=>b(z,e),f.get(252))).rows,M=f.get(248)!==4294967295?(await Dn(z=>b(z,e),f.get(248))).rows:[],j=0;for(let z of L){let[X,te]=z.tags[6],ee=z.tags[1][0],J=A.length,Z=M.slice(j,j+ee).map(I=>{let R={at:Number(I.name)-X,offset:I.tags[6][0],length:I.tags[6][1],id:I.tags[4][0]};return V.has(R.id)||V.set(R.id,{sectionIndex:J,at:R.at,length:R.length}),R});j+=ee,A.push({offset:X,length:te,frags:Z}),B.push({id:"k"+B.length+"@0",start:{kind:"entry",href:"section-"+B.length,offset:0},size:te+Z.reduce((I,R)=>I+R.length,0)})}}else for(let L=0;L<f.count;L++)B.push({id:"m@"+(L+1)*4096,start:{kind:"text",offset:(L+1)*4096},size:f.recordSize});let re=L=>/^resource-\\d+$/.test(L)?{id:L,mediaType:"image/jpeg"}:void 0,Q=f.number(201),fe=Q===void 0?void 0:"resource-"+(Q+1);async function O(L,M,j){let z=M.length,X=L;for(;X<L+z;){let te=Math.floor(X/f.recordSize),ee=await C(te,j),J=X%f.recordSize,Z=Math.min(ee.length-J,L+z-X);Y(Z>0,"KF8 正文范围无效"),M.set(ee.subarray(J,J+Z),X-L),X+=Z}}let H=[],he=[],Fe=new TextDecoder(f.encoding);function le(L,M){let j=V.get(L);if(j)return{kind:"entry",href:"section-"+j.sectionIndex,fragment:"pos-"+L+"-"+M}}function ge(L,M){let j=/^pos-(\\d+)-(\\d+)$/.exec(M);if(!j)return;let z=Number(L.slice(8)),X=Number(j[1]),te=V.get(X);if(te&&te.sectionIndex===z)return te.at+Math.min(te.length,Number(j[2]));let ee=A[z],J=ee==null?void 0:ee.frags.find(Z=>Z.id===X);if(J)return J.at+Math.min(J.length,Number(j[2]))}if(f.get(244)>0&&f.get(244)<4294967295){let{rows:L,labels:M}=await Dn(z=>b(z,e),f.get(244)),j=new Map;for(let[z,{tags:X}]of L.entries()){let te=_&&X[6]?le(X[6][0],X[6][1]||0):E(((_e=X[1])==null?void 0:_e[0])||0);if(!te)continue;let ee=M.get((Ce=X[3])==null?void 0:Ce[0])||String(z+1),J=(((Se=X[4])==null?void 0:Se[0])||0)+1,Z={id:"toc-"+z,label:ee,target:te,children:[]};j.set(z,Z);let I=j.get((U=X[21])==null?void 0:U[0]);I&&I!==Z?I.children.push(Z):H.push(Z),he.push({title:ee,depth:J,start:te})}}return{format:_?"azw3":"mobi",metadata:{...At(f.title||a),authors:f.text(100),publisher:f.text(101)[0],description:f.text(103)[0],subjects:f.text(105),language:f.text(524)[0],identifiers:f.text(104).map(L=>({scheme:"ISBN",value:L})),cover:fe},rendition:vt,toc:H,chapters:he,units:B,fragmentOffset:ge,hrefPoint:N,restoreUnit(L,M){var z;let j=(z=M[0])==null?void 0:z.sourceBytes;!_&&j!==void 0&&T(L,j)},async*parts(L,M){let j=L.start,z=j.kind==="entry"?j.href:"",X,te=Te(j),ee=[],J=j.kind==="text"?j.offset/4096-1:-1;if(J>=0){let R=await C(J,M);X={start:te,end:te+R.length};for(let K=J-1;K>=Math.max(0,J-64)&&X.start-te<256*1024;K--){let W=await C(K,M);if(ee.unshift(W),te-=W.length,W.includes(60)&&/<(?:body|p|h[1-6]|mbp:pagebreak)\\b/i.test(Fe.decode(W)))break}if(ee.length&&f.encoding==="utf-8"){let K=ee[0],W=0;for(;W<K.length&&(K[W]&192)===128;)W++;te+=W,ee[0]=K.subarray(W)}}async function*Z(){if(j.kind!=="entry"){yield*ee;for(let k=J;k<f.count;k++)yield await C(k,M);return}let R=A[Number(j.href.slice(8))];ie(L.size<32*Ge,"KF8 章节过大");let K=new Uint8Array(L.size),W=L.size-R.length,G=0;await O(R.offset,K.subarray(W),M);for(let{at:k,offset:q,length:me}of R.frags)Y(k>=0&&k<=K.length-W,"KF8 片段位置错误"),k>G?K.copyWithin(G,G+W,k+W):k<G&&K.copyWithin(k+W,k,G),G=k+me,await O(R.offset+R.length+q,K.subarray(k,G),M),W-=me;yield K}let I=yn({unit:L,input:Z(),start:te,textWindow:X,resource:re,base:z,link:R=>{if(!_&&/^filepos:\\d+$/.test(R))return{kind:"entry",href:"filepos/"+Number(R.slice(8))};let K=/^kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/i.exec(R);if(K){let W=le(parseInt(K[1],32),parseInt(K[2],32));if((W==null?void 0:W.kind)==="entry")return W}},encoding:f.encoding,byteLength:f.encoding==="windows-1252"?R=>R.length:void 0,signal:M});for await(let R of I)_||(R.sourceBytes=p.get(Te(j)/4096-1)),yield R},async resource(L,M){Y(re(L),"MOBI 资源引用无效");let j=await l.record(g+Number(L.slice(9))-1,l.reader.budgets.resourceMaxBytes,M);return vn(j,"image/jpeg",l.reader.budgets.resourceMaxPixels)},close:()=>{var L;return(L=P==null?void 0:P.dispose)==null?void 0:L.call(P)}}}function Gi(l,o){if(o)try{return new TextDecoder(o).encoding}catch{throw new ae("unsupported","未知文本编码 "+o)}if(l[0]===255&&l[1]===254)return"utf-16le";if(l[0]===254&&l[1]===255)return"utf-16be";try{return new TextDecoder("utf-8",{fatal:!0}).decode(l,{stream:!0}),"utf-8"}catch{}return["gb18030","big5","shift_jis"].map(e=>{let s=new TextDecoder(e).decode(l,{stream:!0}),u=0;for(let F of s)F==="�"||/[\\u0080-\\u009f\\ue000-\\uf8ff]/.test(F)?u-=12:/[的一是在了有人这中大为上个国們這個來說書與後會麼時為國]/.test(F)?u+=3:/[ぁ-んァ-ヶ]/.test(F)?u+=2:/[｡-ﾟ]/.test(F)&&u--;return{encoding:e,score:u}}).sort((e,s)=>s.score-e.score)[0].encoding}var ki=["^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+[章回节節篇部]","^(?:chapter|part)\\\\s+(?:\\\\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\\\\b"],Ci=["^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+卷","^(?:volume|book)\\\\s+(?:\\\\d+|[ivxlcdm]+)\\\\b"];function Ti(l){try{return[(l==null?void 0:l.volumePatterns)||Ci,(l==null?void 0:l.chapterPatterns)||ki].map(o=>o.map(a=>new RegExp(a,"iu")))}catch{throw new ae("unsupported","章节正则无效")}}async function mo(l,o,a){var y,T;let e=Gi(await l.read(0,Math.min(l.size,8192),a),(y=o.txt)==null?void 0:y.encoding),s=e.startsWith("utf-16"),u=s?2:1,F=e==="utf-16be",f=32*Ke,g=Ti(o.txt),h=E=>({kind:"text",offset:E}),b=Array.from({length:Math.ceil(l.size/f)},(E,N)=>({id:"t@"+N*f,start:h(N*f),size:Math.min(f,l.size-N*f)})),_=(E,N)=>s?F?E[N]*256+E[N+1]:E[N]+256*E[N+1]:E[N];async function P(E,N,S){if(!E||E>=l.size)return Math.min(l.size,E);for(let B=0;B+u<=N.length;B+=u){let A=_(N,B);if(A===10)return E+B+u;if(A===13)return E+B+u+(_(N,B+u)===10?u:0)}if(s){let B=_(N,0);return E+(B>=56320&&B<=57343?2:0)}if(e==="utf-8"){let B=0;for(;B<N.length&&(N[B]&192)===128;)B++;return E+B}let w=E;for(;w>0;){let B=Math.max(0,w-4096),A=await l.read(B,w-B,S),V=A.length-1;for(;V>=0&&A[V]>=64;)V--;if(V>=0){w=B+V+1;break}w=B}let C=w;for(;C<E;){let B=await l.read(C,Math.min(8192,l.size-C),S),A=0;for(;A<B.length-3&&C+A<E;){let V=B[A];A+=e==="shift_jis"?V>=129&&V<=159||V>=224&&V<=252?2:1:V<128?1:e==="gb18030"&&B[A+1]>=48&&B[A+1]<=57?4:2}if(!A)return E;C+=A}return C}let p=-1;return{format:"txt",metadata:At(((T=o.fileName)==null?void 0:T.replace(/\\.[^.]+$/,""))||"TXT"),rendition:vt,toc:[],chapters:[],units:b,async*parts(E,N){var Ce,Se;let S=Te(E.start),w=4*Ke,C=await l.read(S,Math.min(E.size+w,l.size-S),N,S===p?3*f+w:0),B=S+E.size;p=B;let A=await P(S,C.subarray(0,w),N),V=await P(B,C.subarray(E.size),N),re=C.subarray(A-S,V-S),Q=new TextDecoder(e),fe=A?A>S?_(C,A-S-u):_(await l.read(A-u,u,N),0):10,O=fe!==10&&fe!==13,H=[],he=A,Fe=0,le=U=>{var te;let L={start:h(he),end:h(U)},M=H.map(({offset:ee,text:J,depth:Z})=>({offset:ee,text:J,headingLevel:Z||void 0})),j=O&&((te=M[0])==null?void 0:te.offset)===A,z=H.map(ee=>"<"+ee.tag+(j&&ee.offset===A?\' data-hb-continued=""\':"")+\' data-hb-o="\'+ee.offset+\'">\'+Et(ee.text)+"</"+ee.tag+">").join(""),X=H.filter(ee=>ee.depth).map(({offset:ee,text:J,depth:Z})=>({offset:ee,title:J,depth:Z}));return H=[],Fe=0,he=U,{...L,content:{kind:"flow",span:L,html:z,resources:[],diagnostics:[]},text:{blocks:M,...j&&{continued:!0}},headings:X}},ge=0,_e=!1;for(let U=0;U<re.length;){Ee(N);let L=U;for(;U+u<=re.length&&![10,13].includes(_(re,U));)U+=u;let M=Q.decode(re.subarray(L,U)),j=_(re,U);U=Math.min(re.length,U+u+(j===13&&_(re,U+u)===10?u:0));let z=M.trim(),X=z.length<=100?g.findIndex(te=>te.some(ee=>ee.test(z)))+1:0;if((X||Fe>1e4)&&H.length&&(yield le(A+L)),z){let te=H[H.length-1];!X&&(te==null?void 0:te.tag)==="p"&&((Ce=o.txt)==null?void 0:Ce.unwrapHardLines)!==!1&&(_e||((Se=o.txt)==null?void 0:Se.unwrapHardLines)===!0)&&ge>20&&!/^[\\s　]/.test(M)?te.text+=(/[\\w,]$/.test(te.text)&&/^\\w/.test(M)?" ":"")+M:H.push({offset:A+L,text:M,tag:X?"h"+X:"p",depth:X}),_e=ge>=28&&Math.abs(z.length-ge)<=4,Fe+=M.length}else _e=!1;ge=z.length}yield le(V)}}}async function fo(l,o={},a={}){let e={...ln,...a.budgets};for(let _ of Object.values(e))ie(Number.isFinite(_)&&_>=0,"无效的内存预算");let s=new sn(l,e),u=o.signal,F=await s.read(0,Math.min(1024,s.size),u),f=o.fileName||"",g=ke.decode(F),h={...Xr,...a.codecs},b;if(g.includes("%PDF-")){if(!a.pdf)throw new ae("unsupported","PDF 需要 PDFium Worker");b=await a.pdf(s,f||"PDF",u)}else if(F[0]===80&&F[1]===75){let _=await new Pn(s,h).init(u);if(!_.entries.has("META-INF/container.xml"))throw Array.from(_.entries.keys()).some(P=>/\\.fb2$/i.test(P))||/\\.cbz$/i.test(f)||Array.from(_.entries.keys()).some(P=>/\\.(png|jpe?g|webp)$/i.test(P))?new ae("unsupported","当前版本未启用 FB2 / CBZ"):new ae("corrupted","ZIP 中缺少 EPUB 包描述");b=await co(_,f,u)}else if(ke.decode(F.subarray(60,68))==="BOOKMOBI")b=await Fo(await new gn(s).init(u),h,f,u);else{if(/<FictionBook[\\s>]/i.test(g)||/\\.fb2$/i.test(f))throw new ae("unsupported","当前版本未启用 FB2");if(/\\.(epub|pdf|mobi|azw3)$/i.test(f))throw new ae("corrupted","文件头与书籍格式不符");if(F[0]===255&&F[1]===254||F[0]===254&&F[1]===255||!F.some(_=>_<9||_>13&&_<32))b=await mo(s,o,u);else throw new ae("unknown-format","无法识别电子书格式")}return new bn(s,b,new fn(a.cache,pr(o,s.size)))}function An(l,o){let a=new Uint8Array(l);return o.push(a.buffer),a}function _o(l,o){return{...l,bytes:An(l.bytes,o)}}var En=class{constructor(o,a,e){this.port=o;this.handler=a;this.event=e;this.seq=0;this.pending=new Map;this.controllers=new Map;this.ended=!1;this.receive=o=>{var h,b;let{type:a,id:e,name:s,args:u,result:F,error:f}=o.data;if(a==="event"){(h=this.event)==null||h.call(this,s,u);return}if(a==="cancel"){(b=this.controllers.get(e))==null||b.abort();return}if(a==="reply"){let _=this.pending.get(e);this.pending.delete(e),f?_==null||_.reject(new ae(f.code,f.message)):_?_.resolve(F):typeof ImageBitmap<"u"&&F instanceof ImageBitmap&&F.close();return}if(a!=="call")return;let g=new AbortController;this.controllers.set(e,g),this.handler(s,u,g.signal).then(_=>{if(this.ended)return;let P=[];typeof ImageBitmap<"u"&&_ instanceof ImageBitmap&&P.push(_),_ instanceof Uint8Array?_=An(_,P):s==="resource"&&_?_=_o(_,P):s==="inspect"&&typeof _=="object"&&_&&"cover"in _&&_.cover&&(_={..._,cover:_o(_.cover,P)}),this.port.postMessage({type:"reply",id:e,result:_},P)}).catch(_=>{this.ended||this.port.postMessage({type:"reply",id:e,error:{code:_ instanceof ae?_.code:"corrupted",message:_ instanceof Error?_.message:String(_)}})}).finally(()=>this.controllers.delete(e))};o.addEventListener("message",this.receive)}call(o,a=[],e){if(e!=null&&e.aborted)return Promise.reject(new ae("aborted","请求已取消"));if(this.ended)return Promise.reject(this.closeError??new ae("aborted","请求已取消"));let s=++this.seq,u=()=>{var F;this.port.postMessage({type:"cancel",id:s}),(F=this.pending.get(s))==null||F.reject(new ae("aborted","请求已取消")),this.pending.delete(s)};return new Promise((F,f)=>{this.pending.set(s,{resolve:F,reject:f}),e==null||e.addEventListener("abort",u,{once:!0});try{let g=[],h=a;o==="cacheSet"&&a[1]instanceof Uint8Array&&(h=[a[0],An(a[1],g)]),o==="cacheSetMany"&&Array.isArray(a[0])&&(h=[a[0].map(b=>({key:b.key,value:An(b.value,g)}))]),this.port.postMessage({type:"call",id:s,name:o,args:h},g)}catch(g){this.pending.delete(s),f(g)}}).finally(()=>e==null?void 0:e.removeEventListener("abort",u))}emit(o,...a){this.ended||this.port.postMessage({type:"event",name:o,args:a})}dispose(o=new ae("aborted","工作线程已关闭")){this.ended||(this.closeError=o),this.ended=!0,this.port.removeEventListener("message",this.receive);for(let a of this.controllers.values())a.abort();this.controllers.clear();for(let a of this.pending.values())a.reject(o);this.pending.clear()}};function bo(l,o,a){let e,s,u,F=new Map;function f(){if(!e||!s||e.index.revision===s.revision)return;let h=e.index,{shards:b,..._}=h,P=s.shards,p=0,y=0;for(;p<P.length&&p<b.length&&P[p]===b[p];)p++;for(;y<P.length-p&&y<b.length-p&&P[P.length-y-1]===b[b.length-y-1];)y++;g.emit("index",_,p,P.length-p-y,b.slice(p,b.length-y)),s=h}let g=new En(l,async(h,b,_)=>{var T,E,N,S;let[P,p]=b;if(h==="open"||h==="inspect"){let w=P.blob?dr(P.blob):{size:P.size,read:(A,V,re)=>g.call("read",[P.handle,A,V],re)},C={...p,signal:_},B=await fo(w,C,{budgets:P.budgets,codecs:a,pdf:o,cache:P.cache?{get:A=>g.call("cacheGet",[A]),set:(A,V)=>g.call("cacheSet",[A,V]),setMany:A=>g.call("cacheSetMany",[A])}:void 0});try{if(h==="inspect"){let{metadata:A,format:V}=B.adapter,re=A.cover?await B.resource(A.cover,_).catch(()=>{}):void 0;return{format:V,metadata:A,cover:re,layout:B.adapter.rendition.layout}}if(await B.restore(),!C.headless){let A=C.at||B.adapter.units[0].start,{shardId:V}=await B.resolve("v"in A?A:{v:1,source:A},_),re=await B.part(V,_);if(re.content.kind==="flow"&&!re.content.html&&re.content.diagnostics.length){let Q=!1;for(let fe of B.adapter.units){if(fe.id===V)continue;let O=await B.part(fe.id,_);if(O.content.kind!=="flow"||O.content.html){Q=!0;break}}if(!Q)throw new ae("corrupted",re.content.diagnostics[0].message)}}return Ee(_),e=B,s=C.headless?void 0:e.index,{format:e.adapter.format,index:e.index}}finally{e!==B&&B.close()}}Y(e,"没有打开的电子书");let y=e;try{switch(h){case"chinese":u=kr(P);return;case"convertChinese":return P.map(w=>u.display(w,p));case"contentPage":return await Er(y,P,_);case"contentCount":return await Ar(y,_);case"around":return await wr(y,P,p,b[2],b[3],_);case"resolve":return await y.resolve(P,_);case"shard":return(await y.part(P,_)).content;case"at":{let w=await y.resolve(P,_);return{shardId:w.shardId,content:(await y.part(w.shardId,_)).content}}case"text":return await y.text(P,_);case"resource":return await y.resource(P,_);case"layer":return await y.textLayer(P,_);case"renderBlob":case"render":{if(Y(y.adapter.raster&&/^p@\\d+$/.test(P),"该分片不是 PDF 页面"),h==="renderBlob"&&y.adapter.rasterBlob)return await y.adapter.rasterBlob(Number(P.slice(2)),p,_);let w=await y.adapter.raster(Number(P.slice(2)),p,_);return h==="renderBlob"?Rr(w):await createImageBitmap(new ImageData(w.rgba,w.width,w.height))}case"build":await y.build(_,f);return;case"search":{let w=new AbortController;F.set(P,{controller:w,it:Sr(y,p.query,{...p,signal:w.signal},p.ignoreChineseScript?u.fold:void 0)[Symbol.asyncIterator]()});return}case"next":{let w=F.get(P);Y(w,"搜索已结束");let C=()=>w.controller.abort();_.addEventListener("abort",C,{once:!0});try{let B=await w.it.next();return B.done&&F.delete(P),B}finally{_.removeEventListener("abort",C)}}case"stop":{let w=F.get(P);F.delete(P),w==null||w.controller.abort(),await((E=w==null?void 0:(T=w.it).return)==null?void 0:E.call(T));return}case"metrics":return y.metrics();case"close":for(let w of F.values())w.controller.abort(),await((S=(N=w.it).return)==null?void 0:S.call(N));F.clear(),await y.flushCache(),y.close(),u=void 0,e=s=void 0;return;default:throw new ae("unsupported","未知 SDK 操作")}}finally{f()}});return g}var wn=class{constructor(o,a,e,s,u){this.reader=o;this.memory=a;this.stack=e;this.rewinding=!1;this.answer=0;this.closed=!1;this.read=(o,a,e,s)=>{var P;if(this.rewinding)return this.wasm.asyncify_stop_rewind(),this.rewinding=!1,this.answer;if(this.closed||this.failure||a+s>this.reader.size)return 0;let u=this.smallReads&&s<=4096?a+":"+s:"",F=u&&((P=this.smallReads)==null?void 0:P.get(u));if(F)return this.memory().set(F,e),1;let f=()=>{var p;u&&((p=this.smallReads)==null||p.put(u,this.memory().slice(e,e+s),s+64))},g=64*Ke,h=a+s,b=a;function _(p,y,T){let E=Math.min(h-b,y.length-(b-T));p.set(y.subarray(b-T,b-T+E),e+b-a),b+=E}for(;b<h;){let p=Math.floor(b/g)*g,y=this.blocks.get(String(p));if(!y)break;_(this.memory(),y,p)}return b===h?(f(),1):(this.wasm.asyncify_start_unwind(this.stack),this.waiting=(async()=>{let p=new AbortController;this.readAbort=p;let y=this.signal,T=()=>p.abort();y!=null&&y.aborted||this.closed?p.abort():y==null||y.addEventListener("abort",T,{once:!0});try{for(ie(s<=this.reader.budgets.pdfEngineBytes,"PDF 单次读取过大");b<h;){if(this.closed)throw new ae("aborted","PDF 已关闭");let E=Math.floor(b/g)*g,N=this.blocks.get(String(E));if(!N){let S=E+g;for(;S<h&&S<E+8*g&&!this.blocks.get(String(S));)S+=g;if(N=await this.reader.read(E,Math.min(S,this.reader.size)-E,p.signal),this.closed)throw new ae("aborted","PDF 已关闭");for(let w=0;w<N.length;w+=g){let C=N.length<=g?N:N.slice(w,w+g);this.blocks.put(String(E+w),C,C.length)}}_(this.memory(),N,E)}f(),this.answer=1}catch(E){this.answer=0,this.failure=E}finally{y==null||y.removeEventListener("abort",T),this.readAbort===p&&(this.readAbort=void 0)}})(),0)};let F=Math.min(4*Ge,Math.floor(o.budgets.pdfEngineBytes/16));this.blocks=new _t(u?F/2:F),u&&(this.smallReads=new _t(F/2)),this.wasm=s.pdfium.wasmExports,ie(typeof this.wasm.asyncify_start_unwind=="function","需要带有 Asyncify 的 PDFium 构建产物");let f=new DataView(a().buffer);f.setUint32(e,e+8,!0),f.setUint32(e+4,e+256*Ke,!0)}close(){var o;this.closed=!0,(o=this.readAbort)==null||o.abort()}async invoke(o){for(Ee(this.signal),this.failure=void 0;;){let a=o();if(!this.waiting){if(this.failure)throw this.failure;return a}this.wasm.asyncify_stop_unwind(),await this.waiting,this.waiting=void 0,this.rewinding=!0,this.wasm.asyncify_start_rewind(this.stack)}}};var ho={},Oi=(()=>{var l=ho.url;return(async function(o={}){var a,e=o,s,u,F=new Promise((t,n)=>{s=t,u=n});["_EPDF_GetMetaKeyCount","_EPDF_GetMetaKeyName","_EPDF_GetMetaTrapped","_EPDF_GetPageBoxByIndex","_EPDF_GetPageRotationByIndex","_EPDF_GetPageSizeByIndexNormalized","_EPDF_HasMetaText","_EPDF_IsEncrypted","_EPDF_IsOwnerUnlocked","_EPDF_LoadPageNormalized","_EPDF_PNG_EncodeRGBA","_EPDF_RemoveEncryption","_EPDF_RenderAnnotBitmap","_EPDF_RenderAnnotBitmapUnrotated","_EPDF_SetEncryption","_EPDF_SetMetaText","_EPDF_SetMetaTrapped","_EPDF_UnlockOwnerPermissions","_EPDFAction_CreateGoTo","_EPDFAction_CreateGoToNamed","_EPDFAction_CreateLaunch","_EPDFAction_CreateRemoteGoToByName","_EPDFAction_CreateRemoteGoToDest","_EPDFAction_CreateURI","_EPDFAnnot_ApplyRedaction","_EPDFAnnot_ClearBorderEffect","_EPDFAnnot_ClearColor","_EPDFAnnot_ClearMKColor","_EPDFAnnot_ClearRectangleDifferences","_EPDFAnnot_ExportAppearanceAsDocument","_EPDFAnnot_ExportMultipleAppearancesAsDocument","_EPDFAnnot_Flatten","_EPDFAnnot_GenerateAppearance","_EPDFAnnot_GenerateAppearanceWithBlend","_EPDFAnnot_GenerateFormFieldAP","_EPDFAnnot_GetAPMatrix","_EPDFAnnot_GetAvailableAppearanceModes","_EPDFAnnot_GetBlendMode","_EPDFAnnot_GetBorderDashPattern","_EPDFAnnot_GetBorderDashPatternCount","_EPDFAnnot_GetBorderEffect","_EPDFAnnot_GetBorderStyle","_EPDFAnnot_GetButtonExportValue","_EPDFAnnot_GetCalloutLine","_EPDFAnnot_GetCalloutLineCount","_EPDFAnnot_GetColor","_EPDFAnnot_GetDefaultAppearance","_EPDFAnnot_GetExtendedRotation","_EPDFAnnot_GetFormFieldObjectNumber","_EPDFAnnot_GetFormFieldRawValue","_EPDFAnnot_GetIntent","_EPDFAnnot_GetLineEndings","_EPDFAnnot_GetMKColor","_EPDFAnnot_GetName","_EPDFAnnot_GetObjectNumber","_EPDFAnnot_GetOpacity","_EPDFAnnot_GetOverlayText","_EPDFAnnot_GetOverlayTextRepeat","_EPDFAnnot_GetRect","_EPDFAnnot_GetRectangleDifferences","_EPDFAnnot_GetReplyType","_EPDFAnnot_GetRichContent","_EPDFAnnot_GetRotate","_EPDFAnnot_GetTextAlignment","_EPDFAnnot_GetUnrotatedRect","_EPDFAnnot_GetVerticalAlignment","_EPDFAnnot_HasAppearanceStream","_EPDFAnnot_SetAction","_EPDFAnnot_SetAPMatrix","_EPDFAnnot_SetAppearanceFromPage","_EPDFAnnot_SetBorderDashPattern","_EPDFAnnot_SetBorderEffect","_EPDFAnnot_SetBorderStyle","_EPDFAnnot_SetCalloutLine","_EPDFAnnot_SetColor","_EPDFAnnot_SetDefaultAppearance","_EPDFAnnot_SetExtendedRotation","_EPDFAnnot_SetFormFieldName","_EPDFAnnot_SetFormFieldOptions","_EPDFAnnot_SetFormFieldValue","_EPDFAnnot_SetIntent","_EPDFAnnot_SetLine","_EPDFAnnot_SetLineEndings","_EPDFAnnot_SetLinkedAnnot","_EPDFAnnot_SetMKColor","_EPDFAnnot_SetName","_EPDFAnnot_SetNumberValue","_EPDFAnnot_SetOpacity","_EPDFAnnot_SetOverlayText","_EPDFAnnot_SetOverlayTextRepeat","_EPDFAnnot_SetRectangleDifferences","_EPDFAnnot_SetReplyType","_EPDFAnnot_SetRotate","_EPDFAnnot_SetTextAlignment","_EPDFAnnot_SetUnrotatedRect","_EPDFAnnot_SetVerticalAlignment","_EPDFAnnot_SetVertices","_EPDFAnnot_ShareFormField","_EPDFAnnot_UpdateAppearanceToRect","_EPDFAttachment_GetDescription","_EPDFAttachment_GetIntegerValue","_EPDFAttachment_SetDescription","_EPDFAttachment_SetSubtype","_EPDFBookmark_AppendChild","_EPDFBookmark_Clear","_EPDFBookmark_ClearTarget","_EPDFBookmark_Create","_EPDFBookmark_Delete","_EPDFBookmark_InsertAfter","_EPDFBookmark_SetAction","_EPDFBookmark_SetDest","_EPDFBookmark_SetTitle","_EPDFCatalog_GetLanguage","_EPDFDest_CreateRemoteView","_EPDFDest_CreateRemoteXYZ","_EPDFDest_CreateView","_EPDFDest_CreateXYZ","_EPDFDoc_GetPageObjectNumberByIndex","_EPDFDoc_LoadPageByObjectNumber","_EPDFImageObj_SetJpeg","_EPDFImageObj_SetPng","_EPDFNamedDest_Remove","_EPDFNamedDest_SetDest","_EPDFPage_ApplyRedactions","_EPDFPage_CreateAnnot","_EPDFPage_CreateFormField","_EPDFPage_GetAnnotByName","_EPDFPage_GetAnnotByObjectNumber","_EPDFPage_GetAnnotCountRaw","_EPDFPage_GetAnnotRaw","_EPDFPage_GetObjectNumber","_EPDFPage_MoveAnnots","_EPDFPage_RemoveAnnot","_EPDFPage_RemoveAnnotByName","_EPDFPage_RemoveAnnotByObjectNumber","_EPDFPage_RemoveAnnotRaw","_EPDFText_RedactInQuads","_EPDFText_RedactInRect","_FORM_CanRedo","_FORM_CanUndo","_FORM_DoDocumentAAction","_FORM_DoDocumentJSAction","_FORM_DoDocumentOpenAction","_FORM_DoPageAAction","_FORM_ForceToKillFocus","_FORM_GetFocusedAnnot","_FORM_GetFocusedText","_FORM_GetSelectedText","_FORM_IsIndexSelected","_FORM_OnAfterLoadPage","_FORM_OnBeforeClosePage","_FORM_OnChar","_FORM_OnFocus","_FORM_OnKeyDown","_FORM_OnKeyUp","_FORM_OnLButtonDoubleClick","_FORM_OnLButtonDown","_FORM_OnLButtonUp","_FORM_OnMouseMove","_FORM_OnMouseWheel","_FORM_OnRButtonDown","_FORM_OnRButtonUp","_FORM_Redo","_FORM_ReplaceAndKeepSelection","_FORM_ReplaceSelection","_FORM_SelectAllText","_FORM_SetFocusedAnnot","_FORM_SetIndexSelected","_FORM_Undo","_FPDF_AddInstalledFont","_FPDF_CloseDocument","_FPDF_ClosePage","_FPDF_CloseXObject","_FPDF_CopyViewerPreferences","_FPDF_CountNamedDests","_FPDF_CreateClipPath","_FPDF_CreateNewDocument","_FPDF_DestroyClipPath","_FPDF_DestroyLibrary","_FPDF_DeviceToPage","_FPDF_DocumentHasValidCrossReferenceTable","_FPDF_FFLDraw","_FPDF_FreeDefaultSystemFontInfo","_FPDF_GetDefaultSystemFontInfo","_FPDF_GetDefaultTTFMap","_FPDF_GetDefaultTTFMapCount","_FPDF_GetDefaultTTFMapEntry","_FPDF_GetDocPermissions","_FPDF_GetDocUserPermissions","_FPDF_GetFileIdentifier","_FPDF_GetFileVersion","_FPDF_GetFormType","_FPDF_GetLastError","_FPDF_GetMetaText","_FPDF_GetNamedDest","_FPDF_GetNamedDestByName","_FPDF_GetPageAAction","_FPDF_GetPageBoundingBox","_FPDF_GetPageCount","_FPDF_GetPageHeight","_FPDF_GetPageHeightF","_FPDF_GetPageLabel","_FPDF_GetPageSizeByIndex","_FPDF_GetPageSizeByIndexF","_FPDF_GetPageWidth","_FPDF_GetPageWidthF","_FPDF_GetSecurityHandlerRevision","_FPDF_GetSignatureCount","_FPDF_GetSignatureObject","_FPDF_GetTrailerEnds","_FPDF_GetXFAPacketContent","_FPDF_GetXFAPacketCount","_FPDF_GetXFAPacketName","_FPDF_ImportNPagesToOne","_FPDF_ImportPages","_FPDF_ImportPagesByIndex","_FPDF_InitLibrary","_FPDF_InitLibraryWithConfig","_FPDF_LoadCustomDocument","_FPDF_LoadDocument","_FPDF_LoadMemDocument","_FPDF_LoadMemDocument64","_FPDF_LoadPage","_FPDF_LoadXFA","_FPDF_MovePages","_FPDF_NewFormObjectFromXObject","_FPDF_NewXObjectFromPage","_FPDF_PageToDevice","_FPDF_RemoveFormFieldHighlight","_FPDF_RenderPage_Close","_FPDF_RenderPage_Continue","_FPDF_RenderPageBitmap","_FPDF_RenderPageBitmap_Start","_FPDF_RenderPageBitmapWithColorScheme_Start","_FPDF_RenderPageBitmapWithMatrix","_FPDF_SaveAsCopy","_FPDF_SaveWithVersion","_FPDF_SetFormFieldHighlightAlpha","_FPDF_SetFormFieldHighlightColor","_FPDF_SetSandBoxPolicy","_FPDF_SetSystemFontInfo","_FPDF_StructElement_Attr_CountChildren","_FPDF_StructElement_Attr_GetBlobValue","_FPDF_StructElement_Attr_GetBooleanValue","_FPDF_StructElement_Attr_GetChildAtIndex","_FPDF_StructElement_Attr_GetCount","_FPDF_StructElement_Attr_GetName","_FPDF_StructElement_Attr_GetNumberValue","_FPDF_StructElement_Attr_GetStringValue","_FPDF_StructElement_Attr_GetType","_FPDF_StructElement_Attr_GetValue","_FPDF_StructElement_CountChildren","_FPDF_StructElement_GetActualText","_FPDF_StructElement_GetAltText","_FPDF_StructElement_GetAttributeAtIndex","_FPDF_StructElement_GetAttributeCount","_FPDF_StructElement_GetChildAtIndex","_FPDF_StructElement_GetChildMarkedContentID","_FPDF_StructElement_GetID","_FPDF_StructElement_GetLang","_FPDF_StructElement_GetMarkedContentID","_FPDF_StructElement_GetMarkedContentIdAtIndex","_FPDF_StructElement_GetMarkedContentIdCount","_FPDF_StructElement_GetObjType","_FPDF_StructElement_GetParent","_FPDF_StructElement_GetStringAttribute","_FPDF_StructElement_GetTitle","_FPDF_StructElement_GetType","_FPDF_StructTree_Close","_FPDF_StructTree_CountChildren","_FPDF_StructTree_GetChildAtIndex","_FPDF_StructTree_GetForPage","_FPDF_VIEWERREF_GetDuplex","_FPDF_VIEWERREF_GetName","_FPDF_VIEWERREF_GetNumCopies","_FPDF_VIEWERREF_GetPrintPageRange","_FPDF_VIEWERREF_GetPrintPageRangeCount","_FPDF_VIEWERREF_GetPrintPageRangeElement","_FPDF_VIEWERREF_GetPrintScaling","_FPDFAction_GetDest","_FPDFAction_GetFilePath","_FPDFAction_GetType","_FPDFAction_GetURIPath","_FPDFAnnot_AddFileAttachment","_FPDFAnnot_AddInkStroke","_FPDFAnnot_AppendAttachmentPoints","_FPDFAnnot_AppendObject","_FPDFAnnot_CountAttachmentPoints","_FPDFAnnot_GetAP","_FPDFAnnot_GetAttachmentPoints","_FPDFAnnot_GetBorder","_FPDFAnnot_GetColor","_FPDFAnnot_GetFileAttachment","_FPDFAnnot_GetFlags","_FPDFAnnot_GetFocusableSubtypes","_FPDFAnnot_GetFocusableSubtypesCount","_FPDFAnnot_GetFontColor","_FPDFAnnot_GetFontSize","_FPDFAnnot_GetFormAdditionalActionJavaScript","_FPDFAnnot_GetFormControlCount","_FPDFAnnot_GetFormControlIndex","_FPDFAnnot_GetFormFieldAlternateName","_FPDFAnnot_GetFormFieldAtPoint","_FPDFAnnot_GetFormFieldExportValue","_FPDFAnnot_GetFormFieldFlags","_FPDFAnnot_GetFormFieldName","_FPDFAnnot_GetFormFieldType","_FPDFAnnot_GetFormFieldValue","_FPDFAnnot_GetInkListCount","_FPDFAnnot_GetInkListPath","_FPDFAnnot_GetLine","_FPDFAnnot_GetLink","_FPDFAnnot_GetLinkedAnnot","_FPDFAnnot_GetNumberValue","_FPDFAnnot_GetObject","_FPDFAnnot_GetObjectCount","_FPDFAnnot_GetOptionCount","_FPDFAnnot_GetOptionLabel","_FPDFAnnot_GetRect","_FPDFAnnot_GetStringValue","_FPDFAnnot_GetSubtype","_FPDFAnnot_GetValueType","_FPDFAnnot_GetVertices","_FPDFAnnot_HasAttachmentPoints","_FPDFAnnot_HasKey","_FPDFAnnot_IsChecked","_FPDFAnnot_IsObjectSupportedSubtype","_FPDFAnnot_IsOptionSelected","_FPDFAnnot_IsSupportedSubtype","_FPDFAnnot_RemoveInkList","_FPDFAnnot_RemoveObject","_FPDFAnnot_SetAP","_FPDFAnnot_SetAttachmentPoints","_FPDFAnnot_SetBorder","_FPDFAnnot_SetColor","_FPDFAnnot_SetFlags","_FPDFAnnot_SetFocusableSubtypes","_FPDFAnnot_SetFontColor","_FPDFAnnot_SetFormFieldFlags","_FPDFAnnot_SetRect","_FPDFAnnot_SetStringValue","_FPDFAnnot_SetURI","_FPDFAnnot_UpdateObject","_FPDFAttachment_GetFile","_FPDFAttachment_GetName","_FPDFAttachment_GetStringValue","_FPDFAttachment_GetSubtype","_FPDFAttachment_GetValueType","_FPDFAttachment_HasKey","_FPDFAttachment_SetFile","_FPDFAttachment_SetStringValue","_FPDFAvail_Create","_FPDFAvail_Destroy","_FPDFAvail_GetDocument","_FPDFAvail_GetFirstPageNum","_FPDFAvail_IsDocAvail","_FPDFAvail_IsFormAvail","_FPDFAvail_IsLinearized","_FPDFAvail_IsPageAvail","_FPDFBitmap_Create","_FPDFBitmap_CreateEx","_FPDFBitmap_Destroy","_FPDFBitmap_FillRect","_FPDFBitmap_GetBuffer","_FPDFBitmap_GetFormat","_FPDFBitmap_GetHeight","_FPDFBitmap_GetStride","_FPDFBitmap_GetWidth","_FPDFBookmark_Find","_FPDFBookmark_GetAction","_FPDFBookmark_GetCount","_FPDFBookmark_GetDest","_FPDFBookmark_GetFirstChild","_FPDFBookmark_GetNextSibling","_FPDFBookmark_GetTitle","_FPDFCatalog_GetLanguage","_FPDFCatalog_IsTagged","_FPDFCatalog_SetLanguage","_FPDFClipPath_CountPaths","_FPDFClipPath_CountPathSegments","_FPDFClipPath_GetPathSegment","_FPDFDest_GetDestPageIndex","_FPDFDest_GetLocationInPage","_FPDFDest_GetView","_FPDFDoc_AddAttachment","_FPDFDoc_CloseJavaScriptAction","_FPDFDoc_DeleteAttachment","_FPDFDOC_ExitFormFillEnvironment","_FPDFDoc_GetAttachment","_FPDFDoc_GetAttachmentCount","_FPDFDoc_GetJavaScriptAction","_FPDFDoc_GetJavaScriptActionCount","_FPDFDoc_GetPageMode","_FPDFDOC_InitFormFillEnvironment","_FPDFFont_Close","_FPDFFont_GetAscent","_FPDFFont_GetBaseFontName","_FPDFFont_GetDescent","_FPDFFont_GetFamilyName","_FPDFFont_GetFlags","_FPDFFont_GetFontData","_FPDFFont_GetGlyphPath","_FPDFFont_GetGlyphWidth","_FPDFFont_GetIsEmbedded","_FPDFFont_GetItalicAngle","_FPDFFont_GetWeight","_FPDFFormObj_CountObjects","_FPDFFormObj_GetObject","_FPDFFormObj_RemoveObject","_FPDFGlyphPath_CountGlyphSegments","_FPDFGlyphPath_GetGlyphPathSegment","_FPDFImageObj_GetBitmap","_FPDFImageObj_GetIccProfileDataDecoded","_FPDFImageObj_GetImageDataDecoded","_FPDFImageObj_GetImageDataRaw","_FPDFImageObj_GetImageFilter","_FPDFImageObj_GetImageFilterCount","_FPDFImageObj_GetImageMetadata","_FPDFImageObj_GetImagePixelSize","_FPDFImageObj_GetRenderedBitmap","_FPDFImageObj_LoadJpegFile","_FPDFImageObj_LoadJpegFileInline","_FPDFImageObj_SetBitmap","_FPDFImageObj_SetMatrix","_FPDFJavaScriptAction_GetName","_FPDFJavaScriptAction_GetScript","_FPDFLink_CloseWebLinks","_FPDFLink_CountQuadPoints","_FPDFLink_CountRects","_FPDFLink_CountWebLinks","_FPDFLink_Enumerate","_FPDFLink_GetAction","_FPDFLink_GetAnnot","_FPDFLink_GetAnnotRect","_FPDFLink_GetDest","_FPDFLink_GetLinkAtPoint","_FPDFLink_GetLinkZOrderAtPoint","_FPDFLink_GetQuadPoints","_FPDFLink_GetRect","_FPDFLink_GetTextRange","_FPDFLink_GetURL","_FPDFLink_LoadWebLinks","_FPDFPage_CloseAnnot","_FPDFPage_CountObjects","_FPDFPage_CreateAnnot","_FPDFPage_Delete","_FPDFPage_Flatten","_FPDFPage_FormFieldZOrderAtPoint","_FPDFPage_GenerateContent","_FPDFPage_GetAnnot","_FPDFPage_GetAnnotCount","_FPDFPage_GetAnnotIndex","_FPDFPage_GetArtBox","_FPDFPage_GetBleedBox","_FPDFPage_GetCropBox","_FPDFPage_GetDecodedThumbnailData","_FPDFPage_GetMediaBox","_FPDFPage_GetObject","_FPDFPage_GetRawThumbnailData","_FPDFPage_GetRotation","_FPDFPage_GetThumbnailAsBitmap","_FPDFPage_GetTrimBox","_FPDFPage_HasFormFieldAtPoint","_FPDFPage_HasTransparency","_FPDFPage_InsertClipPath","_FPDFPage_InsertObject","_FPDFPage_InsertObjectAtIndex","_FPDFPage_New","_FPDFPage_RemoveAnnot","_FPDFPage_RemoveObject","_FPDFPage_SetArtBox","_FPDFPage_SetBleedBox","_FPDFPage_SetCropBox","_FPDFPage_SetMediaBox","_FPDFPage_SetRotation","_FPDFPage_SetTrimBox","_FPDFPage_TransformAnnots","_FPDFPage_TransFormWithClip","_FPDFPageObj_AddMark","_FPDFPageObj_CountMarks","_FPDFPageObj_CreateNewPath","_FPDFPageObj_CreateNewRect","_FPDFPageObj_CreateTextObj","_FPDFPageObj_Destroy","_FPDFPageObj_GetBounds","_FPDFPageObj_GetClipPath","_FPDFPageObj_GetDashArray","_FPDFPageObj_GetDashCount","_FPDFPageObj_GetDashPhase","_FPDFPageObj_GetFillColor","_FPDFPageObj_GetIsActive","_FPDFPageObj_GetLineCap","_FPDFPageObj_GetLineJoin","_FPDFPageObj_GetMark","_FPDFPageObj_GetMarkedContentID","_FPDFPageObj_GetMatrix","_FPDFPageObj_GetRotatedBounds","_FPDFPageObj_GetStrokeColor","_FPDFPageObj_GetStrokeWidth","_FPDFPageObj_GetType","_FPDFPageObj_HasTransparency","_FPDFPageObj_NewImageObj","_FPDFPageObj_NewTextObj","_FPDFPageObj_RemoveMark","_FPDFPageObj_SetBlendMode","_FPDFPageObj_SetDashArray","_FPDFPageObj_SetDashPhase","_FPDFPageObj_SetFillColor","_FPDFPageObj_SetIsActive","_FPDFPageObj_SetLineCap","_FPDFPageObj_SetLineJoin","_FPDFPageObj_SetMatrix","_FPDFPageObj_SetStrokeColor","_FPDFPageObj_SetStrokeWidth","_FPDFPageObj_Transform","_FPDFPageObj_TransformClipPath","_FPDFPageObj_TransformF","_FPDFPageObjMark_CountParams","_FPDFPageObjMark_GetName","_FPDFPageObjMark_GetParamBlobValue","_FPDFPageObjMark_GetParamFloatValue","_FPDFPageObjMark_GetParamIntValue","_FPDFPageObjMark_GetParamKey","_FPDFPageObjMark_GetParamStringValue","_FPDFPageObjMark_GetParamValueType","_FPDFPageObjMark_RemoveParam","_FPDFPageObjMark_SetBlobParam","_FPDFPageObjMark_SetFloatParam","_FPDFPageObjMark_SetIntParam","_FPDFPageObjMark_SetStringParam","_FPDFPath_BezierTo","_FPDFPath_Close","_FPDFPath_CountSegments","_FPDFPath_GetDrawMode","_FPDFPath_GetPathSegment","_FPDFPath_LineTo","_FPDFPath_MoveTo","_FPDFPath_SetDrawMode","_FPDFPathSegment_GetClose","_FPDFPathSegment_GetPoint","_FPDFPathSegment_GetType","_FPDFSignatureObj_GetByteRange","_FPDFSignatureObj_GetContents","_FPDFSignatureObj_GetDocMDPPermission","_FPDFSignatureObj_GetReason","_FPDFSignatureObj_GetSubFilter","_FPDFSignatureObj_GetTime","_FPDFText_ClosePage","_FPDFText_CountChars","_FPDFText_CountRects","_FPDFText_FindClose","_FPDFText_FindNext","_FPDFText_FindPrev","_FPDFText_FindStart","_FPDFText_GetBoundedText","_FPDFText_GetCharAngle","_FPDFText_GetCharBox","_FPDFText_GetCharIndexAtPos","_FPDFText_GetCharIndexFromTextIndex","_FPDFText_GetCharOrigin","_FPDFText_GetFillColor","_FPDFText_GetFontInfo","_FPDFText_GetFontSize","_FPDFText_GetFontWeight","_FPDFText_GetLooseCharBox","_FPDFText_GetMatrix","_FPDFText_GetRect","_FPDFText_GetSchCount","_FPDFText_GetSchResultIndex","_FPDFText_GetStrokeColor","_FPDFText_GetText","_FPDFText_GetTextIndexFromCharIndex","_FPDFText_GetTextObject","_FPDFText_GetUnicode","_FPDFText_HasUnicodeMapError","_FPDFText_IsGenerated","_FPDFText_IsHyphen","_FPDFText_LoadCidType2Font","_FPDFText_LoadFont","_FPDFText_LoadPage","_FPDFText_LoadStandardFont","_FPDFText_SetCharcodes","_FPDFText_SetText","_FPDFTextObj_GetFont","_FPDFTextObj_GetFontSize","_FPDFTextObj_GetRenderedBitmap","_FPDFTextObj_GetText","_FPDFTextObj_GetTextRenderMode","_FPDFTextObj_SetTextRenderMode","_PDFiumExt_CloseFileWriter","_PDFiumExt_CloseFormFillInfo","_PDFiumExt_ExitFormFillEnvironment","_PDFiumExt_GetFileWriterData","_PDFiumExt_GetFileWriterSize","_PDFiumExt_Init","_PDFiumExt_InitFormFillEnvironment","_PDFiumExt_OpenFileWriter","_PDFiumExt_OpenFormFillInfo","_PDFiumExt_SaveAsCopy","_malloc","_free","_memory","___indirect_function_table","onRuntimeInitialized"].forEach(t=>{Object.getOwnPropertyDescriptor(F,t)||Object.defineProperty(F,t,{get:()=>k("You are getting "+t+" on the Promise object, instead of the instance. Use .then() to get called back with the instance, see the MODULARIZE docs in src/settings.js"),set:()=>k("You are setting "+t+" on the Promise object, instead of the instance. Use .then() to get called back with the instance, see the MODULARIZE docs in src/settings.js")})});var f=typeof window=="object",g=typeof importScripts=="function";typeof process=="object"&&typeof process.versions=="object"&&typeof process.versions.node=="string"&&process.type!="renderer";var h=!f&&!0&&!g,b,_=Object.assign({},e),P="./this.program",p="";function y(t){return e.locateFile?e.locateFile(t,p):p+t}var T,E;if(h){if(typeof process=="object"&&typeof b=="function"||typeof window=="object"||typeof importScripts=="function")throw new Error("not compiled for this environment (did you build to HTML and try to run it not on the web, or set ENVIRONMENT to something - like node - and run it someplace else - like on the web?)");E=t=>{if(typeof readbuffer=="function")return new Uint8Array(readbuffer(t));let n=read(t,"binary");return A(typeof n=="object"),n},T=t=>new Promise((n,i)=>{setTimeout(()=>n(E(t)))}),globalThis.clearTimeout??=t=>{},globalThis.setTimeout??=t=>typeof t=="function"?t():k(),typeof print<"u"&&(globalThis.console??={},console.log=print,console.warn=console.error=globalThis.printErr??print)}else if(f||g){if(g?p=self.location.href:typeof document<"u"&&document.currentScript&&(p=document.currentScript.src),l&&(p=l),p.startsWith("blob:")?p="":p=p.substr(0,p.replace(/[?#].*/,"").lastIndexOf("/")+1),!(typeof window=="object"||typeof importScripts=="function"))throw new Error("not compiled for this environment (did you build to HTML and try to run it not on the web, or set ENVIRONMENT to something - like node - and run it someplace else - like on the web?)");g&&(E=t=>{var n=new XMLHttpRequest;return n.open("GET",t,!1),n.responseType="arraybuffer",n.send(null),new Uint8Array(n.response)}),T=t=>(A(!se(t),"readAsync does not work with file:// URLs"),fetch(t,{credentials:"same-origin"}).then(n=>n.ok?n.arrayBuffer():Promise.reject(new Error(n.status+" : "+n.url))))}else throw new Error("environment detection error");var N=e.print||console.log.bind(console),S=e.printErr||console.error.bind(console);Object.assign(e,_),_=null,ka(),e.arguments&&e.arguments,Ve("arguments","arguments_"),e.thisProgram&&(P=e.thisProgram),Ve("thisProgram","thisProgram"),A(typeof e.memoryInitializerPrefixURL>"u","Module.memoryInitializerPrefixURL option was removed, use Module.locateFile instead"),A(typeof e.pthreadMainPrefixURL>"u","Module.pthreadMainPrefixURL option was removed, use Module.locateFile instead"),A(typeof e.cdInitializerPrefixURL>"u","Module.cdInitializerPrefixURL option was removed, use Module.locateFile instead"),A(typeof e.filePackagePrefixURL>"u","Module.filePackagePrefixURL option was removed, use Module.locateFile instead"),A(typeof e.read>"u","Module.read option was removed"),A(typeof e.readAsync>"u","Module.readAsync option was removed (modify readAsync in JS)"),A(typeof e.readBinary>"u","Module.readBinary option was removed (modify readBinary in JS)"),A(typeof e.setWindowTitle>"u","Module.setWindowTitle option was removed (modify emscripten_set_window_title in JS)"),A(typeof e.TOTAL_MEMORY>"u","Module.TOTAL_MEMORY has been renamed Module.INITIAL_MEMORY"),Ve("asm","wasmExports"),Ve("readAsync","readAsync"),Ve("readBinary","readBinary"),Ve("setWindowTitle","setWindowTitle");var w=e.wasmBinary;Ve("wasmBinary","wasmBinary"),typeof WebAssembly!="object"&&S("no native wasm support detected");var C,B=!1;function A(t,n){t||k("Assertion failed"+(n?": "+n:""))}var V,re,Q,fe,O,H,he,Fe;function le(){var t=C.buffer;e.HEAP8=V=new Int8Array(t),e.HEAP16=Q=new Int16Array(t),e.HEAPU8=re=new Uint8Array(t),e.HEAPU16=fe=new Uint16Array(t),e.HEAP32=O=new Int32Array(t),e.HEAPU32=H=new Uint32Array(t),e.HEAPF32=he=new Float32Array(t),e.HEAPF64=Fe=new Float64Array(t)}A(!e.STACK_SIZE,"STACK_SIZE can no longer be set at runtime.  Use -sSTACK_SIZE at link time"),A(typeof Int32Array<"u"&&typeof Float64Array<"u"&&Int32Array.prototype.subarray!=null&&Int32Array.prototype.set!=null,"JS engine does not provide full typed array support"),A(!e.wasmMemory,"Use of `wasmMemory` detected.  Use -sIMPORTED_MEMORY to define wasmMemory externally"),A(!e.INITIAL_MEMORY,"Detected runtime INITIAL_MEMORY setting.  Use -sIMPORTED_MEMORY to define wasmMemory dynamically");function ge(){var t=Rn();A((t&3)==0),t==0&&(t+=4),H[t>>2]=34821223,H[t+4>>2]=2310721022,H[0]=1668509029}function _e(){if(!B){var t=Rn();t==0&&(t+=4);var n=H[t>>2],i=H[t+4>>2];(n!=34821223||i!=2310721022)&&k(`Stack overflow! Stack cookie has been overwritten at ${mt(t)}, expected hex dwords 0x89BACDFE and 0x2135467, but received ${mt(i)} ${mt(n)}`),H[0]!=1668509029&&k("Runtime error: The application has corrupted its heap memory area (address zero)!")}}var Ce=[],Se=[],U=[],L=!1;function M(){var t=e.preRun;t&&(typeof t=="function"&&(t=[t]),t.forEach(X)),Ne(Ce)}function j(){A(!L),L=!0,_e(),!e.noFSInit&&!m.initialized&&m.init(),m.ignorePermissions=!1,Ne(Se)}function z(){_e();var t=e.postRun;t&&(typeof t=="function"&&(t=[t]),t.forEach(ee)),Ne(U)}function X(t){Ce.unshift(t)}function te(t){Se.unshift(t)}function ee(t){U.unshift(t)}A(Math.imul,"This browser does not support Math.imul(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill"),A(Math.fround,"This browser does not support Math.fround(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill"),A(Math.clz32,"This browser does not support Math.clz32(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill"),A(Math.trunc,"This browser does not support Math.trunc(), build with LEGACY_VM_SUPPORT or POLYFILL_OLD_MATH_FUNCTIONS to add in a polyfill");var J=0,Z=null,I=null,R={};function K(t){for(var n=t;;){if(!R[t])return t;t=n+Math.random()}}function W(t){var n;J++,(n=e.monitorRunDependencies)==null||n.call(e,J),t?(A(!R[t]),R[t]=1,Z===null&&typeof setInterval<"u"&&(Z=setInterval(()=>{if(B){clearInterval(Z),Z=null;return}var i=!1;for(var c in R)i||(i=!0,S("still waiting on run dependencies:")),S(`dependency: ${c}`);i&&S("(end of list)")},1e4))):S("warning: run dependency added without ID")}function G(t){var i;if(J--,(i=e.monitorRunDependencies)==null||i.call(e,J),t?(A(R[t]),delete R[t]):S("warning: run dependency removed without ID"),J==0&&(Z!==null&&(clearInterval(Z),Z=null),I)){var n=I;I=null,n()}}function k(t){var i;(i=e.onAbort)==null||i.call(e,t),t="Aborted("+t+")",S(t),B=!0;var n=new WebAssembly.RuntimeError(t);throw u(n),n}var q="data:application/octet-stream;base64,",me=t=>t.startsWith(q),se=t=>t.startsWith("file://");function r(t,n){return(...i)=>{A(L,`native function \\`${t}\\` called before runtime initialization`);var c=qe[t];return A(c,`exported native function \\`${t}\\` not found`),A(i.length<=n,`native function \\`${t}\\` called with ${i.length} args but expects ${n}`),c(...i)}}function ue(){if(e.locateFile){var t="pdfium.wasm";return me(t)?t:y(t)}return h?"pdfium.wasm":new URL("pdfium.wasm",ho.url).href}var ve;function ce(t){if(t==ve&&w)return new Uint8Array(w);if(E)return E(t);throw"both async and sync fetching of the wasm failed"}function xe(t){return w?Promise.resolve().then(()=>ce(t)):T(t).then(n=>new Uint8Array(n),()=>ce(t))}function De(t,n,i){return xe(t).then(c=>WebAssembly.instantiate(c,n)).then(i,c=>{S(`failed to asynchronously prepare wasm: ${c}`),se(ve)&&S(`warning: Loading from a file URI (${ve}) is not supported in most browsers. See https://emscripten.org/docs/getting_started/FAQ.html#how-do-i-run-a-local-webserver-for-testing-why-does-my-program-stall-in-downloading-or-preparing`),k(c)})}function je(t,n,i,c){return!t&&typeof WebAssembly.instantiateStreaming=="function"&&!me(n)&&typeof fetch=="function"?fetch(n,{credentials:"same-origin"}).then(d=>{var D=WebAssembly.instantiateStreaming(d,i);return D.then(c,function(v){return S(`wasm streaming compile failed: ${v}`),S("falling back to ArrayBuffer instantiation"),De(n,i,c)})}):De(n,i,c)}function Je(){return{env:ir,wasi_snapshot_preview1:ir}}function Ft(){var t=Je();function n(d,D){return qe=d.exports,e.wasmExports=qe,C=qe.memory,A(C,"memory not found in wasm exports"),le(),gt=qe.__indirect_function_table,A(gt,"table not found in wasm exports"),te(qe.__wasm_call_ctors),G("wasm-instantiate"),qe}W("wasm-instantiate");var i=e;function c(d){A(e===i,"the Module object should not be replaced during async compilation - perhaps the order of HTML elements is wrong?"),i=null,n(d.instance)}if(e.instantiateWasm)try{return e.instantiateWasm(t,n)}catch(d){S(`Module.instantiateWasm callback failed with error: ${d}`),u(d)}return ve??=ue(),je(w,ve,t,c).catch(u),{}}var ne,we;if((()=>{var t=new Int16Array(1),n=new Int8Array(t.buffer);if(t[0]=25459,n[0]!==115||n[1]!==99)throw"Runtime error: expected the system to be little-endian! (Run with -sSUPPORT_BIG_ENDIAN to bypass)"})(),e.ENVIRONMENT)throw new Error("Module.ENVIRONMENT has been deprecated. To force the environment, use the ENVIRONMENT compile-time option (for example, -sENVIRONMENT=web or -sENVIRONMENT=node)");function Ve(t,n,i=!0){Object.getOwnPropertyDescriptor(e,t)||Object.defineProperty(e,t,{configurable:!0,get(){let c=i?" (the initial value can be provided on Module, but after startup the value is only looked for on a local variable of that name)":"";k(`\\`Module.${t}\\` has been replaced by \\`${n}\\``+c)}})}function ht(t){Object.getOwnPropertyDescriptor(e,t)&&k(`\\`Module.${t}\\` was supplied but \\`${t}\\` not included in INCOMING_MODULE_JS_API`)}function He(t){return t==="FS_createPath"||t==="FS_createDataFile"||t==="FS_createPreloadedFile"||t==="FS_unlink"||t==="addRunDependency"||t==="FS_createLazyFile"||t==="FS_createDevice"||t==="removeRunDependency"}function We(t,n){typeof globalThis<"u"&&!Object.getOwnPropertyDescriptor(globalThis,t)&&Object.defineProperty(globalThis,t,{configurable:!0,get(){n()}})}function ze(t,n){We(t,()=>{wt(`\\`${t}\\` is not longer defined by emscripten. ${n}`)})}ze("buffer","Please use HEAP8.buffer or wasmMemory.buffer"),ze("asm","Please use wasmExports instead");function Le(t){We(t,()=>{var n=`\\`${t}\\` is a library symbol and not included by default; add it to your library.js __deps or to DEFAULT_LIBRARY_FUNCS_TO_INCLUDE on the command line`,i=t;i.startsWith("_")||(i="$"+t),n+=` (e.g. -sDEFAULT_LIBRARY_FUNCS_TO_INCLUDE=\'${i}\')`,He(t)&&(n+=". Alternatively, forcing filesystem support (-sFORCE_FILESYSTEM) can export this for you"),wt(n)}),yt(t)}function yt(t){Object.getOwnPropertyDescriptor(e,t)||Object.defineProperty(e,t,{configurable:!0,get(){var n=`\'${t}\' was not exported. add it to EXPORTED_RUNTIME_METHODS (see the Emscripten FAQ)`;He(t)&&(n+=". Alternatively, forcing filesystem support (-sFORCE_FILESYSTEM) can export this for you"),k(n)}})}var Ne=t=>{t.forEach(n=>n(e))};function at(t,n="i8"){switch(n.endsWith("*")&&(n="*"),n){case"i1":return V[t];case"i8":return V[t];case"i16":return Q[t>>1];case"i32":return O[t>>2];case"i64":k("to do getValue(i64) use WASM_BIGINT");case"float":return he[t>>2];case"double":return Fe[t>>3];case"*":return H[t>>2];default:k(`invalid type for getValue: ${n}`)}}e.noExitRuntime;var mt=t=>(A(typeof t=="number"),t>>>=0,"0x"+t.toString(16).padStart(8,"0"));function nn(t,n,i="i8"){switch(i.endsWith("*")&&(i="*"),i){case"i1":V[t]=n;break;case"i8":V[t]=n;break;case"i16":Q[t>>1]=n;break;case"i32":O[t>>2]=n;break;case"i64":k("to do setValue(i64) use WASM_BIGINT");case"float":he[t>>2]=n;break;case"double":Fe[t>>3]=n;break;case"*":H[t>>2]=n;break;default:k(`invalid type for setValue: ${i}`)}}var Ze=t=>ur(t),it=()=>cr(),wt=t=>{wt.shown||={},wt.shown[t]||(wt.shown[t]=1,S(t))},Zn=typeof TextDecoder<"u"?new TextDecoder:void 0,Ct=(t,n=0,i=NaN)=>{for(var c=n+i,d=n;t[d]&&!(d>=c);)++d;if(d-n>16&&t.buffer&&Zn)return Zn.decode(t.subarray(n,d));for(var D="";n<d;){var v=t[n++];if(!(v&128)){D+=String.fromCharCode(v);continue}var x=t[n++]&63;if((v&224)==192){D+=String.fromCharCode((v&31)<<6|x);continue}var $=t[n++]&63;if((v&240)==224?v=(v&15)<<12|x<<6|$:((v&248)!=240&&wt("Invalid UTF-8 leading byte "+mt(v)+" encountered when deserializing a UTF-8 string in wasm memory to a JS string!"),v=(v&7)<<18|x<<12|$<<6|t[n++]&63),v<65536)D+=String.fromCharCode(v);else{var de=v-65536;D+=String.fromCharCode(55296|de>>10,56320|de&1023)}}return D},St=(t,n)=>(A(typeof t=="number",`UTF8ToString expects a number (got ${typeof t})`),t?Ct(re,t,n):""),vo=(t,n,i,c)=>{k(`Assertion failed: ${St(t)}, at: `+[n?St(n):"unknown filename",i,c?St(c):"unknown function"])};function rn(){A(Re.varargs!=null);var t=O[+Re.varargs>>2];return Re.varargs+=4,t}var Tt=rn,Me={isAbs:t=>t.charAt(0)==="/",splitPath:t=>{var n=/^(\\/?|)([\\s\\S]*?)((?:\\.{1,2}|[^\\/]+?|)(\\.[^.\\/]*|))(?:[\\/]*)$/;return n.exec(t).slice(1)},normalizeArray:(t,n)=>{for(var i=0,c=t.length-1;c>=0;c--){var d=t[c];d==="."?t.splice(c,1):d===".."?(t.splice(c,1),i++):i&&(t.splice(c,1),i--)}if(n)for(;i;i--)t.unshift("..");return t},normalize:t=>{var n=Me.isAbs(t),i=t.substr(-1)==="/";return t=Me.normalizeArray(t.split("/").filter(c=>!!c),!n).join("/"),!t&&!n&&(t="."),t&&i&&(t+="/"),(n?"/":"")+t},dirname:t=>{var n=Me.splitPath(t),i=n[0],c=n[1];return!i&&!c?".":(c&&(c=c.substr(0,c.length-1)),i+c)},basename:t=>{if(t==="/")return"/";t=Me.normalize(t),t=t.replace(/\\/$/,"");var n=t.lastIndexOf("/");return n===-1?t:t.substr(n+1)},join:(...t)=>Me.normalize(t.join("/")),join2:(t,n)=>Me.normalize(t+"/"+n)},Ao=()=>{if(typeof crypto=="object"&&typeof crypto.getRandomValues=="function")return t=>crypto.getRandomValues(t);k("no cryptographic support found for randomDevice. consider polyfilling it if you want to use something insecure like Math.random(), e.g. put this in a --pre-js: var crypto = { getRandomValues: (array) => { for (var i = 0; i < array.length; i++) array[i] = (Math.random()*256)|0 } };")},Yn=t=>(Yn=Ao())(t),Pt={resolve:(...t)=>{for(var n="",i=!1,c=t.length-1;c>=-1&&!i;c--){var d=c>=0?t[c]:m.cwd();if(typeof d!="string")throw new TypeError("Arguments to path.resolve must be strings");if(!d)return"";n=d+"/"+n,i=Me.isAbs(d)}return n=Me.normalizeArray(n.split("/").filter(D=>!!D),!i).join("/"),(i?"/":"")+n||"."},relative:(t,n)=>{t=Pt.resolve(t).substr(1),n=Pt.resolve(n).substr(1);function i(de){for(var Pe=0;Pe<de.length&&de[Pe]==="";Pe++);for(var ye=de.length-1;ye>=0&&de[ye]==="";ye--);return Pe>ye?[]:de.slice(Pe,ye-Pe+1)}for(var c=i(t.split("/")),d=i(n.split("/")),D=Math.min(c.length,d.length),v=D,x=0;x<D;x++)if(c[x]!==d[x]){v=x;break}for(var $=[],x=v;x<c.length;x++)$.push("..");return $=$.concat(d.slice(v)),$.join("/")}},xn=[],Bt=t=>{for(var n=0,i=0;i<t.length;++i){var c=t.charCodeAt(i);c<=127?n++:c<=2047?n+=2:c>=55296&&c<=57343?(n+=4,++i):n+=3}return n},Gn=(t,n,i,c)=>{if(A(typeof t=="string",`stringToUTF8Array expects a string (got ${typeof t})`),!(c>0))return 0;for(var d=i,D=i+c-1,v=0;v<t.length;++v){var x=t.charCodeAt(v);if(x>=55296&&x<=57343){var $=t.charCodeAt(++v);x=65536+((x&1023)<<10)|$&1023}if(x<=127){if(i>=D)break;n[i++]=x}else if(x<=2047){if(i+1>=D)break;n[i++]=192|x>>6,n[i++]=128|x&63}else if(x<=65535){if(i+2>=D)break;n[i++]=224|x>>12,n[i++]=128|x>>6&63,n[i++]=128|x&63}else{if(i+3>=D)break;x>1114111&&wt("Invalid Unicode code point "+mt(x)+" encountered when serializing a JS string to a UTF-8 string in wasm memory! (Valid unicode code points should be in range 0-0x10FFFF)."),n[i++]=240|x>>18,n[i++]=128|x>>12&63,n[i++]=128|x>>6&63,n[i++]=128|x&63}}return n[i]=0,i-d};function qn(t,n,i){var c=Bt(t)+1,d=new Array(c),D=Gn(t,d,0,d.length);return d.length=D,d}var Eo=()=>{if(!xn.length){var t=null;if(typeof window<"u"&&typeof window.prompt=="function"?(t=window.prompt("Input: "),t!==null&&(t+=`\n`)):typeof readline=="function"&&(t=readline(),t&&(t+=`\n`)),!t)return null;xn=qn(t)}return xn.shift()},xt={ttys:[],init(){},shutdown(){},register(t,n){xt.ttys[t]={input:[],output:[],ops:n},m.registerDevice(t,xt.stream_ops)},stream_ops:{open(t){var n=xt.ttys[t.node.rdev];if(!n)throw new m.ErrnoError(43);t.tty=n,t.seekable=!1},close(t){t.tty.ops.fsync(t.tty)},fsync(t){t.tty.ops.fsync(t.tty)},read(t,n,i,c,d){if(!t.tty||!t.tty.ops.get_char)throw new m.ErrnoError(60);for(var D=0,v=0;v<c;v++){var x;try{x=t.tty.ops.get_char(t.tty)}catch{throw new m.ErrnoError(29)}if(x===void 0&&D===0)throw new m.ErrnoError(6);if(x==null)break;D++,n[i+v]=x}return D&&(t.node.timestamp=Date.now()),D},write(t,n,i,c,d){if(!t.tty||!t.tty.ops.put_char)throw new m.ErrnoError(60);try{for(var D=0;D<c;D++)t.tty.ops.put_char(t.tty,n[i+D])}catch{throw new m.ErrnoError(29)}return c&&(t.node.timestamp=Date.now()),D}},default_tty_ops:{get_char(t){return Eo()},put_char(t,n){n===null||n===10?(N(Ct(t.output)),t.output=[]):n!=0&&t.output.push(n)},fsync(t){t.output&&t.output.length>0&&(N(Ct(t.output)),t.output=[])},ioctl_tcgets(t){return{c_iflag:25856,c_oflag:5,c_cflag:191,c_lflag:35387,c_cc:[3,28,127,21,4,0,1,0,17,19,26,0,18,15,23,22,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]}},ioctl_tcsets(t,n,i){return 0},ioctl_tiocgwinsz(t){return[24,80]}},default_tty1_ops:{put_char(t,n){n===null||n===10?(S(Ct(t.output)),t.output=[]):n!=0&&t.output.push(n)},fsync(t){t.output&&t.output.length>0&&(S(Ct(t.output)),t.output=[])}}},wo=(t,n)=>{re.fill(0,t,t+n)},Qn=(t,n)=>(A(n,"alignment argument is required"),Math.ceil(t/n)*n),er=t=>{t=Qn(t,65536);var n=Oa(65536,t);return n&&wo(n,t),n},Ae={ops_table:null,mount(t){return Ae.createNode(null,"/",16895,0)},createNode(t,n,i,c){if(m.isBlkdev(i)||m.isFIFO(i))throw new m.ErrnoError(63);Ae.ops_table||={dir:{node:{getattr:Ae.node_ops.getattr,setattr:Ae.node_ops.setattr,lookup:Ae.node_ops.lookup,mknod:Ae.node_ops.mknod,rename:Ae.node_ops.rename,unlink:Ae.node_ops.unlink,rmdir:Ae.node_ops.rmdir,readdir:Ae.node_ops.readdir,symlink:Ae.node_ops.symlink},stream:{llseek:Ae.stream_ops.llseek}},file:{node:{getattr:Ae.node_ops.getattr,setattr:Ae.node_ops.setattr},stream:{llseek:Ae.stream_ops.llseek,read:Ae.stream_ops.read,write:Ae.stream_ops.write,allocate:Ae.stream_ops.allocate,mmap:Ae.stream_ops.mmap,msync:Ae.stream_ops.msync}},link:{node:{getattr:Ae.node_ops.getattr,setattr:Ae.node_ops.setattr,readlink:Ae.node_ops.readlink},stream:{}},chrdev:{node:{getattr:Ae.node_ops.getattr,setattr:Ae.node_ops.setattr},stream:m.chrdev_stream_ops}};var d=m.createNode(t,n,i,c);return m.isDir(d.mode)?(d.node_ops=Ae.ops_table.dir.node,d.stream_ops=Ae.ops_table.dir.stream,d.contents={}):m.isFile(d.mode)?(d.node_ops=Ae.ops_table.file.node,d.stream_ops=Ae.ops_table.file.stream,d.usedBytes=0,d.contents=null):m.isLink(d.mode)?(d.node_ops=Ae.ops_table.link.node,d.stream_ops=Ae.ops_table.link.stream):m.isChrdev(d.mode)&&(d.node_ops=Ae.ops_table.chrdev.node,d.stream_ops=Ae.ops_table.chrdev.stream),d.timestamp=Date.now(),t&&(t.contents[n]=d,t.timestamp=d.timestamp),d},getFileDataAsTypedArray(t){return t.contents?t.contents.subarray?t.contents.subarray(0,t.usedBytes):new Uint8Array(t.contents):new Uint8Array(0)},expandFileStorage(t,n){var i=t.contents?t.contents.length:0;if(!(i>=n)){var c=1024*1024;n=Math.max(n,i*(i<c?2:1.125)>>>0),i!=0&&(n=Math.max(n,256));var d=t.contents;t.contents=new Uint8Array(n),t.usedBytes>0&&t.contents.set(d.subarray(0,t.usedBytes),0)}},resizeFileStorage(t,n){if(t.usedBytes!=n)if(n==0)t.contents=null,t.usedBytes=0;else{var i=t.contents;t.contents=new Uint8Array(n),i&&t.contents.set(i.subarray(0,Math.min(n,t.usedBytes))),t.usedBytes=n}},node_ops:{getattr(t){var n={};return n.dev=m.isChrdev(t.mode)?t.id:1,n.ino=t.id,n.mode=t.mode,n.nlink=1,n.uid=0,n.gid=0,n.rdev=t.rdev,m.isDir(t.mode)?n.size=4096:m.isFile(t.mode)?n.size=t.usedBytes:m.isLink(t.mode)?n.size=t.link.length:n.size=0,n.atime=new Date(t.timestamp),n.mtime=new Date(t.timestamp),n.ctime=new Date(t.timestamp),n.blksize=4096,n.blocks=Math.ceil(n.size/n.blksize),n},setattr(t,n){n.mode!==void 0&&(t.mode=n.mode),n.timestamp!==void 0&&(t.timestamp=n.timestamp),n.size!==void 0&&Ae.resizeFileStorage(t,n.size)},lookup(t,n){throw m.genericErrors[44]},mknod(t,n,i,c){return Ae.createNode(t,n,i,c)},rename(t,n,i){if(m.isDir(t.mode)){var c;try{c=m.lookupNode(n,i)}catch{}if(c)for(var d in c.contents)throw new m.ErrnoError(55)}delete t.parent.contents[t.name],t.parent.timestamp=Date.now(),t.name=i,n.contents[i]=t,n.timestamp=t.parent.timestamp},unlink(t,n){delete t.contents[n],t.timestamp=Date.now()},rmdir(t,n){var i=m.lookupNode(t,n);for(var c in i.contents)throw new m.ErrnoError(55);delete t.contents[n],t.timestamp=Date.now()},readdir(t){var n=[".",".."];for(var i of Object.keys(t.contents))n.push(i);return n},symlink(t,n,i){var c=Ae.createNode(t,n,41471,0);return c.link=i,c},readlink(t){if(!m.isLink(t.mode))throw new m.ErrnoError(28);return t.link}},stream_ops:{read(t,n,i,c,d){var D=t.node.contents;if(d>=t.node.usedBytes)return 0;var v=Math.min(t.node.usedBytes-d,c);if(A(v>=0),v>8&&D.subarray)n.set(D.subarray(d,d+v),i);else for(var x=0;x<v;x++)n[i+x]=D[d+x];return v},write(t,n,i,c,d,D){if(A(!(n instanceof ArrayBuffer)),n.buffer===V.buffer&&(D=!1),!c)return 0;var v=t.node;if(v.timestamp=Date.now(),n.subarray&&(!v.contents||v.contents.subarray)){if(D)return A(d===0,"canOwn must imply no weird position inside the file"),v.contents=n.subarray(i,i+c),v.usedBytes=c,c;if(v.usedBytes===0&&d===0)return v.contents=n.slice(i,i+c),v.usedBytes=c,c;if(d+c<=v.usedBytes)return v.contents.set(n.subarray(i,i+c),d),c}if(Ae.expandFileStorage(v,d+c),v.contents.subarray&&n.subarray)v.contents.set(n.subarray(i,i+c),d);else for(var x=0;x<c;x++)v.contents[d+x]=n[i+x];return v.usedBytes=Math.max(v.usedBytes,d+c),c},llseek(t,n,i){var c=n;if(i===1?c+=t.position:i===2&&m.isFile(t.node.mode)&&(c+=t.node.usedBytes),c<0)throw new m.ErrnoError(28);return c},allocate(t,n,i){Ae.expandFileStorage(t.node,n+i),t.node.usedBytes=Math.max(t.node.usedBytes,n+i)},mmap(t,n,i,c,d){if(!m.isFile(t.node.mode))throw new m.ErrnoError(43);var D,v,x=t.node.contents;if(!(d&2)&&x&&x.buffer===V.buffer)v=!1,D=x.byteOffset;else{if(v=!0,D=er(n),!D)throw new m.ErrnoError(48);x&&((i>0||i+n<x.length)&&(x.subarray?x=x.subarray(i,i+n):x=Array.prototype.slice.call(x,i,i+n)),V.set(x,D))}return{ptr:D,allocated:v}},msync(t,n,i,c,d){return Ae.stream_ops.write(t,n,0,c,i,!1),0}}},So=(t,n,i,c)=>{var d=K(`al ${t}`);T(t).then(D=>{A(D,`Loading data file "${t}" failed (no arrayBuffer).`),n(new Uint8Array(D)),d&&G(d)},D=>{if(i)i();else throw`Loading data file "${t}" failed.`}),d&&W(d)},xo=(t,n,i,c,d,D)=>{m.createDataFile(t,n,i,c,d,D)},Go=e.preloadPlugins||[],ko=(t,n,i,c)=>{typeof Browser<"u"&&Browser.init();var d=!1;return Go.forEach(D=>{d||D.canHandle(n)&&(D.handle(t,n,i,c),d=!0)}),d},Co=(t,n,i,c,d,D,v,x,$,de)=>{var Pe=n?Pt.resolve(Me.join2(t,n)):t,ye=K(`cp ${Pe}`);function pe(oe){function be(Ue){de==null||de(),x||xo(t,n,Ue,c,d,$),D==null||D(),G(ye)}ko(oe,Pe,be,()=>{v==null||v(),G(ye)})||be(oe)}W(ye),typeof i=="string"?So(i,pe,v):pe(i)},To=t=>{var n={r:0,"r+":2,w:577,"w+":578,a:1089,"a+":1090},i=n[t];if(typeof i>"u")throw new Error(`Unknown file open mode: ${t}`);return i},kn=(t,n)=>{var i=0;return t&&(i|=365),n&&(i|=146),i},Oo=t=>St(Ca(t)),tr={EPERM:63,ENOENT:44,ESRCH:71,EINTR:27,EIO:29,ENXIO:60,E2BIG:1,ENOEXEC:45,EBADF:8,ECHILD:12,EAGAIN:6,EWOULDBLOCK:6,ENOMEM:48,EACCES:2,EFAULT:21,ENOTBLK:105,EBUSY:10,EEXIST:20,EXDEV:75,ENODEV:43,ENOTDIR:54,EISDIR:31,EINVAL:28,ENFILE:41,EMFILE:33,ENOTTY:59,ETXTBSY:74,EFBIG:22,ENOSPC:51,ESPIPE:70,EROFS:69,EMLINK:34,EPIPE:64,EDOM:18,ERANGE:68,ENOMSG:49,EIDRM:24,ECHRNG:106,EL2NSYNC:156,EL3HLT:107,EL3RST:108,ELNRNG:109,EUNATCH:110,ENOCSI:111,EL2HLT:112,EDEADLK:16,ENOLCK:46,EBADE:113,EBADR:114,EXFULL:115,ENOANO:104,EBADRQC:103,EBADSLT:102,EDEADLOCK:16,EBFONT:101,ENOSTR:100,ENODATA:116,ETIME:117,ENOSR:118,ENONET:119,ENOPKG:120,EREMOTE:121,ENOLINK:47,EADV:122,ESRMNT:123,ECOMM:124,EPROTO:65,EMULTIHOP:36,EDOTDOT:125,EBADMSG:9,ENOTUNIQ:126,EBADFD:127,EREMCHG:128,ELIBACC:129,ELIBBAD:130,ELIBSCN:131,ELIBMAX:132,ELIBEXEC:133,ENOSYS:52,ENOTEMPTY:55,ENAMETOOLONG:37,ELOOP:32,EOPNOTSUPP:138,EPFNOSUPPORT:139,ECONNRESET:15,ENOBUFS:42,EAFNOSUPPORT:5,EPROTOTYPE:67,ENOTSOCK:57,ENOPROTOOPT:50,ESHUTDOWN:140,ECONNREFUSED:14,EADDRINUSE:3,ECONNABORTED:13,ENETUNREACH:40,ENETDOWN:38,ETIMEDOUT:73,EHOSTDOWN:142,EHOSTUNREACH:23,EINPROGRESS:26,EALREADY:7,EDESTADDRREQ:17,EMSGSIZE:35,EPROTONOSUPPORT:66,ESOCKTNOSUPPORT:137,EADDRNOTAVAIL:4,ENETRESET:39,EISCONN:30,ENOTCONN:53,ETOOMANYREFS:141,EUSERS:136,EDQUOT:19,ESTALE:72,ENOTSUP:138,ENOMEDIUM:148,EILSEQ:25,EOVERFLOW:61,ECANCELED:11,ENOTRECOVERABLE:56,EOWNERDEAD:62,ESTRPIPE:135},m={root:null,mounts:[],devices:{},streams:[],nextInode:1,nameTable:null,currentPath:"/",initialized:!1,ignorePermissions:!0,ErrnoError:class extends Error{constructor(t){super(L?Oo(t):""),this.name="ErrnoError",this.errno=t;for(var n in tr)if(tr[n]===t){this.code=n;break}}},genericErrors:{},filesystems:null,syncFSRequests:0,readFiles:{},FSStream:class{constructor(){this.shared={}}get object(){return this.node}set object(t){this.node=t}get isRead(){return(this.flags&2097155)!==1}get isWrite(){return(this.flags&2097155)!==0}get isAppend(){return this.flags&1024}get flags(){return this.shared.flags}set flags(t){this.shared.flags=t}get position(){return this.shared.position}set position(t){this.shared.position=t}},FSNode:class{constructor(t,n,i,c){t||(t=this),this.parent=t,this.mount=t.mount,this.mounted=null,this.id=m.nextInode++,this.name=n,this.mode=i,this.node_ops={},this.stream_ops={},this.rdev=c,this.readMode=365,this.writeMode=146}get read(){return(this.mode&this.readMode)===this.readMode}set read(t){t?this.mode|=this.readMode:this.mode&=~this.readMode}get write(){return(this.mode&this.writeMode)===this.writeMode}set write(t){t?this.mode|=this.writeMode:this.mode&=~this.writeMode}get isFolder(){return m.isDir(this.mode)}get isDevice(){return m.isChrdev(this.mode)}},lookupPath(t,n={}){if(t=Pt.resolve(t),!t)return{path:"",node:null};var i={follow_mount:!0,recurse_count:0};if(n=Object.assign(i,n),n.recurse_count>8)throw new m.ErrnoError(32);for(var c=t.split("/").filter(ye=>!!ye),d=m.root,D="/",v=0;v<c.length;v++){var x=v===c.length-1;if(x&&n.parent)break;if(d=m.lookupNode(d,c[v]),D=Me.join2(D,c[v]),m.isMountpoint(d)&&(!x||x&&n.follow_mount)&&(d=d.mounted.root),!x||n.follow)for(var $=0;m.isLink(d.mode);){var de=m.readlink(D);D=Pt.resolve(Me.dirname(D),de);var Pe=m.lookupPath(D,{recurse_count:n.recurse_count+1});if(d=Pe.node,$++>40)throw new m.ErrnoError(32)}}return{path:D,node:d}},getPath(t){for(var n;;){if(m.isRoot(t)){var i=t.mount.mountpoint;return n?i[i.length-1]!=="/"?`${i}/${n}`:i+n:i}n=n?`${t.name}/${n}`:t.name,t=t.parent}},hashName(t,n){for(var i=0,c=0;c<n.length;c++)i=(i<<5)-i+n.charCodeAt(c)|0;return(t+i>>>0)%m.nameTable.length},hashAddNode(t){var n=m.hashName(t.parent.id,t.name);t.name_next=m.nameTable[n],m.nameTable[n]=t},hashRemoveNode(t){var n=m.hashName(t.parent.id,t.name);if(m.nameTable[n]===t)m.nameTable[n]=t.name_next;else for(var i=m.nameTable[n];i;){if(i.name_next===t){i.name_next=t.name_next;break}i=i.name_next}},lookupNode(t,n){var i=m.mayLookup(t);if(i)throw new m.ErrnoError(i);for(var c=m.hashName(t.id,n),d=m.nameTable[c];d;d=d.name_next){var D=d.name;if(d.parent.id===t.id&&D===n)return d}return m.lookup(t,n)},createNode(t,n,i,c){A(typeof t=="object");var d=new m.FSNode(t,n,i,c);return m.hashAddNode(d),d},destroyNode(t){m.hashRemoveNode(t)},isRoot(t){return t===t.parent},isMountpoint(t){return!!t.mounted},isFile(t){return(t&61440)===32768},isDir(t){return(t&61440)===16384},isLink(t){return(t&61440)===40960},isChrdev(t){return(t&61440)===8192},isBlkdev(t){return(t&61440)===24576},isFIFO(t){return(t&61440)===4096},isSocket(t){return(t&49152)===49152},flagsToPermissionString(t){var n=["r","w","rw"][t&3];return t&512&&(n+="w"),n},nodePermissions(t,n){return m.ignorePermissions?0:n.includes("r")&&!(t.mode&292)||n.includes("w")&&!(t.mode&146)||n.includes("x")&&!(t.mode&73)?2:0},mayLookup(t){if(!m.isDir(t.mode))return 54;var n=m.nodePermissions(t,"x");return n||(t.node_ops.lookup?0:2)},mayCreate(t,n){try{var i=m.lookupNode(t,n);return 20}catch{}return m.nodePermissions(t,"wx")},mayDelete(t,n,i){var c;try{c=m.lookupNode(t,n)}catch(D){return D.errno}var d=m.nodePermissions(t,"wx");if(d)return d;if(i){if(!m.isDir(c.mode))return 54;if(m.isRoot(c)||m.getPath(c)===m.cwd())return 10}else if(m.isDir(c.mode))return 31;return 0},mayOpen(t,n){return t?m.isLink(t.mode)?32:m.isDir(t.mode)&&(m.flagsToPermissionString(n)!=="r"||n&512)?31:m.nodePermissions(t,m.flagsToPermissionString(n)):44},MAX_OPEN_FDS:4096,nextfd(){for(var t=0;t<=m.MAX_OPEN_FDS;t++)if(!m.streams[t])return t;throw new m.ErrnoError(33)},getStreamChecked(t){var n=m.getStream(t);if(!n)throw new m.ErrnoError(8);return n},getStream:t=>m.streams[t],createStream(t,n=-1){return A(n>=-1),t=Object.assign(new m.FSStream,t),n==-1&&(n=m.nextfd()),t.fd=n,m.streams[n]=t,t},closeStream(t){m.streams[t]=null},dupStream(t,n=-1){var c,d;var i=m.createStream(t,n);return(d=(c=i.stream_ops)==null?void 0:c.dup)==null||d.call(c,i),i},chrdev_stream_ops:{open(t){var i,c;var n=m.getDevice(t.node.rdev);t.stream_ops=n.stream_ops,(c=(i=t.stream_ops).open)==null||c.call(i,t)},llseek(){throw new m.ErrnoError(70)}},major:t=>t>>8,minor:t=>t&255,makedev:(t,n)=>t<<8|n,registerDevice(t,n){m.devices[t]={stream_ops:n}},getDevice:t=>m.devices[t],getMounts(t){for(var n=[],i=[t];i.length;){var c=i.pop();n.push(c),i.push(...c.mounts)}return n},syncfs(t,n){typeof t=="function"&&(n=t,t=!1),m.syncFSRequests++,m.syncFSRequests>1&&S(`warning: ${m.syncFSRequests} FS.syncfs operations in flight at once, probably just doing extra work`);var i=m.getMounts(m.root.mount),c=0;function d(v){return A(m.syncFSRequests>0),m.syncFSRequests--,n(v)}function D(v){if(v)return D.errored?void 0:(D.errored=!0,d(v));++c>=i.length&&d(null)}i.forEach(v=>{if(!v.type.syncfs)return D(null);v.type.syncfs(v,t,D)})},mount(t,n,i){if(typeof t=="string")throw t;var c=i==="/",d=!i,D;if(c&&m.root)throw new m.ErrnoError(10);if(!c&&!d){var v=m.lookupPath(i,{follow_mount:!1});if(i=v.path,D=v.node,m.isMountpoint(D))throw new m.ErrnoError(10);if(!m.isDir(D.mode))throw new m.ErrnoError(54)}var x={type:t,opts:n,mountpoint:i,mounts:[]},$=t.mount(x);return $.mount=x,x.root=$,c?m.root=$:D&&(D.mounted=x,D.mount&&D.mount.mounts.push(x)),$},unmount(t){var n=m.lookupPath(t,{follow_mount:!1});if(!m.isMountpoint(n.node))throw new m.ErrnoError(28);var i=n.node,c=i.mounted,d=m.getMounts(c);Object.keys(m.nameTable).forEach(v=>{for(var x=m.nameTable[v];x;){var $=x.name_next;d.includes(x.mount)&&m.destroyNode(x),x=$}}),i.mounted=null;var D=i.mount.mounts.indexOf(c);A(D!==-1),i.mount.mounts.splice(D,1)},lookup(t,n){return t.node_ops.lookup(t,n)},mknod(t,n,i){var c=m.lookupPath(t,{parent:!0}),d=c.node,D=Me.basename(t);if(!D||D==="."||D==="..")throw new m.ErrnoError(28);var v=m.mayCreate(d,D);if(v)throw new m.ErrnoError(v);if(!d.node_ops.mknod)throw new m.ErrnoError(63);return d.node_ops.mknod(d,D,n,i)},create(t,n){return n=n!==void 0?n:438,n&=4095,n|=32768,m.mknod(t,n,0)},mkdir(t,n){return n=n!==void 0?n:511,n&=1023,n|=16384,m.mknod(t,n,0)},mkdirTree(t,n){for(var i=t.split("/"),c="",d=0;d<i.length;++d)if(i[d]){c+="/"+i[d];try{m.mkdir(c,n)}catch(D){if(D.errno!=20)throw D}}},mkdev(t,n,i){return typeof i>"u"&&(i=n,n=438),n|=8192,m.mknod(t,n,i)},symlink(t,n){if(!Pt.resolve(t))throw new m.ErrnoError(44);var i=m.lookupPath(n,{parent:!0}),c=i.node;if(!c)throw new m.ErrnoError(44);var d=Me.basename(n),D=m.mayCreate(c,d);if(D)throw new m.ErrnoError(D);if(!c.node_ops.symlink)throw new m.ErrnoError(63);return c.node_ops.symlink(c,d,t)},rename(t,n){var i=Me.dirname(t),c=Me.dirname(n),d=Me.basename(t),D=Me.basename(n),v,x,$;if(v=m.lookupPath(t,{parent:!0}),x=v.node,v=m.lookupPath(n,{parent:!0}),$=v.node,!x||!$)throw new m.ErrnoError(44);if(x.mount!==$.mount)throw new m.ErrnoError(75);var de=m.lookupNode(x,d),Pe=Pt.relative(t,c);if(Pe.charAt(0)!==".")throw new m.ErrnoError(28);if(Pe=Pt.relative(n,i),Pe.charAt(0)!==".")throw new m.ErrnoError(55);var ye;try{ye=m.lookupNode($,D)}catch{}if(de!==ye){var pe=m.isDir(de.mode),oe=m.mayDelete(x,d,pe);if(oe)throw new m.ErrnoError(oe);if(oe=ye?m.mayDelete($,D,pe):m.mayCreate($,D),oe)throw new m.ErrnoError(oe);if(!x.node_ops.rename)throw new m.ErrnoError(63);if(m.isMountpoint(de)||ye&&m.isMountpoint(ye))throw new m.ErrnoError(10);if($!==x&&(oe=m.nodePermissions(x,"w"),oe))throw new m.ErrnoError(oe);m.hashRemoveNode(de);try{x.node_ops.rename(de,$,D),de.parent=$}catch(be){throw be}finally{m.hashAddNode(de)}}},rmdir(t){var n=m.lookupPath(t,{parent:!0}),i=n.node,c=Me.basename(t),d=m.lookupNode(i,c),D=m.mayDelete(i,c,!0);if(D)throw new m.ErrnoError(D);if(!i.node_ops.rmdir)throw new m.ErrnoError(63);if(m.isMountpoint(d))throw new m.ErrnoError(10);i.node_ops.rmdir(i,c),m.destroyNode(d)},readdir(t){var n=m.lookupPath(t,{follow:!0}),i=n.node;if(!i.node_ops.readdir)throw new m.ErrnoError(54);return i.node_ops.readdir(i)},unlink(t){var n=m.lookupPath(t,{parent:!0}),i=n.node;if(!i)throw new m.ErrnoError(44);var c=Me.basename(t),d=m.lookupNode(i,c),D=m.mayDelete(i,c,!1);if(D)throw new m.ErrnoError(D);if(!i.node_ops.unlink)throw new m.ErrnoError(63);if(m.isMountpoint(d))throw new m.ErrnoError(10);i.node_ops.unlink(i,c),m.destroyNode(d)},readlink(t){var n=m.lookupPath(t),i=n.node;if(!i)throw new m.ErrnoError(44);if(!i.node_ops.readlink)throw new m.ErrnoError(28);return Pt.resolve(m.getPath(i.parent),i.node_ops.readlink(i))},stat(t,n){var i=m.lookupPath(t,{follow:!n}),c=i.node;if(!c)throw new m.ErrnoError(44);if(!c.node_ops.getattr)throw new m.ErrnoError(63);return c.node_ops.getattr(c)},lstat(t){return m.stat(t,!0)},chmod(t,n,i){var c;if(typeof t=="string"){var d=m.lookupPath(t,{follow:!i});c=d.node}else c=t;if(!c.node_ops.setattr)throw new m.ErrnoError(63);c.node_ops.setattr(c,{mode:n&4095|c.mode&-4096,timestamp:Date.now()})},lchmod(t,n){m.chmod(t,n,!0)},fchmod(t,n){var i=m.getStreamChecked(t);m.chmod(i.node,n)},chown(t,n,i,c){var d;if(typeof t=="string"){var D=m.lookupPath(t,{follow:!c});d=D.node}else d=t;if(!d.node_ops.setattr)throw new m.ErrnoError(63);d.node_ops.setattr(d,{timestamp:Date.now()})},lchown(t,n,i){m.chown(t,n,i,!0)},fchown(t,n,i){var c=m.getStreamChecked(t);m.chown(c.node,n,i)},truncate(t,n){if(n<0)throw new m.ErrnoError(28);var i;if(typeof t=="string"){var c=m.lookupPath(t,{follow:!0});i=c.node}else i=t;if(!i.node_ops.setattr)throw new m.ErrnoError(63);if(m.isDir(i.mode))throw new m.ErrnoError(31);if(!m.isFile(i.mode))throw new m.ErrnoError(28);var d=m.nodePermissions(i,"w");if(d)throw new m.ErrnoError(d);i.node_ops.setattr(i,{size:n,timestamp:Date.now()})},ftruncate(t,n){var i=m.getStreamChecked(t);if((i.flags&2097155)===0)throw new m.ErrnoError(28);m.truncate(i.node,n)},utime(t,n,i){var c=m.lookupPath(t,{follow:!0}),d=c.node;d.node_ops.setattr(d,{timestamp:Math.max(n,i)})},open(t,n,i){if(t==="")throw new m.ErrnoError(44);n=typeof n=="string"?To(n):n,n&64?(i=typeof i>"u"?438:i,i=i&4095|32768):i=0;var c;if(typeof t=="object")c=t;else{t=Me.normalize(t);try{var d=m.lookupPath(t,{follow:!(n&131072)});c=d.node}catch{}}var D=!1;if(n&64)if(c){if(n&128)throw new m.ErrnoError(20)}else c=m.mknod(t,i,0),D=!0;if(!c)throw new m.ErrnoError(44);if(m.isChrdev(c.mode)&&(n&=-513),n&65536&&!m.isDir(c.mode))throw new m.ErrnoError(54);if(!D){var v=m.mayOpen(c,n);if(v)throw new m.ErrnoError(v)}n&512&&!D&&m.truncate(c,0),n&=-131713;var x=m.createStream({node:c,path:m.getPath(c),flags:n,seekable:!0,position:0,stream_ops:c.stream_ops,ungotten:[],error:!1});return x.stream_ops.open&&x.stream_ops.open(x),e.logReadFiles&&!(n&1)&&(t in m.readFiles||(m.readFiles[t]=1)),x},close(t){if(m.isClosed(t))throw new m.ErrnoError(8);t.getdents&&(t.getdents=null);try{t.stream_ops.close&&t.stream_ops.close(t)}catch(n){throw n}finally{m.closeStream(t.fd)}t.fd=null},isClosed(t){return t.fd===null},llseek(t,n,i){if(m.isClosed(t))throw new m.ErrnoError(8);if(!t.seekable||!t.stream_ops.llseek)throw new m.ErrnoError(70);if(i!=0&&i!=1&&i!=2)throw new m.ErrnoError(28);return t.position=t.stream_ops.llseek(t,n,i),t.ungotten=[],t.position},read(t,n,i,c,d){if(A(i>=0),c<0||d<0)throw new m.ErrnoError(28);if(m.isClosed(t))throw new m.ErrnoError(8);if((t.flags&2097155)===1)throw new m.ErrnoError(8);if(m.isDir(t.node.mode))throw new m.ErrnoError(31);if(!t.stream_ops.read)throw new m.ErrnoError(28);var D=typeof d<"u";if(!D)d=t.position;else if(!t.seekable)throw new m.ErrnoError(70);var v=t.stream_ops.read(t,n,i,c,d);return D||(t.position+=v),v},write(t,n,i,c,d,D){if(A(i>=0),c<0||d<0)throw new m.ErrnoError(28);if(m.isClosed(t))throw new m.ErrnoError(8);if((t.flags&2097155)===0)throw new m.ErrnoError(8);if(m.isDir(t.node.mode))throw new m.ErrnoError(31);if(!t.stream_ops.write)throw new m.ErrnoError(28);t.seekable&&t.flags&1024&&m.llseek(t,0,2);var v=typeof d<"u";if(!v)d=t.position;else if(!t.seekable)throw new m.ErrnoError(70);var x=t.stream_ops.write(t,n,i,c,d,D);return v||(t.position+=x),x},allocate(t,n,i){if(m.isClosed(t))throw new m.ErrnoError(8);if(n<0||i<=0)throw new m.ErrnoError(28);if((t.flags&2097155)===0)throw new m.ErrnoError(8);if(!m.isFile(t.node.mode)&&!m.isDir(t.node.mode))throw new m.ErrnoError(43);if(!t.stream_ops.allocate)throw new m.ErrnoError(138);t.stream_ops.allocate(t,n,i)},mmap(t,n,i,c,d){if((c&2)!==0&&(d&2)===0&&(t.flags&2097155)!==2)throw new m.ErrnoError(2);if((t.flags&2097155)===1)throw new m.ErrnoError(2);if(!t.stream_ops.mmap)throw new m.ErrnoError(43);if(!n)throw new m.ErrnoError(28);return t.stream_ops.mmap(t,n,i,c,d)},msync(t,n,i,c,d){return A(i>=0),t.stream_ops.msync?t.stream_ops.msync(t,n,i,c,d):0},ioctl(t,n,i){if(!t.stream_ops.ioctl)throw new m.ErrnoError(59);return t.stream_ops.ioctl(t,n,i)},readFile(t,n={}){if(n.flags=n.flags||0,n.encoding=n.encoding||"binary",n.encoding!=="utf8"&&n.encoding!=="binary")throw new Error(`Invalid encoding type "${n.encoding}"`);var i,c=m.open(t,n.flags),d=m.stat(t),D=d.size,v=new Uint8Array(D);return m.read(c,v,0,D,0),n.encoding==="utf8"?i=Ct(v):n.encoding==="binary"&&(i=v),m.close(c),i},writeFile(t,n,i={}){i.flags=i.flags||577;var c=m.open(t,i.flags,i.mode);if(typeof n=="string"){var d=new Uint8Array(Bt(n)+1),D=Gn(n,d,0,d.length);m.write(c,d,0,D,void 0,i.canOwn)}else if(ArrayBuffer.isView(n))m.write(c,n,0,n.byteLength,void 0,i.canOwn);else throw new Error("Unsupported data type");m.close(c)},cwd:()=>m.currentPath,chdir(t){var n=m.lookupPath(t,{follow:!0});if(n.node===null)throw new m.ErrnoError(44);if(!m.isDir(n.node.mode))throw new m.ErrnoError(54);var i=m.nodePermissions(n.node,"x");if(i)throw new m.ErrnoError(i);m.currentPath=n.path},createDefaultDirectories(){m.mkdir("/tmp"),m.mkdir("/home"),m.mkdir("/home/web_user")},createDefaultDevices(){m.mkdir("/dev"),m.registerDevice(m.makedev(1,3),{read:()=>0,write:(c,d,D,v,x)=>v}),m.mkdev("/dev/null",m.makedev(1,3)),xt.register(m.makedev(5,0),xt.default_tty_ops),xt.register(m.makedev(6,0),xt.default_tty1_ops),m.mkdev("/dev/tty",m.makedev(5,0)),m.mkdev("/dev/tty1",m.makedev(6,0));var t=new Uint8Array(1024),n=0,i=()=>(n===0&&(n=Yn(t).byteLength),t[--n]);m.createDevice("/dev","random",i),m.createDevice("/dev","urandom",i),m.mkdir("/dev/shm"),m.mkdir("/dev/shm/tmp")},createSpecialDirectories(){m.mkdir("/proc");var t=m.mkdir("/proc/self");m.mkdir("/proc/self/fd"),m.mount({mount(){var n=m.createNode(t,"fd",16895,73);return n.node_ops={lookup(i,c){var d=+c,D=m.getStreamChecked(d),v={parent:null,mount:{mountpoint:"fake"},node_ops:{readlink:()=>D.path}};return v.parent=v,v}},n}},{},"/proc/self/fd")},createStandardStreams(t,n,i){t?m.createDevice("/dev","stdin",t):m.symlink("/dev/tty","/dev/stdin"),n?m.createDevice("/dev","stdout",null,n):m.symlink("/dev/tty","/dev/stdout"),i?m.createDevice("/dev","stderr",null,i):m.symlink("/dev/tty1","/dev/stderr");var c=m.open("/dev/stdin",0),d=m.open("/dev/stdout",1),D=m.open("/dev/stderr",1);A(c.fd===0,`invalid handle for stdin (${c.fd})`),A(d.fd===1,`invalid handle for stdout (${d.fd})`),A(D.fd===2,`invalid handle for stderr (${D.fd})`)},staticInit(){[44].forEach(t=>{m.genericErrors[t]=new m.ErrnoError(t),m.genericErrors[t].stack="<generic error, no stack>"}),m.nameTable=new Array(4096),m.mount(Ae,{},"/"),m.createDefaultDirectories(),m.createDefaultDevices(),m.createSpecialDirectories(),m.filesystems={MEMFS:Ae}},init(t,n,i){A(!m.initialized,"FS.init was previously called. If you want to initialize later with custom parameters, remove any earlier calls (note that one is automatically added to the generated code)"),m.initialized=!0,t??=e.stdin,n??=e.stdout,i??=e.stderr,m.createStandardStreams(t,n,i)},quit(){m.initialized=!1,Ta(0);for(var t=0;t<m.streams.length;t++){var n=m.streams[t];n&&m.close(n)}},findObject(t,n){var i=m.analyzePath(t,n);return i.exists?i.object:null},analyzePath(t,n){try{var i=m.lookupPath(t,{follow:!n});t=i.path}catch{}var c={isRoot:!1,exists:!1,error:0,name:null,path:null,object:null,parentExists:!1,parentPath:null,parentObject:null};try{var i=m.lookupPath(t,{parent:!0});c.parentExists=!0,c.parentPath=i.path,c.parentObject=i.node,c.name=Me.basename(t),i=m.lookupPath(t,{follow:!n}),c.exists=!0,c.path=i.path,c.object=i.node,c.name=i.node.name,c.isRoot=i.path==="/"}catch(d){c.error=d.errno}return c},createPath(t,n,i,c){t=typeof t=="string"?t:m.getPath(t);for(var d=n.split("/").reverse();d.length;){var D=d.pop();if(D){var v=Me.join2(t,D);try{m.mkdir(v)}catch{}t=v}}return v},createFile(t,n,i,c,d){var D=Me.join2(typeof t=="string"?t:m.getPath(t),n),v=kn(c,d);return m.create(D,v)},createDataFile(t,n,i,c,d,D){var v=n;t&&(t=typeof t=="string"?t:m.getPath(t),v=n?Me.join2(t,n):t);var x=kn(c,d),$=m.create(v,x);if(i){if(typeof i=="string"){for(var de=new Array(i.length),Pe=0,ye=i.length;Pe<ye;++Pe)de[Pe]=i.charCodeAt(Pe);i=de}m.chmod($,x|146);var pe=m.open($,577);m.write(pe,i,0,i.length,0,D),m.close(pe),m.chmod($,x)}},createDevice(t,n,i,c){var d=Me.join2(typeof t=="string"?t:m.getPath(t),n),D=kn(!!i,!!c);m.createDevice.major??=64;var v=m.makedev(m.createDevice.major++,0);return m.registerDevice(v,{open(x){x.seekable=!1},close(x){var $;($=c==null?void 0:c.buffer)!=null&&$.length&&c(10)},read(x,$,de,Pe,ye){for(var pe=0,oe=0;oe<Pe;oe++){var be;try{be=i()}catch{throw new m.ErrnoError(29)}if(be===void 0&&pe===0)throw new m.ErrnoError(6);if(be==null)break;pe++,$[de+oe]=be}return pe&&(x.node.timestamp=Date.now()),pe},write(x,$,de,Pe,ye){for(var pe=0;pe<Pe;pe++)try{c($[de+pe])}catch{throw new m.ErrnoError(29)}return Pe&&(x.node.timestamp=Date.now()),pe}}),m.mkdev(d,D,v)},forceLoadFile(t){if(t.isDevice||t.isFolder||t.link||t.contents)return!0;if(typeof XMLHttpRequest<"u")throw new Error("Lazy loading should have been performed (contents set) in createLazyFile, but it was not. Lazy loading only works in web workers. Use --embed-file or --preload-file in emcc on the main thread.");try{t.contents=E(t.url),t.usedBytes=t.contents.length}catch{throw new m.ErrnoError(29)}},createLazyFile(t,n,i,c,d){class D{constructor(){this.lengthKnown=!1,this.chunks=[]}get(oe){if(!(oe>this.length-1||oe<0)){var be=oe%this.chunkSize,Ue=oe/this.chunkSize|0;return this.getter(Ue)[be]}}setDataGetter(oe){this.getter=oe}cacheLength(){var oe=new XMLHttpRequest;if(oe.open("HEAD",i,!1),oe.send(null),!(oe.status>=200&&oe.status<300||oe.status===304))throw new Error("Couldn\'t load "+i+". Status: "+oe.status);var be=Number(oe.getResponseHeader("Content-length")),Ue,st=(Ue=oe.getResponseHeader("Accept-Ranges"))&&Ue==="bytes",Qe=(Ue=oe.getResponseHeader("Content-Encoding"))&&Ue==="gzip",rt=1024*1024;st||(rt=be);var ut=(dt,Ot)=>{if(dt>Ot)throw new Error("invalid range ("+dt+", "+Ot+") or no bytes requested!");if(Ot>be-1)throw new Error("only "+be+" bytes available! programmer error!");var Xe=new XMLHttpRequest;if(Xe.open("GET",i,!1),be!==rt&&Xe.setRequestHeader("Range","bytes="+dt+"-"+Ot),Xe.responseType="arraybuffer",Xe.overrideMimeType&&Xe.overrideMimeType("text/plain; charset=x-user-defined"),Xe.send(null),!(Xe.status>=200&&Xe.status<300||Xe.status===304))throw new Error("Couldn\'t load "+i+". Status: "+Xe.status);return Xe.response!==void 0?new Uint8Array(Xe.response||[]):qn(Xe.responseText||"")},Ut=this;Ut.setDataGetter(dt=>{var Ot=dt*rt,Xe=(dt+1)*rt-1;if(Xe=Math.min(Xe,be-1),typeof Ut.chunks[dt]>"u"&&(Ut.chunks[dt]=ut(Ot,Xe)),typeof Ut.chunks[dt]>"u")throw new Error("doXHR failed!");return Ut.chunks[dt]}),(Qe||!be)&&(rt=be=1,be=this.getter(0).length,rt=be,N("LazyFiles on gzip forces download of the whole file when length is accessed")),this._length=be,this._chunkSize=rt,this.lengthKnown=!0}get length(){return this.lengthKnown||this.cacheLength(),this._length}get chunkSize(){return this.lengthKnown||this.cacheLength(),this._chunkSize}}if(typeof XMLHttpRequest<"u"){if(!g)throw"Cannot do synchronous binary XHRs outside webworkers in modern browsers. Use --embed-file or --preload-file in emcc";var v=new D,x={isDevice:!1,contents:v}}else var x={isDevice:!1,url:i};var $=m.createFile(t,n,x,c,d);x.contents?$.contents=x.contents:x.url&&($.contents=null,$.url=x.url),Object.defineProperties($,{usedBytes:{get:function(){return this.contents.length}}});var de={},Pe=Object.keys($.stream_ops);Pe.forEach(pe=>{var oe=$.stream_ops[pe];de[pe]=(...be)=>(m.forceLoadFile($),oe(...be))});function ye(pe,oe,be,Ue,st){var Qe=pe.node.contents;if(st>=Qe.length)return 0;var rt=Math.min(Qe.length-st,Ue);if(A(rt>=0),Qe.slice)for(var ut=0;ut<rt;ut++)oe[be+ut]=Qe[st+ut];else for(var ut=0;ut<rt;ut++)oe[be+ut]=Qe.get(st+ut);return rt}return de.read=(pe,oe,be,Ue,st)=>(m.forceLoadFile($),ye(pe,oe,be,Ue,st)),de.mmap=(pe,oe,be,Ue,st)=>{m.forceLoadFile($);var Qe=er(oe);if(!Qe)throw new m.ErrnoError(48);return ye(pe,V,Qe,oe,be),{ptr:Qe,allocated:!0}},$.stream_ops=de,$},absolutePath(){k("FS.absolutePath has been removed; use PATH_FS.resolve instead")},createFolder(){k("FS.createFolder has been removed; use FS.mkdir instead")},createLink(){k("FS.createLink has been removed; use FS.symlink instead")},joinPath(){k("FS.joinPath has been removed; use PATH.join instead")},mmapAlloc(){k("FS.mmapAlloc has been replaced by the top level function mmapAlloc")},standardizePath(){k("FS.standardizePath has been removed; use PATH.normalize instead")}},Re={DEFAULT_POLLMASK:5,calculateAt(t,n,i){if(Me.isAbs(n))return n;var c;if(t===-100)c=m.cwd();else{var d=Re.getStreamFromFD(t);c=d.path}if(n.length==0){if(!i)throw new m.ErrnoError(44);return c}return Me.join2(c,n)},doStat(t,n,i){var c=t(n);O[i>>2]=c.dev,O[i+4>>2]=c.mode,H[i+8>>2]=c.nlink,O[i+12>>2]=c.uid,O[i+16>>2]=c.gid,O[i+20>>2]=c.rdev,we=[c.size>>>0,(ne=c.size,+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[i+24>>2]=we[0],O[i+28>>2]=we[1],O[i+32>>2]=4096,O[i+36>>2]=c.blocks;var d=c.atime.getTime(),D=c.mtime.getTime(),v=c.ctime.getTime();return we=[Math.floor(d/1e3)>>>0,(ne=Math.floor(d/1e3),+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[i+40>>2]=we[0],O[i+44>>2]=we[1],H[i+48>>2]=d%1e3*1e3*1e3,we=[Math.floor(D/1e3)>>>0,(ne=Math.floor(D/1e3),+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[i+56>>2]=we[0],O[i+60>>2]=we[1],H[i+64>>2]=D%1e3*1e3*1e3,we=[Math.floor(v/1e3)>>>0,(ne=Math.floor(v/1e3),+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[i+72>>2]=we[0],O[i+76>>2]=we[1],H[i+80>>2]=v%1e3*1e3*1e3,we=[c.ino>>>0,(ne=c.ino,+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[i+88>>2]=we[0],O[i+92>>2]=we[1],0},doMsync(t,n,i,c,d){if(!m.isFile(n.node.mode))throw new m.ErrnoError(43);if(c&2)return 0;var D=re.slice(t,t+i);m.msync(n,D,d,i,c)},getStreamFromFD(t){var n=m.getStreamChecked(t);return n},varargs:void 0,getStr(t){var n=St(t);return n}};function Ro(t,n,i){Re.varargs=i;try{var c=Re.getStreamFromFD(t);switch(n){case 0:{var d=rn();if(d<0)return-28;for(;m.streams[d];)d++;var D;return D=m.dupStream(c,d),D.fd}case 1:case 2:return 0;case 3:return c.flags;case 4:{var d=rn();return c.flags|=d,0}case 12:{var d=Tt(),v=0;return Q[d+v>>1]=2,0}case 13:case 14:return 0}return-28}catch(x){if(typeof m>"u"||x.name!=="ErrnoError")throw x;return-x.errno}}function Mo(t,n){try{var i=Re.getStreamFromFD(t);return Re.doStat(m.stat,i.path,n)}catch(c){if(typeof m>"u"||c.name!=="ErrnoError")throw c;return-c.errno}}var on=(t,n)=>(A(t==t>>>0||t==(t|0)),A(n===(n|0)),n+2097152>>>0<4194305-!!t?(t>>>0)+n*4294967296:NaN);function Io(t,n,i){var c=on(n,i);try{return isNaN(c)?61:(m.ftruncate(t,c),0)}catch(d){if(typeof m>"u"||d.name!=="ErrnoError")throw d;return-d.errno}}var Gt=(t,n,i)=>(A(typeof i=="number","stringToUTF8(str, outPtr, maxBytesToWrite) is missing the third parameter that specifies the length of the output buffer!"),Gn(t,re,n,i));function Bo(t,n,i){try{var c=Re.getStreamFromFD(t);c.getdents||=m.readdir(c.path);for(var d=280,D=0,v=m.llseek(c,0,1),x=Math.floor(v/d);x<c.getdents.length&&D+d<=i;){var $,de,Pe=c.getdents[x];if(Pe===".")$=c.node.id,de=4;else if(Pe===".."){var ye=m.lookupPath(c.path,{parent:!0});$=ye.node.id,de=4}else{var pe=m.lookupNode(c.node,Pe);$=pe.id,de=m.isChrdev(pe.mode)?2:m.isDir(pe.mode)?4:m.isLink(pe.mode)?10:8}A($),we=[$>>>0,(ne=$,+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[n+D>>2]=we[0],O[n+D+4>>2]=we[1],we=[(x+1)*d>>>0,(ne=(x+1)*d,+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[n+D+8>>2]=we[0],O[n+D+12>>2]=we[1],Q[n+D+16>>1]=280,V[n+D+18]=de,Gt(Pe,n+D+19,256),D+=d,x+=1}return m.llseek(c,x*d,0),D}catch(oe){if(typeof m>"u"||oe.name!=="ErrnoError")throw oe;return-oe.errno}}function jo(t,n,i){Re.varargs=i;try{var c=Re.getStreamFromFD(t);switch(n){case 21509:return c.tty?0:-59;case 21505:{if(!c.tty)return-59;if(c.tty.ops.ioctl_tcgets){var d=c.tty.ops.ioctl_tcgets(c),D=Tt();O[D>>2]=d.c_iflag||0,O[D+4>>2]=d.c_oflag||0,O[D+8>>2]=d.c_cflag||0,O[D+12>>2]=d.c_lflag||0;for(var v=0;v<32;v++)V[D+v+17]=d.c_cc[v]||0;return 0}return 0}case 21510:case 21511:case 21512:return c.tty?0:-59;case 21506:case 21507:case 21508:{if(!c.tty)return-59;if(c.tty.ops.ioctl_tcsets){for(var D=Tt(),x=O[D>>2],$=O[D+4>>2],de=O[D+8>>2],Pe=O[D+12>>2],ye=[],v=0;v<32;v++)ye.push(V[D+v+17]);return c.tty.ops.ioctl_tcsets(c.tty,n,{c_iflag:x,c_oflag:$,c_cflag:de,c_lflag:Pe,c_cc:ye})}return 0}case 21519:{if(!c.tty)return-59;var D=Tt();return O[D>>2]=0,0}case 21520:return c.tty?-28:-59;case 21531:{var D=Tt();return m.ioctl(c,n,D)}case 21523:{if(!c.tty)return-59;if(c.tty.ops.ioctl_tiocgwinsz){var pe=c.tty.ops.ioctl_tiocgwinsz(c.tty),D=Tt();Q[D>>1]=pe[0],Q[D+2>>1]=pe[1]}return 0}case 21524:return c.tty?0:-59;case 21515:return c.tty?0:-59;default:return-28}}catch(oe){if(typeof m>"u"||oe.name!=="ErrnoError")throw oe;return-oe.errno}}function Lo(t,n){try{return t=Re.getStr(t),Re.doStat(m.lstat,t,n)}catch(i){if(typeof m>"u"||i.name!=="ErrnoError")throw i;return-i.errno}}function Uo(t,n,i,c){try{n=Re.getStr(n);var d=c&256,D=c&4096;return c=c&-6401,A(!c,`unknown flags in __syscall_newfstatat: ${c}`),n=Re.calculateAt(t,n,D),Re.doStat(d?m.lstat:m.stat,n,i)}catch(v){if(typeof m>"u"||v.name!=="ErrnoError")throw v;return-v.errno}}function No(t,n,i,c){Re.varargs=c;try{n=Re.getStr(n),n=Re.calculateAt(t,n);var d=c?rn():0;return m.open(n,i,d).fd}catch(D){if(typeof m>"u"||D.name!=="ErrnoError")throw D;return-D.errno}}function zo(t){try{return t=Re.getStr(t),m.rmdir(t),0}catch(n){if(typeof m>"u"||n.name!=="ErrnoError")throw n;return-n.errno}}function Wo(t,n){try{return t=Re.getStr(t),Re.doStat(m.stat,t,n)}catch(i){if(typeof m>"u"||i.name!=="ErrnoError")throw i;return-i.errno}}function Vo(t,n,i){try{return n=Re.getStr(n),n=Re.calculateAt(t,n),i===0?m.unlink(n):i===512?m.rmdir(n):k("Invalid flags passed to unlinkat"),0}catch(c){if(typeof m>"u"||c.name!=="ErrnoError")throw c;return-c.errno}}var Ho=()=>{k("native code called abort()")},Ko=(t,n,i)=>re.copyWithin(t,n,n+i),$o=()=>{throw 1/0};function Xo(t,n,i){var c=on(t,n),d=new Date(c*1e3);O[i>>2]=d.getUTCSeconds(),O[i+4>>2]=d.getUTCMinutes(),O[i+8>>2]=d.getUTCHours(),O[i+12>>2]=d.getUTCDate(),O[i+16>>2]=d.getUTCMonth(),O[i+20>>2]=d.getUTCFullYear()-1900,O[i+24>>2]=d.getUTCDay();var D=Date.UTC(d.getUTCFullYear(),0,1,0,0,0,0),v=(d.getTime()-D)/(1e3*60*60*24)|0;O[i+28>>2]=v}var Jo=t=>t%4===0&&(t%100!==0||t%400===0),Zo=[0,31,60,91,121,152,182,213,244,274,305,335],Yo=[0,31,59,90,120,151,181,212,243,273,304,334],qo=t=>{var n=Jo(t.getFullYear()),i=n?Zo:Yo,c=i[t.getMonth()]+t.getDate()-1;return c};function Qo(t,n,i){var c=on(t,n),d=new Date(c*1e3);O[i>>2]=d.getSeconds(),O[i+4>>2]=d.getMinutes(),O[i+8>>2]=d.getHours(),O[i+12>>2]=d.getDate(),O[i+16>>2]=d.getMonth(),O[i+20>>2]=d.getFullYear()-1900,O[i+24>>2]=d.getDay();var D=qo(d)|0;O[i+28>>2]=D,O[i+36>>2]=-(d.getTimezoneOffset()*60);var v=new Date(d.getFullYear(),0,1),x=new Date(d.getFullYear(),6,1).getTimezoneOffset(),$=v.getTimezoneOffset(),de=(x!=$&&d.getTimezoneOffset()==Math.min($,x))|0;O[i+32>>2]=de}var ea=(t,n,i,c)=>{var d=new Date().getFullYear(),D=new Date(d,0,1),v=new Date(d,6,1),x=D.getTimezoneOffset(),$=v.getTimezoneOffset(),de=Math.max(x,$);H[t>>2]=de*60,O[n>>2]=+(x!=$);var Pe=oe=>{var be=oe>=0?"-":"+",Ue=Math.abs(oe),st=String(Math.floor(Ue/60)).padStart(2,"0"),Qe=String(Ue%60).padStart(2,"0");return`UTC${be}${st}${Qe}`},ye=Pe(x),pe=Pe($);A(ye),A(pe),A(Bt(ye)<=16,`timezone name truncated to fit in TZNAME_MAX (${ye})`),A(Bt(pe)<=16,`timezone name truncated to fit in TZNAME_MAX (${pe})`),$<x?(Gt(ye,i,17),Gt(pe,c,17)):(Gt(ye,c,17),Gt(pe,i,17))},ta=()=>Date.now(),na=()=>2147483648,ra=t=>{var n=C.buffer,i=(t-n.byteLength+65535)/65536|0;try{return C.grow(i),le(),1}catch(c){S(`growMemory: Attempted to grow heap from ${n.byteLength} bytes to ${t} bytes, but got error: ${c}`)}},oa=t=>{var n=re.length;t>>>=0,A(t>n);var i=na();if(t>i)return S(`Cannot enlarge memory, requested ${t} bytes, but the limit is ${i} bytes!`),!1;for(var c=1;c<=4;c*=2){var d=n*(1+.2/c);d=Math.min(d,t+100663296);var D=Math.min(i,Qn(Math.max(t,d),65536)),v=ra(D);if(v)return!0}return S(`Failed to grow the heap from ${n} bytes to ${D} bytes, not enough memory!`),!1},Cn={},aa=()=>P||"./this.program",jt=()=>{if(!jt.strings){var t=(typeof navigator=="object"&&navigator.languages&&navigator.languages[0]||"C").replace("-","_")+".UTF-8",n={USER:"web_user",LOGNAME:"web_user",PATH:"/",PWD:"/",HOME:"/home/web_user",LANG:t,_:aa()};for(var i in Cn)Cn[i]===void 0?delete n[i]:n[i]=Cn[i];var c=[];for(var i in n)c.push(`${i}=${n[i]}`);jt.strings=c}return jt.strings},ia=(t,n)=>{for(var i=0;i<t.length;++i)A(t.charCodeAt(i)===(t.charCodeAt(i)&255)),V[n++]=t.charCodeAt(i);V[n]=0},sa=(t,n)=>{var i=0;return jt().forEach((c,d)=>{var D=n+i;H[t+d*4>>2]=D,ia(c,D),i+=c.length+1}),0},ua=(t,n)=>{var i=jt();H[t>>2]=i.length;var c=0;return i.forEach(d=>c+=d.length+1),H[n>>2]=c,0};function la(t){try{var n=Re.getStreamFromFD(t);return m.close(n),0}catch(i){if(typeof m>"u"||i.name!=="ErrnoError")throw i;return i.errno}}var ca=(t,n,i,c)=>{for(var d=0,D=0;D<i;D++){var v=H[n>>2],x=H[n+4>>2];n+=8;var $=m.read(t,V,v,x,c);if($<0)return-1;if(d+=$,$<x)break}return d};function Fa(t,n,i,c){try{var d=Re.getStreamFromFD(t),D=ca(d,n,i);return H[c>>2]=D,0}catch(v){if(typeof m>"u"||v.name!=="ErrnoError")throw v;return v.errno}}function ma(t,n,i,c,d){var D=on(n,i);try{if(isNaN(D))return 61;var v=Re.getStreamFromFD(t);return m.llseek(v,D,c),we=[v.position>>>0,(ne=v.position,+Math.abs(ne)>=1?ne>0?+Math.floor(ne/4294967296)>>>0:~~+Math.ceil((ne-+(~~ne>>>0))/4294967296)>>>0:0)],O[d>>2]=we[0],O[d+4>>2]=we[1],v.getdents&&D===0&&c===0&&(v.getdents=null),0}catch(x){if(typeof m>"u"||x.name!=="ErrnoError")throw x;return x.errno}}function fa(t){var i;try{var n=Re.getStreamFromFD(t);return(i=n.stream_ops)!=null&&i.fsync?n.stream_ops.fsync(n):0}catch(c){if(typeof m>"u"||c.name!=="ErrnoError")throw c;return c.errno}}var da=(t,n,i,c)=>{for(var d=0,D=0;D<i;D++){var v=H[n>>2],x=H[n+4>>2];n+=8;var $=m.write(t,V,v,x,c);if($<0)return-1;if(d+=$,$<x)break}return d};function _a(t,n,i,c){try{var d=Re.getStreamFromFD(t),D=da(d,n,i);return H[c>>2]=D,0}catch(v){if(typeof m>"u"||v.name!=="ErrnoError")throw v;return v.errno}}var Lt=[],gt,nt=t=>{var n=Lt[t];return n||(t>=Lt.length&&(Lt.length=t+1),Lt[t]=n=gt.get(t)),A(gt.get(t)==n,"JavaScript-side Wasm function table mirror is out of date!"),n},nr=typeof TextDecoder<"u"?new TextDecoder("utf-16le"):void 0,ba=(t,n)=>{A(t%2==0,"Pointer passed to UTF16ToString must be aligned to two bytes!");for(var i=t,c=i>>1,d=c+n/2;!(c>=d)&&fe[c];)++c;if(i=c<<1,i-t>32&&nr)return nr.decode(re.subarray(t,i));for(var D="",v=0;!(v>=n/2);++v){var x=Q[t+v*2>>1];if(x==0)break;D+=String.fromCharCode(x)}return D},rr=(t,n)=>{A(t<16384),t<128?n.push(t):n.push(t%128|128,t>>7)},ha=t=>{A(!t.includes("j"),"i64 not permitted in function signatures when WASM_BIGINT is disabled");for(var n={i:"i32",j:"i64",f:"f32",d:"f64",e:"externref",p:"i32"},i={parameters:[],results:t[0]=="v"?[]:[n[t[0]]]},c=1;c<t.length;++c)A(t[c]in n,"invalid signature char: "+t[c]),i.parameters.push(n[t[c]]);return i},Pa=(t,n)=>{var i=t.slice(0,1),c=t.slice(1),d={i:127,p:127,j:126,f:125,d:124,e:111};n.push(96),rr(c.length,n);for(var D=0;D<c.length;++D)A(c[D]in d,"invalid signature char: "+c[D]),n.push(d[c[D]]);i=="v"?n.push(0):n.push(1,d[i])},ga=(t,n)=>{if(A(!n.includes("j"),"i64 not permitted in function signatures when WASM_BIGINT is disabled"),typeof WebAssembly.Function=="function")return new WebAssembly.Function(ha(n),t);var i=[1];Pa(n,i);var c=[0,97,115,109,1,0,0,0,1];rr(i.length,c),c.push(...i),c.push(2,7,1,1,101,1,102,0,0,7,5,1,1,102,0,0);var d=new WebAssembly.Module(new Uint8Array(c)),D=new WebAssembly.Instance(d,{e:{f:t}}),v=D.exports.f;return v},Da=(t,n)=>{if(kt)for(var i=t;i<t+n;i++){var c=nt(i);c&&kt.set(c,i)}},kt,pa=t=>(kt||(kt=new WeakMap,Da(0,gt.length)),kt.get(t)||0),Tn=[],ya=()=>{if(Tn.length)return Tn.pop();try{gt.grow(1)}catch(t){throw t instanceof RangeError?"Unable to grow wasm table. Set ALLOW_TABLE_GROWTH.":t}return gt.length-1},On=(t,n)=>{gt.set(t,n),Lt[t]=gt.get(t)},va=(t,n)=>{A(typeof t<"u");var i=pa(t);if(i)return i;var c=ya();try{On(c,t)}catch(D){if(!(D instanceof TypeError))throw D;A(typeof n<"u","Missing signature argument to addFunction: "+t);var d=ga(t,n);On(c,d)}return kt.set(t,c),c},Aa=t=>{var n=e["_"+t];return A(n,"Cannot call unknown function "+t+", make sure it is exported"),n},Ea=(t,n)=>{A(t.length>=0,"writeArrayToMemory array must have a length (should be an array or typed array)"),V.set(t,n)},or=t=>lr(t),wa=t=>{var n=Bt(t)+1,i=or(n);return Gt(t,i,n),i},ar=(t,n,i,c,d)=>{var D={string:be=>{var Ue=0;return be!=null&&be!==0&&(Ue=wa(be)),Ue},array:be=>{var Ue=or(be.length);return Ea(be,Ue),Ue}};function v(be){return n==="string"?St(be):n==="boolean"?!!be:be}var x=Aa(t),$=[],de=0;if(A(n!=="array",\'Return type should not be "array".\'),c)for(var Pe=0;Pe<c.length;Pe++){var ye=D[i[Pe]];ye?(de===0&&(de=it()),$[Pe]=ye(c[Pe])):$[Pe]=c[Pe]}var pe=x(...$);function oe(be){return de!==0&&Ze(de),v(be)}return pe=oe(pe),pe},Sa=(t,n,i,c)=>(...d)=>ar(t,n,i,d),xa=t=>{kt.delete(nt(t)),On(t,null),Tn.push(t)},Ga=(t,n,i)=>{if(A(n%2==0,"Pointer passed to stringToUTF16 must be aligned to two bytes!"),A(typeof i=="number","stringToUTF16(str, outPtr, maxBytesToWrite) is missing the third parameter that specifies the length of the output buffer!"),i??=2147483647,i<2)return 0;i-=2;for(var c=n,d=i<t.length*2?i/2:t.length,D=0;D<d;++D){var v=t.charCodeAt(D);Q[n>>1]=v,n+=2}return Q[n>>1]=0,n-c};m.createPreloadedFile=Co,m.staticInit();function ka(){ht("fetchSettings")}var ir={__assert_fail:vo,__syscall_fcntl64:Ro,__syscall_fstat64:Mo,__syscall_ftruncate64:Io,__syscall_getdents64:Bo,__syscall_ioctl:jo,__syscall_lstat64:Lo,__syscall_newfstatat:Uo,__syscall_openat:No,__syscall_rmdir:zo,__syscall_stat64:Wo,__syscall_unlinkat:Vo,_abort_js:Ho,_emscripten_memcpy_js:Ko,_emscripten_throw_longjmp:$o,_gmtime_js:Xo,_localtime_js:Qo,_tzset_js:ea,emscripten_date_now:ta,emscripten_resize_heap:oa,environ_get:sa,environ_sizes_get:ua,fd_close:la,fd_read:Fa,fd_seek:ma,fd_sync:fa,fd_write:_a,invoke_ii:Ma,invoke_iii:Ia,invoke_iiii:Ba,invoke_iiiii:ja,invoke_v:Na,invoke_vi:Ua,invoke_vii:La,invoke_viii:Ra,invoke_viiii:za,invoke_viiiiiiiii:Wa},qe=Ft();e._PDFiumExt_Init=r("PDFiumExt_Init",0),e._FPDF_InitLibraryWithConfig=r("FPDF_InitLibraryWithConfig",1),e._PDFiumExt_OpenFileWriter=r("PDFiumExt_OpenFileWriter",0),e._PDFiumExt_GetFileWriterSize=r("PDFiumExt_GetFileWriterSize",1),e._PDFiumExt_GetFileWriterData=r("PDFiumExt_GetFileWriterData",3),e._PDFiumExt_CloseFileWriter=r("PDFiumExt_CloseFileWriter",1),e._PDFiumExt_SaveAsCopy=r("PDFiumExt_SaveAsCopy",2),e._FPDF_SaveAsCopy=r("FPDF_SaveAsCopy",3),e._PDFiumExt_OpenFormFillInfo=r("PDFiumExt_OpenFormFillInfo",0),e._PDFiumExt_CloseFormFillInfo=r("PDFiumExt_CloseFormFillInfo",1),e._PDFiumExt_InitFormFillEnvironment=r("PDFiumExt_InitFormFillEnvironment",2),e._FPDFDOC_InitFormFillEnvironment=r("FPDFDOC_InitFormFillEnvironment",2),e._PDFiumExt_ExitFormFillEnvironment=r("PDFiumExt_ExitFormFillEnvironment",1),e._FPDFDOC_ExitFormFillEnvironment=r("FPDFDOC_ExitFormFillEnvironment",1),e._EPDFNamedDest_SetDest=r("EPDFNamedDest_SetDest",3),e._EPDFNamedDest_Remove=r("EPDFNamedDest_Remove",2),e._EPDFDest_CreateView=r("EPDFDest_CreateView",4),e._EPDFDest_CreateXYZ=r("EPDFDest_CreateXYZ",7),e._EPDFDest_CreateRemoteView=r("EPDFDest_CreateRemoteView",5),e._EPDFDest_CreateRemoteXYZ=r("EPDFDest_CreateRemoteXYZ",8),e._EPDFAction_CreateGoTo=r("EPDFAction_CreateGoTo",2),e._EPDFAction_CreateGoToNamed=r("EPDFAction_CreateGoToNamed",2),e._EPDFAction_CreateLaunch=r("EPDFAction_CreateLaunch",2),e._EPDFAction_CreateRemoteGoToByName=r("EPDFAction_CreateRemoteGoToByName",3),e._EPDFAction_CreateRemoteGoToDest=r("EPDFAction_CreateRemoteGoToDest",3),e._EPDFAction_CreateURI=r("EPDFAction_CreateURI",2),e._EPDFBookmark_Create=r("EPDFBookmark_Create",2),e._EPDFBookmark_Delete=r("EPDFBookmark_Delete",2),e._EPDFBookmark_AppendChild=r("EPDFBookmark_AppendChild",3),e._EPDFBookmark_InsertAfter=r("EPDFBookmark_InsertAfter",4),e._EPDFBookmark_Clear=r("EPDFBookmark_Clear",1),e._EPDFBookmark_SetTitle=r("EPDFBookmark_SetTitle",2),e._EPDFBookmark_SetDest=r("EPDFBookmark_SetDest",3),e._EPDFBookmark_SetAction=r("EPDFBookmark_SetAction",3),e._EPDFBookmark_ClearTarget=r("EPDFBookmark_ClearTarget",1),e._EPDF_PNG_EncodeRGBA=r("EPDF_PNG_EncodeRGBA",6),e._FPDFAnnot_IsSupportedSubtype=r("FPDFAnnot_IsSupportedSubtype",1),e._FPDFPage_CreateAnnot=r("FPDFPage_CreateAnnot",2),e._FPDFPage_GetAnnotCount=r("FPDFPage_GetAnnotCount",1),e._FPDFPage_GetAnnot=r("FPDFPage_GetAnnot",2),e._FPDFPage_GetAnnotIndex=r("FPDFPage_GetAnnotIndex",2),e._FPDFPage_CloseAnnot=r("FPDFPage_CloseAnnot",1),e._FPDFPage_RemoveAnnot=r("FPDFPage_RemoveAnnot",2),e._FPDFAnnot_GetSubtype=r("FPDFAnnot_GetSubtype",1),e._FPDFAnnot_IsObjectSupportedSubtype=r("FPDFAnnot_IsObjectSupportedSubtype",1),e._FPDFAnnot_UpdateObject=r("FPDFAnnot_UpdateObject",2),e._FPDFAnnot_AddInkStroke=r("FPDFAnnot_AddInkStroke",3),e._FPDFAnnot_RemoveInkList=r("FPDFAnnot_RemoveInkList",1),e._FPDFAnnot_AppendObject=r("FPDFAnnot_AppendObject",2),e._FPDFAnnot_GetObjectCount=r("FPDFAnnot_GetObjectCount",1),e._FPDFAnnot_GetObject=r("FPDFAnnot_GetObject",2),e._FPDFAnnot_RemoveObject=r("FPDFAnnot_RemoveObject",2),e._FPDFAnnot_SetColor=r("FPDFAnnot_SetColor",6),e._FPDFAnnot_GetColor=r("FPDFAnnot_GetColor",6),e._FPDFAnnot_HasAttachmentPoints=r("FPDFAnnot_HasAttachmentPoints",1),e._FPDFAnnot_SetAttachmentPoints=r("FPDFAnnot_SetAttachmentPoints",3),e._FPDFAnnot_AppendAttachmentPoints=r("FPDFAnnot_AppendAttachmentPoints",2),e._FPDFAnnot_CountAttachmentPoints=r("FPDFAnnot_CountAttachmentPoints",1),e._FPDFAnnot_GetAttachmentPoints=r("FPDFAnnot_GetAttachmentPoints",3),e._FPDFAnnot_SetRect=r("FPDFAnnot_SetRect",2),e._FPDFAnnot_GetRect=r("FPDFAnnot_GetRect",2),e._FPDFAnnot_GetVertices=r("FPDFAnnot_GetVertices",3),e._FPDFAnnot_GetInkListCount=r("FPDFAnnot_GetInkListCount",1),e._FPDFAnnot_GetInkListPath=r("FPDFAnnot_GetInkListPath",4),e._FPDFAnnot_GetLine=r("FPDFAnnot_GetLine",3),e._FPDFAnnot_SetBorder=r("FPDFAnnot_SetBorder",4),e._FPDFAnnot_GetBorder=r("FPDFAnnot_GetBorder",4),e._FPDFAnnot_HasKey=r("FPDFAnnot_HasKey",2),e._FPDFAnnot_GetValueType=r("FPDFAnnot_GetValueType",2),e._FPDFAnnot_SetStringValue=r("FPDFAnnot_SetStringValue",3),e._FPDFAnnot_GetStringValue=r("FPDFAnnot_GetStringValue",4),e._FPDFAnnot_GetNumberValue=r("FPDFAnnot_GetNumberValue",3),e._EPDFAnnot_SetNumberValue=r("EPDFAnnot_SetNumberValue",3),e._FPDFAnnot_SetAP=r("FPDFAnnot_SetAP",3),e._FPDFAnnot_GetAP=r("FPDFAnnot_GetAP",4),e._FPDFAnnot_GetLinkedAnnot=r("FPDFAnnot_GetLinkedAnnot",2),e._FPDFAnnot_GetFlags=r("FPDFAnnot_GetFlags",1),e._FPDFAnnot_SetFlags=r("FPDFAnnot_SetFlags",2),e._FPDFAnnot_GetFormFieldFlags=r("FPDFAnnot_GetFormFieldFlags",2),e._FPDFAnnot_SetFormFieldFlags=r("FPDFAnnot_SetFormFieldFlags",3),e._FPDFAnnot_GetFormFieldAtPoint=r("FPDFAnnot_GetFormFieldAtPoint",3),e._FPDFAnnot_GetFormFieldName=r("FPDFAnnot_GetFormFieldName",4),e._FPDFAnnot_GetFormFieldType=r("FPDFAnnot_GetFormFieldType",2),e._FPDFAnnot_GetFormAdditionalActionJavaScript=r("FPDFAnnot_GetFormAdditionalActionJavaScript",5),e._FPDFAnnot_GetFormFieldAlternateName=r("FPDFAnnot_GetFormFieldAlternateName",4),e._FPDFAnnot_GetFormFieldValue=r("FPDFAnnot_GetFormFieldValue",4),e._FPDFAnnot_GetOptionCount=r("FPDFAnnot_GetOptionCount",2),e._FPDFAnnot_GetOptionLabel=r("FPDFAnnot_GetOptionLabel",5),e._FPDFAnnot_IsOptionSelected=r("FPDFAnnot_IsOptionSelected",3),e._FPDFAnnot_GetFontSize=r("FPDFAnnot_GetFontSize",3),e._FPDFAnnot_SetFontColor=r("FPDFAnnot_SetFontColor",5),e._FPDFAnnot_GetFontColor=r("FPDFAnnot_GetFontColor",5),e._FPDFAnnot_IsChecked=r("FPDFAnnot_IsChecked",2),e._FPDFAnnot_SetFocusableSubtypes=r("FPDFAnnot_SetFocusableSubtypes",3),e._FPDFAnnot_GetFocusableSubtypesCount=r("FPDFAnnot_GetFocusableSubtypesCount",1),e._FPDFAnnot_GetFocusableSubtypes=r("FPDFAnnot_GetFocusableSubtypes",3),e._FPDFAnnot_GetLink=r("FPDFAnnot_GetLink",1),e._FPDFAnnot_GetFormControlCount=r("FPDFAnnot_GetFormControlCount",2),e._FPDFAnnot_GetFormControlIndex=r("FPDFAnnot_GetFormControlIndex",2),e._FPDFAnnot_GetFormFieldExportValue=r("FPDFAnnot_GetFormFieldExportValue",4),e._FPDFAnnot_SetURI=r("FPDFAnnot_SetURI",2),e._EPDFAnnot_SetAction=r("EPDFAnnot_SetAction",2),e._FPDFAnnot_GetFileAttachment=r("FPDFAnnot_GetFileAttachment",1),e._FPDFAnnot_AddFileAttachment=r("FPDFAnnot_AddFileAttachment",2),e._EPDFAnnot_SetColor=r("EPDFAnnot_SetColor",5),e._EPDFAnnot_GetColor=r("EPDFAnnot_GetColor",5),e._EPDFAnnot_ClearColor=r("EPDFAnnot_ClearColor",2),e._EPDFAnnot_SetOpacity=r("EPDFAnnot_SetOpacity",2),e._EPDFAnnot_GetOpacity=r("EPDFAnnot_GetOpacity",2),e._EPDFAnnot_GetBorderEffect=r("EPDFAnnot_GetBorderEffect",2),e._EPDFAnnot_SetBorderEffect=r("EPDFAnnot_SetBorderEffect",2),e._EPDFAnnot_ClearBorderEffect=r("EPDFAnnot_ClearBorderEffect",1),e._EPDFAnnot_GetRectangleDifferences=r("EPDFAnnot_GetRectangleDifferences",5),e._EPDFAnnot_SetRectangleDifferences=r("EPDFAnnot_SetRectangleDifferences",5),e._EPDFAnnot_ClearRectangleDifferences=r("EPDFAnnot_ClearRectangleDifferences",1),e._EPDFAnnot_GetBorderDashPatternCount=r("EPDFAnnot_GetBorderDashPatternCount",1),e._EPDFAnnot_GetBorderDashPattern=r("EPDFAnnot_GetBorderDashPattern",3),e._EPDFAnnot_SetBorderDashPattern=r("EPDFAnnot_SetBorderDashPattern",3),e._EPDFAnnot_GetBorderStyle=r("EPDFAnnot_GetBorderStyle",2),e._EPDFAnnot_SetBorderStyle=r("EPDFAnnot_SetBorderStyle",3),e._EPDFAnnot_GenerateAppearance=r("EPDFAnnot_GenerateAppearance",1),e._EPDFAnnot_GenerateAppearanceWithBlend=r("EPDFAnnot_GenerateAppearanceWithBlend",2),e._EPDFAnnot_GetBlendMode=r("EPDFAnnot_GetBlendMode",1),e._EPDFAnnot_SetIntent=r("EPDFAnnot_SetIntent",2),e._EPDFAnnot_GetIntent=r("EPDFAnnot_GetIntent",3),e._EPDFAnnot_GetRichContent=r("EPDFAnnot_GetRichContent",3),e._EPDFAnnot_SetLineEndings=r("EPDFAnnot_SetLineEndings",3),e._EPDFAnnot_GetLineEndings=r("EPDFAnnot_GetLineEndings",3),e._EPDFAnnot_SetVertices=r("EPDFAnnot_SetVertices",3),e._EPDFAnnot_SetLine=r("EPDFAnnot_SetLine",3),e._EPDFAnnot_SetDefaultAppearance=r("EPDFAnnot_SetDefaultAppearance",6),e._EPDFAnnot_GetDefaultAppearance=r("EPDFAnnot_GetDefaultAppearance",6),e._EPDFAnnot_SetTextAlignment=r("EPDFAnnot_SetTextAlignment",2),e._EPDFAnnot_GetTextAlignment=r("EPDFAnnot_GetTextAlignment",1),e._EPDFAnnot_SetVerticalAlignment=r("EPDFAnnot_SetVerticalAlignment",2),e._EPDFAnnot_GetVerticalAlignment=r("EPDFAnnot_GetVerticalAlignment",1),e._EPDFPage_GetAnnotByName=r("EPDFPage_GetAnnotByName",2),e._EPDFPage_RemoveAnnotByName=r("EPDFPage_RemoveAnnotByName",2),e._EPDFAnnot_SetLinkedAnnot=r("EPDFAnnot_SetLinkedAnnot",3),e._EPDFPage_GetAnnotCountRaw=r("EPDFPage_GetAnnotCountRaw",2),e._EPDFPage_GetAnnotRaw=r("EPDFPage_GetAnnotRaw",3),e._EPDFPage_RemoveAnnotRaw=r("EPDFPage_RemoveAnnotRaw",3),e._EPDFAnnot_SetName=r("EPDFAnnot_SetName",2),e._EPDFAnnot_GetName=r("EPDFAnnot_GetName",1),e._EPDFAnnot_UpdateAppearanceToRect=r("EPDFAnnot_UpdateAppearanceToRect",2),e._EPDFPage_CreateAnnot=r("EPDFPage_CreateAnnot",2),e._EPDFAnnot_SetRotate=r("EPDFAnnot_SetRotate",2),e._EPDFAnnot_GetRotate=r("EPDFAnnot_GetRotate",2),e._EPDFAnnot_GetReplyType=r("EPDFAnnot_GetReplyType",1),e._EPDFAnnot_SetReplyType=r("EPDFAnnot_SetReplyType",2),e._EPDFAnnot_SetOverlayText=r("EPDFAnnot_SetOverlayText",2),e._EPDFAnnot_GetOverlayText=r("EPDFAnnot_GetOverlayText",3),e._EPDFAnnot_SetOverlayTextRepeat=r("EPDFAnnot_SetOverlayTextRepeat",2),e._EPDFAnnot_GetOverlayTextRepeat=r("EPDFAnnot_GetOverlayTextRepeat",1),e._EPDFAnnot_ApplyRedaction=r("EPDFAnnot_ApplyRedaction",2),e._EPDFPage_ApplyRedactions=r("EPDFPage_ApplyRedactions",1),e._EPDFAnnot_Flatten=r("EPDFAnnot_Flatten",2),e._EPDFAnnot_SetAppearanceFromPage=r("EPDFAnnot_SetAppearanceFromPage",3),e._EPDFAnnot_ExportAppearanceAsDocument=r("EPDFAnnot_ExportAppearanceAsDocument",1),e._EPDFAnnot_ExportMultipleAppearancesAsDocument=r("EPDFAnnot_ExportMultipleAppearancesAsDocument",2),e._EPDFAnnot_SetExtendedRotation=r("EPDFAnnot_SetExtendedRotation",2),e._EPDFAnnot_GetExtendedRotation=r("EPDFAnnot_GetExtendedRotation",2),e._EPDFAnnot_SetUnrotatedRect=r("EPDFAnnot_SetUnrotatedRect",2),e._EPDFAnnot_GetUnrotatedRect=r("EPDFAnnot_GetUnrotatedRect",2),e._EPDFAnnot_GetRect=r("EPDFAnnot_GetRect",2),e._EPDFAnnot_SetAPMatrix=r("EPDFAnnot_SetAPMatrix",3),e._EPDFAnnot_GetAPMatrix=r("EPDFAnnot_GetAPMatrix",3),e._EPDFAnnot_GetAvailableAppearanceModes=r("EPDFAnnot_GetAvailableAppearanceModes",1),e._EPDFAnnot_HasAppearanceStream=r("EPDFAnnot_HasAppearanceStream",2),e._EPDFAnnot_SetMKColor=r("EPDFAnnot_SetMKColor",5),e._EPDFAnnot_GetMKColor=r("EPDFAnnot_GetMKColor",5),e._EPDFAnnot_ClearMKColor=r("EPDFAnnot_ClearMKColor",2),e._EPDFPage_CreateFormField=r("EPDFPage_CreateFormField",4),e._EPDFAnnot_GenerateFormFieldAP=r("EPDFAnnot_GenerateFormFieldAP",1),e._EPDFAnnot_GetButtonExportValue=r("EPDFAnnot_GetButtonExportValue",3),e._EPDFAnnot_GetFormFieldRawValue=r("EPDFAnnot_GetFormFieldRawValue",4),e._EPDFAnnot_SetFormFieldValue=r("EPDFAnnot_SetFormFieldValue",3),e._EPDFAnnot_SetFormFieldName=r("EPDFAnnot_SetFormFieldName",3),e._EPDFAnnot_GetFormFieldObjectNumber=r("EPDFAnnot_GetFormFieldObjectNumber",2),e._EPDFAnnot_ShareFormField=r("EPDFAnnot_ShareFormField",3),e._EPDFAnnot_GetCalloutLineCount=r("EPDFAnnot_GetCalloutLineCount",1),e._EPDFAnnot_GetCalloutLine=r("EPDFAnnot_GetCalloutLine",3),e._EPDFAnnot_SetCalloutLine=r("EPDFAnnot_SetCalloutLine",3),e._EPDFAnnot_SetFormFieldOptions=r("EPDFAnnot_SetFormFieldOptions",4),e._EPDFAnnot_GetObjectNumber=r("EPDFAnnot_GetObjectNumber",1),e._EPDFPage_GetAnnotByObjectNumber=r("EPDFPage_GetAnnotByObjectNumber",2),e._EPDFPage_RemoveAnnot=r("EPDFPage_RemoveAnnot",2),e._EPDFPage_RemoveAnnotByObjectNumber=r("EPDFPage_RemoveAnnotByObjectNumber",2),e._EPDFPage_MoveAnnots=r("EPDFPage_MoveAnnots",4),e._FPDFDoc_GetAttachmentCount=r("FPDFDoc_GetAttachmentCount",1),e._FPDFDoc_AddAttachment=r("FPDFDoc_AddAttachment",2),e._FPDFDoc_GetAttachment=r("FPDFDoc_GetAttachment",2),e._FPDFDoc_DeleteAttachment=r("FPDFDoc_DeleteAttachment",2),e._FPDFAttachment_GetName=r("FPDFAttachment_GetName",3),e._FPDFAttachment_HasKey=r("FPDFAttachment_HasKey",2),e._FPDFAttachment_GetValueType=r("FPDFAttachment_GetValueType",2),e._FPDFAttachment_SetStringValue=r("FPDFAttachment_SetStringValue",3),e._FPDFAttachment_GetStringValue=r("FPDFAttachment_GetStringValue",4),e._FPDFAttachment_SetFile=r("FPDFAttachment_SetFile",4),e._FPDFAttachment_GetFile=r("FPDFAttachment_GetFile",4),e._FPDFAttachment_GetSubtype=r("FPDFAttachment_GetSubtype",3),e._EPDFAttachment_SetSubtype=r("EPDFAttachment_SetSubtype",2),e._EPDFAttachment_SetDescription=r("EPDFAttachment_SetDescription",2),e._EPDFAttachment_GetDescription=r("EPDFAttachment_GetDescription",3),e._EPDFAttachment_GetIntegerValue=r("EPDFAttachment_GetIntegerValue",3),e._FPDFCatalog_IsTagged=r("FPDFCatalog_IsTagged",1),e._FPDFCatalog_GetLanguage=r("FPDFCatalog_GetLanguage",3),e._FPDFCatalog_SetLanguage=r("FPDFCatalog_SetLanguage",2),e._EPDFCatalog_GetLanguage=r("EPDFCatalog_GetLanguage",3),e._FPDFAvail_Create=r("FPDFAvail_Create",2),e._FPDFAvail_Destroy=r("FPDFAvail_Destroy",1),e._FPDFAvail_IsDocAvail=r("FPDFAvail_IsDocAvail",2),e._FPDFAvail_GetDocument=r("FPDFAvail_GetDocument",2),e._FPDFAvail_GetFirstPageNum=r("FPDFAvail_GetFirstPageNum",1),e._FPDFAvail_IsPageAvail=r("FPDFAvail_IsPageAvail",3),e._FPDFAvail_IsFormAvail=r("FPDFAvail_IsFormAvail",2),e._FPDFAvail_IsLinearized=r("FPDFAvail_IsLinearized",1),e._FPDFBookmark_GetFirstChild=r("FPDFBookmark_GetFirstChild",2),e._FPDFBookmark_GetNextSibling=r("FPDFBookmark_GetNextSibling",2),e._FPDFBookmark_GetTitle=r("FPDFBookmark_GetTitle",3),e._FPDFBookmark_GetCount=r("FPDFBookmark_GetCount",1),e._FPDFBookmark_Find=r("FPDFBookmark_Find",2),e._FPDFBookmark_GetDest=r("FPDFBookmark_GetDest",2),e._FPDFBookmark_GetAction=r("FPDFBookmark_GetAction",1),e._FPDFAction_GetType=r("FPDFAction_GetType",1),e._FPDFAction_GetDest=r("FPDFAction_GetDest",2),e._FPDFAction_GetFilePath=r("FPDFAction_GetFilePath",3),e._FPDFAction_GetURIPath=r("FPDFAction_GetURIPath",4),e._FPDFDest_GetDestPageIndex=r("FPDFDest_GetDestPageIndex",2),e._FPDFDest_GetView=r("FPDFDest_GetView",3),e._FPDFDest_GetLocationInPage=r("FPDFDest_GetLocationInPage",7),e._FPDFLink_GetLinkAtPoint=r("FPDFLink_GetLinkAtPoint",3),e._FPDFLink_GetLinkZOrderAtPoint=r("FPDFLink_GetLinkZOrderAtPoint",3),e._FPDFLink_GetDest=r("FPDFLink_GetDest",2),e._FPDFLink_GetAction=r("FPDFLink_GetAction",1),e._FPDFLink_Enumerate=r("FPDFLink_Enumerate",3),e._FPDFLink_GetAnnot=r("FPDFLink_GetAnnot",2),e._FPDFLink_GetAnnotRect=r("FPDFLink_GetAnnotRect",2),e._FPDFLink_CountQuadPoints=r("FPDFLink_CountQuadPoints",1),e._FPDFLink_GetQuadPoints=r("FPDFLink_GetQuadPoints",3),e._FPDF_GetPageAAction=r("FPDF_GetPageAAction",2),e._FPDF_GetFileIdentifier=r("FPDF_GetFileIdentifier",4),e._FPDF_GetMetaText=r("FPDF_GetMetaText",4),e._FPDF_GetPageLabel=r("FPDF_GetPageLabel",4),e._EPDF_SetMetaText=r("EPDF_SetMetaText",3),e._EPDF_HasMetaText=r("EPDF_HasMetaText",2),e._EPDF_GetMetaTrapped=r("EPDF_GetMetaTrapped",1),e._EPDF_SetMetaTrapped=r("EPDF_SetMetaTrapped",2),e._EPDF_GetMetaKeyCount=r("EPDF_GetMetaKeyCount",2),e._EPDF_GetMetaKeyName=r("EPDF_GetMetaKeyName",5),e._FPDFPageObj_NewImageObj=r("FPDFPageObj_NewImageObj",1),e._FPDFImageObj_LoadJpegFile=r("FPDFImageObj_LoadJpegFile",4),e._FPDFImageObj_LoadJpegFileInline=r("FPDFImageObj_LoadJpegFileInline",4),e._FPDFImageObj_SetMatrix=r("FPDFImageObj_SetMatrix",7),e._FPDFImageObj_SetBitmap=r("FPDFImageObj_SetBitmap",4),e._FPDFImageObj_GetBitmap=r("FPDFImageObj_GetBitmap",1),e._FPDFImageObj_GetRenderedBitmap=r("FPDFImageObj_GetRenderedBitmap",3),e._FPDFImageObj_GetImageDataDecoded=r("FPDFImageObj_GetImageDataDecoded",3),e._FPDFImageObj_GetImageDataRaw=r("FPDFImageObj_GetImageDataRaw",3),e._FPDFImageObj_GetImageFilterCount=r("FPDFImageObj_GetImageFilterCount",1),e._FPDFImageObj_GetImageFilter=r("FPDFImageObj_GetImageFilter",4),e._FPDFImageObj_GetImageMetadata=r("FPDFImageObj_GetImageMetadata",3),e._FPDFImageObj_GetImagePixelSize=r("FPDFImageObj_GetImagePixelSize",3),e._FPDFImageObj_GetIccProfileDataDecoded=r("FPDFImageObj_GetIccProfileDataDecoded",5),e._EPDFImageObj_SetPng=r("EPDFImageObj_SetPng",5),e._EPDFImageObj_SetJpeg=r("EPDFImageObj_SetJpeg",5),e._FPDF_CreateNewDocument=r("FPDF_CreateNewDocument",0),e._FPDFPage_Delete=r("FPDFPage_Delete",2),e._FPDF_MovePages=r("FPDF_MovePages",4),e._FPDFPage_New=r("FPDFPage_New",4),e._FPDFPage_GetRotation=r("FPDFPage_GetRotation",1),e._FPDFPage_InsertObject=r("FPDFPage_InsertObject",2),e._FPDFPage_InsertObjectAtIndex=r("FPDFPage_InsertObjectAtIndex",3),e._FPDFPage_RemoveObject=r("FPDFPage_RemoveObject",2),e._FPDFPage_CountObjects=r("FPDFPage_CountObjects",1),e._FPDFPage_GetObject=r("FPDFPage_GetObject",2),e._FPDFPage_HasTransparency=r("FPDFPage_HasTransparency",1),e._FPDFPageObj_Destroy=r("FPDFPageObj_Destroy",1),e._FPDFPageObj_GetMarkedContentID=r("FPDFPageObj_GetMarkedContentID",1),e._FPDFPageObj_CountMarks=r("FPDFPageObj_CountMarks",1),e._FPDFPageObj_GetMark=r("FPDFPageObj_GetMark",2),e._FPDFPageObj_AddMark=r("FPDFPageObj_AddMark",2),e._FPDFPageObj_RemoveMark=r("FPDFPageObj_RemoveMark",2),e._FPDFPageObjMark_GetName=r("FPDFPageObjMark_GetName",4),e._FPDFPageObjMark_CountParams=r("FPDFPageObjMark_CountParams",1),e._FPDFPageObjMark_GetParamKey=r("FPDFPageObjMark_GetParamKey",5),e._FPDFPageObjMark_GetParamValueType=r("FPDFPageObjMark_GetParamValueType",2),e._FPDFPageObjMark_GetParamIntValue=r("FPDFPageObjMark_GetParamIntValue",3),e._FPDFPageObjMark_GetParamFloatValue=r("FPDFPageObjMark_GetParamFloatValue",3),e._FPDFPageObjMark_GetParamStringValue=r("FPDFPageObjMark_GetParamStringValue",5),e._FPDFPageObjMark_GetParamBlobValue=r("FPDFPageObjMark_GetParamBlobValue",5),e._FPDFPageObj_HasTransparency=r("FPDFPageObj_HasTransparency",1),e._FPDFPageObjMark_SetIntParam=r("FPDFPageObjMark_SetIntParam",5),e._FPDFPageObjMark_SetFloatParam=r("FPDFPageObjMark_SetFloatParam",5),e._FPDFPageObjMark_SetStringParam=r("FPDFPageObjMark_SetStringParam",5),e._FPDFPageObjMark_SetBlobParam=r("FPDFPageObjMark_SetBlobParam",6),e._FPDFPageObjMark_RemoveParam=r("FPDFPageObjMark_RemoveParam",3),e._FPDFPageObj_GetType=r("FPDFPageObj_GetType",1),e._FPDFPageObj_GetIsActive=r("FPDFPageObj_GetIsActive",2),e._FPDFPageObj_SetIsActive=r("FPDFPageObj_SetIsActive",2),e._FPDFPage_GenerateContent=r("FPDFPage_GenerateContent",1),e._FPDFPageObj_Transform=r("FPDFPageObj_Transform",7),e._FPDFPageObj_TransformF=r("FPDFPageObj_TransformF",2),e._FPDFPageObj_GetMatrix=r("FPDFPageObj_GetMatrix",2),e._FPDFPageObj_SetMatrix=r("FPDFPageObj_SetMatrix",2),e._FPDFPageObj_SetBlendMode=r("FPDFPageObj_SetBlendMode",2),e._FPDFPage_TransformAnnots=r("FPDFPage_TransformAnnots",7),e._FPDFPage_SetRotation=r("FPDFPage_SetRotation",2),e._FPDFPageObj_SetFillColor=r("FPDFPageObj_SetFillColor",5),e._FPDFPageObj_GetFillColor=r("FPDFPageObj_GetFillColor",5),e._FPDFPageObj_GetBounds=r("FPDFPageObj_GetBounds",5),e._FPDFPageObj_GetRotatedBounds=r("FPDFPageObj_GetRotatedBounds",2),e._FPDFPageObj_SetStrokeColor=r("FPDFPageObj_SetStrokeColor",5),e._FPDFPageObj_GetStrokeColor=r("FPDFPageObj_GetStrokeColor",5),e._FPDFPageObj_SetStrokeWidth=r("FPDFPageObj_SetStrokeWidth",2),e._FPDFPageObj_GetStrokeWidth=r("FPDFPageObj_GetStrokeWidth",2),e._FPDFPageObj_GetLineJoin=r("FPDFPageObj_GetLineJoin",1),e._FPDFPageObj_SetLineJoin=r("FPDFPageObj_SetLineJoin",2),e._FPDFPageObj_GetLineCap=r("FPDFPageObj_GetLineCap",1),e._FPDFPageObj_SetLineCap=r("FPDFPageObj_SetLineCap",2),e._FPDFPageObj_GetDashPhase=r("FPDFPageObj_GetDashPhase",2),e._FPDFPageObj_SetDashPhase=r("FPDFPageObj_SetDashPhase",2),e._FPDFPageObj_GetDashCount=r("FPDFPageObj_GetDashCount",1),e._FPDFPageObj_GetDashArray=r("FPDFPageObj_GetDashArray",3),e._FPDFPageObj_SetDashArray=r("FPDFPageObj_SetDashArray",4),e._FPDFFormObj_CountObjects=r("FPDFFormObj_CountObjects",1),e._FPDFFormObj_GetObject=r("FPDFFormObj_GetObject",2),e._FPDFFormObj_RemoveObject=r("FPDFFormObj_RemoveObject",2),e._FPDFPageObj_CreateNewPath=r("FPDFPageObj_CreateNewPath",2),e._FPDFPageObj_CreateNewRect=r("FPDFPageObj_CreateNewRect",4),e._FPDFPath_CountSegments=r("FPDFPath_CountSegments",1),e._FPDFPath_GetPathSegment=r("FPDFPath_GetPathSegment",2),e._FPDFPath_MoveTo=r("FPDFPath_MoveTo",3),e._FPDFPath_LineTo=r("FPDFPath_LineTo",3),e._FPDFPath_BezierTo=r("FPDFPath_BezierTo",7),e._FPDFPath_Close=r("FPDFPath_Close",1),e._FPDFPath_SetDrawMode=r("FPDFPath_SetDrawMode",3),e._FPDFPath_GetDrawMode=r("FPDFPath_GetDrawMode",3),e._FPDFPathSegment_GetPoint=r("FPDFPathSegment_GetPoint",3),e._FPDFPathSegment_GetType=r("FPDFPathSegment_GetType",1),e._FPDFPathSegment_GetClose=r("FPDFPathSegment_GetClose",1),e._FPDFPageObj_NewTextObj=r("FPDFPageObj_NewTextObj",3),e._FPDFText_SetText=r("FPDFText_SetText",2),e._FPDFText_SetCharcodes=r("FPDFText_SetCharcodes",3),e._FPDFText_LoadFont=r("FPDFText_LoadFont",5),e._FPDFText_LoadStandardFont=r("FPDFText_LoadStandardFont",2),e._FPDFText_LoadCidType2Font=r("FPDFText_LoadCidType2Font",6),e._FPDFTextObj_GetFontSize=r("FPDFTextObj_GetFontSize",2),e._FPDFTextObj_GetText=r("FPDFTextObj_GetText",4),e._FPDFTextObj_GetRenderedBitmap=r("FPDFTextObj_GetRenderedBitmap",4),e._FPDFFont_Close=r("FPDFFont_Close",1),e._FPDFPageObj_CreateTextObj=r("FPDFPageObj_CreateTextObj",3),e._FPDFTextObj_GetTextRenderMode=r("FPDFTextObj_GetTextRenderMode",1),e._FPDFTextObj_SetTextRenderMode=r("FPDFTextObj_SetTextRenderMode",2),e._FPDFTextObj_GetFont=r("FPDFTextObj_GetFont",1),e._FPDFFont_GetBaseFontName=r("FPDFFont_GetBaseFontName",3),e._FPDFFont_GetFamilyName=r("FPDFFont_GetFamilyName",3),e._FPDFFont_GetFontData=r("FPDFFont_GetFontData",4),e._FPDFFont_GetIsEmbedded=r("FPDFFont_GetIsEmbedded",1),e._FPDFFont_GetFlags=r("FPDFFont_GetFlags",1),e._FPDFFont_GetWeight=r("FPDFFont_GetWeight",1),e._FPDFFont_GetItalicAngle=r("FPDFFont_GetItalicAngle",2),e._FPDFFont_GetAscent=r("FPDFFont_GetAscent",3),e._FPDFFont_GetDescent=r("FPDFFont_GetDescent",3),e._FPDFFont_GetGlyphWidth=r("FPDFFont_GetGlyphWidth",4),e._FPDFFont_GetGlyphPath=r("FPDFFont_GetGlyphPath",3),e._FPDFGlyphPath_CountGlyphSegments=r("FPDFGlyphPath_CountGlyphSegments",1),e._FPDFGlyphPath_GetGlyphPathSegment=r("FPDFGlyphPath_GetGlyphPathSegment",2),e._EPDFText_RedactInRect=r("EPDFText_RedactInRect",4),e._EPDFText_RedactInQuads=r("EPDFText_RedactInQuads",5),e._FPDFDoc_GetPageMode=r("FPDFDoc_GetPageMode",1),e._FPDFPage_Flatten=r("FPDFPage_Flatten",2),e._FPDFPage_HasFormFieldAtPoint=r("FPDFPage_HasFormFieldAtPoint",4),e._FPDFPage_FormFieldZOrderAtPoint=r("FPDFPage_FormFieldZOrderAtPoint",4),e._malloc=r("malloc",1),e._free=r("free",1),e._FORM_OnMouseMove=r("FORM_OnMouseMove",5),e._FORM_OnMouseWheel=r("FORM_OnMouseWheel",6),e._FORM_OnFocus=r("FORM_OnFocus",5),e._FORM_OnLButtonDown=r("FORM_OnLButtonDown",5),e._FORM_OnLButtonUp=r("FORM_OnLButtonUp",5),e._FORM_OnLButtonDoubleClick=r("FORM_OnLButtonDoubleClick",5),e._FORM_OnRButtonDown=r("FORM_OnRButtonDown",5),e._FORM_OnRButtonUp=r("FORM_OnRButtonUp",5),e._FORM_OnKeyDown=r("FORM_OnKeyDown",4),e._FORM_OnKeyUp=r("FORM_OnKeyUp",4),e._FORM_OnChar=r("FORM_OnChar",4),e._FORM_GetFocusedText=r("FORM_GetFocusedText",4),e._FORM_GetSelectedText=r("FORM_GetSelectedText",4),e._FORM_ReplaceAndKeepSelection=r("FORM_ReplaceAndKeepSelection",3),e._FORM_ReplaceSelection=r("FORM_ReplaceSelection",3),e._FORM_SelectAllText=r("FORM_SelectAllText",2),e._FORM_CanUndo=r("FORM_CanUndo",2),e._FORM_CanRedo=r("FORM_CanRedo",2),e._FORM_Undo=r("FORM_Undo",2),e._FORM_Redo=r("FORM_Redo",2),e._FORM_ForceToKillFocus=r("FORM_ForceToKillFocus",1),e._FORM_GetFocusedAnnot=r("FORM_GetFocusedAnnot",3),e._FORM_SetFocusedAnnot=r("FORM_SetFocusedAnnot",2),e._FPDF_FFLDraw=r("FPDF_FFLDraw",9),e._FPDF_SetFormFieldHighlightColor=r("FPDF_SetFormFieldHighlightColor",3),e._FPDF_SetFormFieldHighlightAlpha=r("FPDF_SetFormFieldHighlightAlpha",2),e._FPDF_RemoveFormFieldHighlight=r("FPDF_RemoveFormFieldHighlight",1),e._FORM_OnAfterLoadPage=r("FORM_OnAfterLoadPage",2),e._FORM_OnBeforeClosePage=r("FORM_OnBeforeClosePage",2),e._FORM_DoDocumentJSAction=r("FORM_DoDocumentJSAction",1),e._FORM_DoDocumentOpenAction=r("FORM_DoDocumentOpenAction",1),e._FORM_DoDocumentAAction=r("FORM_DoDocumentAAction",2),e._FORM_DoPageAAction=r("FORM_DoPageAAction",3),e._FORM_SetIndexSelected=r("FORM_SetIndexSelected",4),e._FORM_IsIndexSelected=r("FORM_IsIndexSelected",3),e._FPDFDoc_GetJavaScriptActionCount=r("FPDFDoc_GetJavaScriptActionCount",1),e._FPDFDoc_GetJavaScriptAction=r("FPDFDoc_GetJavaScriptAction",2),e._FPDFDoc_CloseJavaScriptAction=r("FPDFDoc_CloseJavaScriptAction",1),e._FPDFJavaScriptAction_GetName=r("FPDFJavaScriptAction_GetName",3),e._FPDFJavaScriptAction_GetScript=r("FPDFJavaScriptAction_GetScript",3),e._FPDF_ImportPagesByIndex=r("FPDF_ImportPagesByIndex",5),e._FPDF_ImportPages=r("FPDF_ImportPages",4),e._FPDF_ImportNPagesToOne=r("FPDF_ImportNPagesToOne",5),e._FPDF_NewXObjectFromPage=r("FPDF_NewXObjectFromPage",3),e._FPDF_CloseXObject=r("FPDF_CloseXObject",1),e._FPDF_NewFormObjectFromXObject=r("FPDF_NewFormObjectFromXObject",1),e._FPDF_CopyViewerPreferences=r("FPDF_CopyViewerPreferences",2),e._FPDF_RenderPageBitmapWithColorScheme_Start=r("FPDF_RenderPageBitmapWithColorScheme_Start",10),e._FPDF_RenderPageBitmap_Start=r("FPDF_RenderPageBitmap_Start",9),e._FPDF_RenderPage_Continue=r("FPDF_RenderPage_Continue",2),e._FPDF_RenderPage_Close=r("FPDF_RenderPage_Close",1),e._FPDF_SaveWithVersion=r("FPDF_SaveWithVersion",4),e._FPDFText_GetCharIndexFromTextIndex=r("FPDFText_GetCharIndexFromTextIndex",2),e._FPDFText_GetTextIndexFromCharIndex=r("FPDFText_GetTextIndexFromCharIndex",2),e._FPDF_GetSignatureCount=r("FPDF_GetSignatureCount",1),e._FPDF_GetSignatureObject=r("FPDF_GetSignatureObject",2),e._FPDFSignatureObj_GetContents=r("FPDFSignatureObj_GetContents",3),e._FPDFSignatureObj_GetByteRange=r("FPDFSignatureObj_GetByteRange",3),e._FPDFSignatureObj_GetSubFilter=r("FPDFSignatureObj_GetSubFilter",3),e._FPDFSignatureObj_GetReason=r("FPDFSignatureObj_GetReason",3),e._FPDFSignatureObj_GetTime=r("FPDFSignatureObj_GetTime",3),e._FPDFSignatureObj_GetDocMDPPermission=r("FPDFSignatureObj_GetDocMDPPermission",1),e._FPDF_StructTree_GetForPage=r("FPDF_StructTree_GetForPage",1),e._FPDF_StructTree_Close=r("FPDF_StructTree_Close",1),e._FPDF_StructTree_CountChildren=r("FPDF_StructTree_CountChildren",1),e._FPDF_StructTree_GetChildAtIndex=r("FPDF_StructTree_GetChildAtIndex",2),e._FPDF_StructElement_GetAltText=r("FPDF_StructElement_GetAltText",3),e._FPDF_StructElement_GetActualText=r("FPDF_StructElement_GetActualText",3),e._FPDF_StructElement_GetID=r("FPDF_StructElement_GetID",3),e._FPDF_StructElement_GetLang=r("FPDF_StructElement_GetLang",3),e._FPDF_StructElement_GetAttributeCount=r("FPDF_StructElement_GetAttributeCount",1),e._FPDF_StructElement_GetAttributeAtIndex=r("FPDF_StructElement_GetAttributeAtIndex",2),e._FPDF_StructElement_GetStringAttribute=r("FPDF_StructElement_GetStringAttribute",4),e._FPDF_StructElement_GetMarkedContentID=r("FPDF_StructElement_GetMarkedContentID",1),e._FPDF_StructElement_GetType=r("FPDF_StructElement_GetType",3),e._FPDF_StructElement_GetObjType=r("FPDF_StructElement_GetObjType",3),e._FPDF_StructElement_GetTitle=r("FPDF_StructElement_GetTitle",3),e._FPDF_StructElement_CountChildren=r("FPDF_StructElement_CountChildren",1),e._FPDF_StructElement_GetChildAtIndex=r("FPDF_StructElement_GetChildAtIndex",2),e._FPDF_StructElement_GetChildMarkedContentID=r("FPDF_StructElement_GetChildMarkedContentID",2),e._FPDF_StructElement_GetParent=r("FPDF_StructElement_GetParent",1),e._FPDF_StructElement_Attr_GetCount=r("FPDF_StructElement_Attr_GetCount",1),e._FPDF_StructElement_Attr_GetName=r("FPDF_StructElement_Attr_GetName",5),e._FPDF_StructElement_Attr_GetValue=r("FPDF_StructElement_Attr_GetValue",2),e._FPDF_StructElement_Attr_GetType=r("FPDF_StructElement_Attr_GetType",1),e._FPDF_StructElement_Attr_GetBooleanValue=r("FPDF_StructElement_Attr_GetBooleanValue",2),e._FPDF_StructElement_Attr_GetNumberValue=r("FPDF_StructElement_Attr_GetNumberValue",2),e._FPDF_StructElement_Attr_GetStringValue=r("FPDF_StructElement_Attr_GetStringValue",4),e._FPDF_StructElement_Attr_GetBlobValue=r("FPDF_StructElement_Attr_GetBlobValue",4),e._FPDF_StructElement_Attr_CountChildren=r("FPDF_StructElement_Attr_CountChildren",1),e._FPDF_StructElement_Attr_GetChildAtIndex=r("FPDF_StructElement_Attr_GetChildAtIndex",2),e._FPDF_StructElement_GetMarkedContentIdCount=r("FPDF_StructElement_GetMarkedContentIdCount",1),e._FPDF_StructElement_GetMarkedContentIdAtIndex=r("FPDF_StructElement_GetMarkedContentIdAtIndex",2),e._FPDF_AddInstalledFont=r("FPDF_AddInstalledFont",3),e._FPDF_SetSystemFontInfo=r("FPDF_SetSystemFontInfo",1),e._FPDF_GetDefaultTTFMap=r("FPDF_GetDefaultTTFMap",0),e._FPDF_GetDefaultTTFMapCount=r("FPDF_GetDefaultTTFMapCount",0),e._FPDF_GetDefaultTTFMapEntry=r("FPDF_GetDefaultTTFMapEntry",1),e._FPDF_GetDefaultSystemFontInfo=r("FPDF_GetDefaultSystemFontInfo",0),e._FPDF_FreeDefaultSystemFontInfo=r("FPDF_FreeDefaultSystemFontInfo",1),e._FPDFText_LoadPage=r("FPDFText_LoadPage",1),e._FPDFText_ClosePage=r("FPDFText_ClosePage",1),e._FPDFText_CountChars=r("FPDFText_CountChars",1),e._FPDFText_GetUnicode=r("FPDFText_GetUnicode",2),e._FPDFText_GetTextObject=r("FPDFText_GetTextObject",2),e._FPDFText_IsGenerated=r("FPDFText_IsGenerated",2),e._FPDFText_IsHyphen=r("FPDFText_IsHyphen",2),e._FPDFText_HasUnicodeMapError=r("FPDFText_HasUnicodeMapError",2),e._FPDFText_GetFontSize=r("FPDFText_GetFontSize",2),e._FPDFText_GetFontInfo=r("FPDFText_GetFontInfo",5),e._FPDFText_GetFontWeight=r("FPDFText_GetFontWeight",2),e._FPDFText_GetFillColor=r("FPDFText_GetFillColor",6),e._FPDFText_GetStrokeColor=r("FPDFText_GetStrokeColor",6),e._FPDFText_GetCharAngle=r("FPDFText_GetCharAngle",2),e._FPDFText_GetCharBox=r("FPDFText_GetCharBox",6),e._FPDFText_GetLooseCharBox=r("FPDFText_GetLooseCharBox",3),e._FPDFText_GetMatrix=r("FPDFText_GetMatrix",3),e._FPDFText_GetCharOrigin=r("FPDFText_GetCharOrigin",4),e._FPDFText_GetCharIndexAtPos=r("FPDFText_GetCharIndexAtPos",5),e._FPDFText_GetText=r("FPDFText_GetText",4),e._FPDFText_CountRects=r("FPDFText_CountRects",3),e._FPDFText_GetRect=r("FPDFText_GetRect",6),e._FPDFText_GetBoundedText=r("FPDFText_GetBoundedText",7),e._FPDFText_FindStart=r("FPDFText_FindStart",4),e._FPDFText_FindNext=r("FPDFText_FindNext",1),e._FPDFText_FindPrev=r("FPDFText_FindPrev",1),e._FPDFText_GetSchResultIndex=r("FPDFText_GetSchResultIndex",1),e._FPDFText_GetSchCount=r("FPDFText_GetSchCount",1),e._FPDFText_FindClose=r("FPDFText_FindClose",1),e._FPDFLink_LoadWebLinks=r("FPDFLink_LoadWebLinks",1),e._FPDFLink_CountWebLinks=r("FPDFLink_CountWebLinks",1),e._FPDFLink_GetURL=r("FPDFLink_GetURL",4),e._FPDFLink_CountRects=r("FPDFLink_CountRects",2),e._FPDFLink_GetRect=r("FPDFLink_GetRect",7),e._FPDFLink_GetTextRange=r("FPDFLink_GetTextRange",4),e._FPDFLink_CloseWebLinks=r("FPDFLink_CloseWebLinks",1),e._FPDFPage_GetDecodedThumbnailData=r("FPDFPage_GetDecodedThumbnailData",3),e._FPDFPage_GetRawThumbnailData=r("FPDFPage_GetRawThumbnailData",3),e._FPDFPage_GetThumbnailAsBitmap=r("FPDFPage_GetThumbnailAsBitmap",1),e._FPDFPage_SetMediaBox=r("FPDFPage_SetMediaBox",5),e._FPDFPage_SetCropBox=r("FPDFPage_SetCropBox",5),e._FPDFPage_SetBleedBox=r("FPDFPage_SetBleedBox",5),e._FPDFPage_SetTrimBox=r("FPDFPage_SetTrimBox",5),e._FPDFPage_SetArtBox=r("FPDFPage_SetArtBox",5),e._FPDFPage_GetMediaBox=r("FPDFPage_GetMediaBox",5),e._FPDFPage_GetCropBox=r("FPDFPage_GetCropBox",5),e._FPDFPage_GetBleedBox=r("FPDFPage_GetBleedBox",5),e._FPDFPage_GetTrimBox=r("FPDFPage_GetTrimBox",5),e._FPDFPage_GetArtBox=r("FPDFPage_GetArtBox",5),e._FPDFPage_TransFormWithClip=r("FPDFPage_TransFormWithClip",3),e._FPDFPageObj_TransformClipPath=r("FPDFPageObj_TransformClipPath",7),e._FPDFPageObj_GetClipPath=r("FPDFPageObj_GetClipPath",1),e._FPDFClipPath_CountPaths=r("FPDFClipPath_CountPaths",1),e._FPDFClipPath_CountPathSegments=r("FPDFClipPath_CountPathSegments",2),e._FPDFClipPath_GetPathSegment=r("FPDFClipPath_GetPathSegment",3),e._FPDF_CreateClipPath=r("FPDF_CreateClipPath",4),e._FPDF_DestroyClipPath=r("FPDF_DestroyClipPath",1),e._FPDFPage_InsertClipPath=r("FPDFPage_InsertClipPath",2),e._FPDF_InitLibrary=r("FPDF_InitLibrary",0),e._FPDF_DestroyLibrary=r("FPDF_DestroyLibrary",0),e._FPDF_SetSandBoxPolicy=r("FPDF_SetSandBoxPolicy",2),e._FPDF_LoadDocument=r("FPDF_LoadDocument",2),e._FPDF_GetFormType=r("FPDF_GetFormType",1),e._FPDF_LoadXFA=r("FPDF_LoadXFA",1),e._FPDF_LoadMemDocument=r("FPDF_LoadMemDocument",3),e._FPDF_LoadMemDocument64=r("FPDF_LoadMemDocument64",3),e._FPDF_LoadCustomDocument=r("FPDF_LoadCustomDocument",2),e._FPDF_GetFileVersion=r("FPDF_GetFileVersion",2),e._FPDF_DocumentHasValidCrossReferenceTable=r("FPDF_DocumentHasValidCrossReferenceTable",1),e._FPDF_GetDocPermissions=r("FPDF_GetDocPermissions",1),e._FPDF_GetDocUserPermissions=r("FPDF_GetDocUserPermissions",1),e._FPDF_GetSecurityHandlerRevision=r("FPDF_GetSecurityHandlerRevision",1),e._EPDF_SetEncryption=r("EPDF_SetEncryption",4),e._EPDF_RemoveEncryption=r("EPDF_RemoveEncryption",1),e._EPDF_UnlockOwnerPermissions=r("EPDF_UnlockOwnerPermissions",2),e._EPDF_IsEncrypted=r("EPDF_IsEncrypted",1),e._EPDF_IsOwnerUnlocked=r("EPDF_IsOwnerUnlocked",1),e._FPDF_GetPageCount=r("FPDF_GetPageCount",1),e._FPDF_LoadPage=r("FPDF_LoadPage",2),e._EPDFDoc_LoadPageByObjectNumber=r("EPDFDoc_LoadPageByObjectNumber",2),e._EPDFDoc_GetPageObjectNumberByIndex=r("EPDFDoc_GetPageObjectNumberByIndex",2),e._EPDFPage_GetObjectNumber=r("EPDFPage_GetObjectNumber",1),e._FPDF_GetPageWidthF=r("FPDF_GetPageWidthF",1),e._FPDF_GetPageWidth=r("FPDF_GetPageWidth",1),e._FPDF_GetPageHeightF=r("FPDF_GetPageHeightF",1),e._FPDF_GetPageHeight=r("FPDF_GetPageHeight",1),e._FPDF_GetPageBoundingBox=r("FPDF_GetPageBoundingBox",2),e._FPDF_RenderPageBitmap=r("FPDF_RenderPageBitmap",8),e._FPDF_RenderPageBitmapWithMatrix=r("FPDF_RenderPageBitmapWithMatrix",5),e._EPDF_RenderAnnotBitmap=r("EPDF_RenderAnnotBitmap",6),e._EPDF_RenderAnnotBitmapUnrotated=r("EPDF_RenderAnnotBitmapUnrotated",6),e._FPDF_ClosePage=r("FPDF_ClosePage",1),e._FPDF_CloseDocument=r("FPDF_CloseDocument",1),e._FPDF_GetLastError=r("FPDF_GetLastError",0),e._FPDF_DeviceToPage=r("FPDF_DeviceToPage",10),e._FPDF_PageToDevice=r("FPDF_PageToDevice",10),e._FPDFBitmap_Create=r("FPDFBitmap_Create",3),e._FPDFBitmap_CreateEx=r("FPDFBitmap_CreateEx",5),e._FPDFBitmap_GetFormat=r("FPDFBitmap_GetFormat",1),e._FPDFBitmap_FillRect=r("FPDFBitmap_FillRect",6),e._FPDFBitmap_GetBuffer=r("FPDFBitmap_GetBuffer",1),e._FPDFBitmap_GetWidth=r("FPDFBitmap_GetWidth",1),e._FPDFBitmap_GetHeight=r("FPDFBitmap_GetHeight",1),e._FPDFBitmap_GetStride=r("FPDFBitmap_GetStride",1),e._FPDFBitmap_Destroy=r("FPDFBitmap_Destroy",1),e._FPDF_GetPageSizeByIndexF=r("FPDF_GetPageSizeByIndexF",3),e._EPDF_GetPageRotationByIndex=r("EPDF_GetPageRotationByIndex",2),e._EPDF_GetPageBoxByIndex=r("EPDF_GetPageBoxByIndex",4),e._EPDF_GetPageSizeByIndexNormalized=r("EPDF_GetPageSizeByIndexNormalized",3),e._EPDF_LoadPageNormalized=r("EPDF_LoadPageNormalized",3),e._FPDF_GetPageSizeByIndex=r("FPDF_GetPageSizeByIndex",4),e._FPDF_VIEWERREF_GetPrintScaling=r("FPDF_VIEWERREF_GetPrintScaling",1),e._FPDF_VIEWERREF_GetNumCopies=r("FPDF_VIEWERREF_GetNumCopies",1),e._FPDF_VIEWERREF_GetPrintPageRange=r("FPDF_VIEWERREF_GetPrintPageRange",1),e._FPDF_VIEWERREF_GetPrintPageRangeCount=r("FPDF_VIEWERREF_GetPrintPageRangeCount",1),e._FPDF_VIEWERREF_GetPrintPageRangeElement=r("FPDF_VIEWERREF_GetPrintPageRangeElement",2),e._FPDF_VIEWERREF_GetDuplex=r("FPDF_VIEWERREF_GetDuplex",1),e._FPDF_VIEWERREF_GetName=r("FPDF_VIEWERREF_GetName",4),e._FPDF_CountNamedDests=r("FPDF_CountNamedDests",1),e._FPDF_GetNamedDestByName=r("FPDF_GetNamedDestByName",2),e._FPDF_GetNamedDest=r("FPDF_GetNamedDest",4),e._FPDF_GetXFAPacketCount=r("FPDF_GetXFAPacketCount",1),e._FPDF_GetXFAPacketName=r("FPDF_GetXFAPacketName",4),e._FPDF_GetXFAPacketContent=r("FPDF_GetXFAPacketContent",5),e._FPDF_GetTrailerEnds=r("FPDF_GetTrailerEnds",3);var Ca=r("strerror",1),Ta=r("fflush",1),Oa=r("emscripten_builtin_memalign",2),ft=r("setThrew",2),sr=()=>(sr=qe.emscripten_stack_init)(),Rn=()=>(Rn=qe.emscripten_stack_get_end)(),ur=t=>(ur=qe._emscripten_stack_restore)(t),lr=t=>(lr=qe._emscripten_stack_alloc)(t),cr=()=>(cr=qe.emscripten_stack_get_current)();e.dynCall_j=r("dynCall_j",1),e.dynCall_ji=r("dynCall_ji",2),e.dynCall_iiij=r("dynCall_iiij",5),e.dynCall_jji=r("dynCall_jji",4),e.dynCall_iji=r("dynCall_iji",4),e.dynCall_viijii=r("dynCall_viijii",7),e.dynCall_jij=r("dynCall_jij",4),e.dynCall_iij=r("dynCall_iij",4),e.dynCall_iiji=r("dynCall_iiji",5),e.dynCall_jiji=r("dynCall_jiji",5),e.dynCall_iiiiij=r("dynCall_iiiiij",7),e.dynCall_iiiiijj=r("dynCall_iiiiijj",9),e.dynCall_iiiiiijj=r("dynCall_iiiiiijj",10),e.dynCall_viji=r("dynCall_viji",5);function Ra(t,n,i,c){var d=it();try{nt(t)(n,i,c)}catch(D){if(Ze(d),D!==D+0)throw D;ft(1,0)}}function Ma(t,n){var i=it();try{return nt(t)(n)}catch(c){if(Ze(i),c!==c+0)throw c;ft(1,0)}}function Ia(t,n,i){var c=it();try{return nt(t)(n,i)}catch(d){if(Ze(c),d!==d+0)throw d;ft(1,0)}}function Ba(t,n,i,c){var d=it();try{return nt(t)(n,i,c)}catch(D){if(Ze(d),D!==D+0)throw D;ft(1,0)}}function ja(t,n,i,c,d){var D=it();try{return nt(t)(n,i,c,d)}catch(v){if(Ze(D),v!==v+0)throw v;ft(1,0)}}function La(t,n,i){var c=it();try{nt(t)(n,i)}catch(d){if(Ze(c),d!==d+0)throw d;ft(1,0)}}function Ua(t,n){var i=it();try{nt(t)(n)}catch(c){if(Ze(i),c!==c+0)throw c;ft(1,0)}}function Na(t){var n=it();try{nt(t)()}catch(i){if(Ze(n),i!==i+0)throw i;ft(1,0)}}function za(t,n,i,c,d){var D=it();try{nt(t)(n,i,c,d)}catch(v){if(Ze(D),v!==v+0)throw v;ft(1,0)}}function Wa(t,n,i,c,d,D,v,x,$,de){var Pe=it();try{nt(t)(n,i,c,d,D,v,x,$,de)}catch(ye){if(Ze(Pe),ye!==ye+0)throw ye;ft(1,0)}}e.wasmExports=qe,e.ccall=ar,e.cwrap=Sa,e.addFunction=va,e.removeFunction=xa,e.setValue=nn,e.getValue=at,e.UTF8ToString=St,e.stringToUTF8=Gt,e.UTF16ToString=ba,e.stringToUTF16=Ga;var Va=["writeI53ToI64","writeI53ToI64Clamped","writeI53ToI64Signaling","writeI53ToU64Clamped","writeI53ToU64Signaling","readI53FromI64","readI53FromU64","convertI32PairToI53","convertU32PairToI53","getTempRet0","setTempRet0","exitJS","inetPton4","inetNtop4","inetPton6","inetNtop6","readSockaddr","writeSockaddr","emscriptenLog","readEmAsmArgs","jstoi_q","listenOnce","autoResumeAudioContext","dynCallLegacy","getDynCaller","dynCall","handleException","keepRuntimeAlive","runtimeKeepalivePush","runtimeKeepalivePop","callUserCallback","maybeExit","asmjsMangle","HandleAllocator","getNativeTypeSize","STACK_SIZE","STACK_ALIGN","POINTER_SIZE","ASSERTIONS","reallyNegative","unSign","strLen","reSign","formatString","intArrayToString","AsciiToString","lengthBytesUTF16","UTF32ToString","stringToUTF32","lengthBytesUTF32","stringToNewUTF8","registerKeyEventCallback","maybeCStringToJsString","findEventTarget","getBoundingClientRect","fillMouseEventData","registerMouseEventCallback","registerWheelEventCallback","registerUiEventCallback","registerFocusEventCallback","fillDeviceOrientationEventData","registerDeviceOrientationEventCallback","fillDeviceMotionEventData","registerDeviceMotionEventCallback","screenOrientation","fillOrientationChangeEventData","registerOrientationChangeEventCallback","fillFullscreenChangeEventData","registerFullscreenChangeEventCallback","JSEvents_requestFullscreen","JSEvents_resizeCanvasForFullscreen","registerRestoreOldStyle","hideEverythingExceptGivenElement","restoreHiddenElements","setLetterbox","softFullscreenResizeWebGLRenderTarget","doRequestFullscreen","fillPointerlockChangeEventData","registerPointerlockChangeEventCallback","registerPointerlockErrorEventCallback","requestPointerLock","fillVisibilityChangeEventData","registerVisibilityChangeEventCallback","registerTouchEventCallback","fillGamepadEventData","registerGamepadEventCallback","registerBeforeUnloadEventCallback","fillBatteryEventData","battery","registerBatteryEventCallback","setCanvasElementSize","getCanvasElementSize","jsStackTrace","getCallstack","convertPCtoSourceLocation","checkWasiClock","wasiRightsToMuslOFlags","wasiOFlagsToMuslOFlags","createDyncallWrapper","safeSetTimeout","setImmediateWrapped","clearImmediateWrapped","polyfillSetImmediate","registerPostMainLoop","registerPreMainLoop","getPromise","makePromise","idsToPromises","makePromiseCallback","ExceptionInfo","findMatchingCatch","Browser_asyncPrepareDataCounter","safeRequestAnimationFrame","arraySum","addDays","getSocketFromFD","getSocketAddress","FS_unlink","FS_mkdirTree","_setNetworkCallback","heapObjectForWebGLType","toTypedArrayIndex","webgl_enable_ANGLE_instanced_arrays","webgl_enable_OES_vertex_array_object","webgl_enable_WEBGL_draw_buffers","webgl_enable_WEBGL_multi_draw","webgl_enable_EXT_polygon_offset_clamp","webgl_enable_EXT_clip_control","webgl_enable_WEBGL_polygon_mode","emscriptenWebGLGet","computeUnpackAlignedImageSize","colorChannelsInGlTextureFormat","emscriptenWebGLGetTexPixelData","emscriptenWebGLGetUniform","webglGetUniformLocation","webglPrepareUniformLocationsBeforeFirstUse","webglGetLeftBracePos","emscriptenWebGLGetVertexAttrib","__glGetActiveAttribOrUniform","writeGLArray","registerWebGlEventCallback","runAndAbortIfError","ALLOC_NORMAL","ALLOC_STACK","allocate","writeStringToMemory","writeAsciiToMemory","setErrNo","demangle","stackTrace"];Va.forEach(Le);var Ha=["run","addOnPreRun","addOnInit","addOnPreMain","addOnExit","addOnPostRun","addRunDependency","removeRunDependency","out","err","callMain","abort","wasmMemory","writeStackCookie","checkStackCookie","convertI32PairToI53Checked","stackSave","stackRestore","stackAlloc","ptrToString","zeroMemory","getHeapMax","growMemory","ENV","ERRNO_CODES","strError","DNS","Protocols","Sockets","initRandomFill","randomFill","timers","warnOnce","readEmAsmArgsArray","jstoi_s","getExecutableName","asyncLoad","alignMemory","mmapAlloc","wasmTable","noExitRuntime","getCFunc","uleb128Encode","sigToWasmTypes","generateFuncType","convertJsFunctionToWasm","freeTableIndexes","functionsInTableMap","getEmptyTableSlot","updateTableMap","getFunctionAddress","PATH","PATH_FS","UTF8Decoder","UTF8ArrayToString","stringToUTF8Array","lengthBytesUTF8","intArrayFromString","stringToAscii","UTF16Decoder","stringToUTF8OnStack","writeArrayToMemory","JSEvents","specialHTMLTargets","findCanvasEventTarget","currentFullscreenStrategy","restoreOldWindowedStyle","UNWIND_CACHE","ExitStatus","getEnvStrings","doReadv","doWritev","promiseMap","uncaughtExceptionCount","exceptionLast","exceptionCaught","Browser","getPreloadedImageData__data","wget","MONTH_DAYS_REGULAR","MONTH_DAYS_LEAP","MONTH_DAYS_REGULAR_CUMULATIVE","MONTH_DAYS_LEAP_CUMULATIVE","isLeapYear","ydayFromDate","SYSCALLS","preloadPlugins","FS_createPreloadedFile","FS_modeStringToFlags","FS_getMode","FS_stdin_getChar_buffer","FS_stdin_getChar","FS_createPath","FS_createDevice","FS_readFile","FS","FS_createDataFile","FS_createLazyFile","MEMFS","TTY","PIPEFS","SOCKFS","tempFixedLengthArray","miniTempWebGLFloatBuffers","miniTempWebGLIntBuffers","GL","AL","GLUT","EGL","GLEW","IDBStore","SDL","SDL_gfx","allocateUTF8","allocateUTF8OnStack","print","printErr"];Ha.forEach(yt);var an,Fr;I=function t(){an||mr(),an||(I=t)};function Ka(){sr(),ge()}function mr(){if(J>0||(Ka(),!Fr&&(Fr=1,M(),J>0)))return;function t(){var n;an||(an=1,e.calledRun=1,!B&&(j(),s(e),(n=e.onRuntimeInitialized)==null||n.call(e),A(!e._main,\'compiled without a main, but one is present. if you added it from JS, use Module["onRuntimeInitialized"]\'),z()))}e.setStatus?(e.setStatus("Running..."),setTimeout(()=>{setTimeout(()=>e.setStatus(""),1),t()},1)):t(),_e()}if(e.preInit)for(typeof e.preInit=="function"&&(e.preInit=[e.preInit]);e.preInit.length>0;)e.preInit.pop()();mr(),a=F;for(let t of Object.keys(e))t in o||Object.defineProperty(o,t,{configurable:!0,get(){k(`Access to module property (\'${t}\') is no longer possible via the module constructor argument; Instead, use the result of the module constructor.`)}});return a})})(),$n={EPDF_GetMetaKeyCount:[["number","boolean"],"number"],EPDF_GetMetaKeyName:[["number","number","boolean","number","number"],"number"],EPDF_GetMetaTrapped:[["number"],"number"],EPDF_GetPageBoxByIndex:[["number","number","number","number"],"boolean"],EPDF_GetPageRotationByIndex:[["number","number"],"number"],EPDF_GetPageSizeByIndexNormalized:[["number","number","number"],"boolean"],EPDF_HasMetaText:[["number","string"],"boolean"],EPDF_IsEncrypted:[["number"],"boolean"],EPDF_IsOwnerUnlocked:[["number"],"boolean"],EPDF_LoadPageNormalized:[["number","number","number"],"number"],EPDF_PNG_EncodeRGBA:[["number","number","number","number","number","number"],"number"],EPDF_RemoveEncryption:[["number"],"boolean"],EPDF_RenderAnnotBitmap:[["number","number","number","number","number","number"],"boolean"],EPDF_RenderAnnotBitmapUnrotated:[["number","number","number","number","number","number"],"boolean"],EPDF_SetEncryption:[["number","string","string","number"],"boolean"],EPDF_SetMetaText:[["number","string","number"],"boolean"],EPDF_SetMetaTrapped:[["number","number"],"boolean"],EPDF_UnlockOwnerPermissions:[["number","string"],"boolean"],EPDFAction_CreateGoTo:[["number","number"],"number"],EPDFAction_CreateGoToNamed:[["number","string"],"number"],EPDFAction_CreateLaunch:[["number","number"],"number"],EPDFAction_CreateRemoteGoToByName:[["number","number","number"],"number"],EPDFAction_CreateRemoteGoToDest:[["number","number","number"],"number"],EPDFAction_CreateURI:[["number","string"],"number"],EPDFAnnot_ApplyRedaction:[["number","number"],"boolean"],EPDFAnnot_ClearBorderEffect:[["number"],"boolean"],EPDFAnnot_ClearColor:[["number","number"],"boolean"],EPDFAnnot_ClearMKColor:[["number","number"],"boolean"],EPDFAnnot_ClearRectangleDifferences:[["number"],"boolean"],EPDFAnnot_ExportAppearanceAsDocument:[["number"],"number"],EPDFAnnot_ExportMultipleAppearancesAsDocument:[["number","number"],"number"],EPDFAnnot_Flatten:[["number","number"],"boolean"],EPDFAnnot_GenerateAppearance:[["number"],"boolean"],EPDFAnnot_GenerateAppearanceWithBlend:[["number","number"],"boolean"],EPDFAnnot_GenerateFormFieldAP:[["number"],"boolean"],EPDFAnnot_GetAPMatrix:[["number","number","number"],"boolean"],EPDFAnnot_GetAvailableAppearanceModes:[["number"],"number"],EPDFAnnot_GetBlendMode:[["number"],"number"],EPDFAnnot_GetBorderDashPattern:[["number","number","number"],"boolean"],EPDFAnnot_GetBorderDashPatternCount:[["number"],"number"],EPDFAnnot_GetBorderEffect:[["number","number"],"boolean"],EPDFAnnot_GetBorderStyle:[["number","number"],"number"],EPDFAnnot_GetButtonExportValue:[["number","number","number"],"number"],EPDFAnnot_GetCalloutLine:[["number","number","number"],"number"],EPDFAnnot_GetCalloutLineCount:[["number"],"number"],EPDFAnnot_GetColor:[["number","number","number","number","number"],"boolean"],EPDFAnnot_GetDefaultAppearance:[["number","number","number","number","number","number"],"boolean"],EPDFAnnot_GetExtendedRotation:[["number","number"],"boolean"],EPDFAnnot_GetFormFieldObjectNumber:[["number","number"],"number"],EPDFAnnot_GetFormFieldRawValue:[["number","number","number","number"],"number"],EPDFAnnot_GetIntent:[["number","number","number"],"number"],EPDFAnnot_GetLineEndings:[["number","number","number"],"boolean"],EPDFAnnot_GetMKColor:[["number","number","number","number","number"],"boolean"],EPDFAnnot_GetName:[["number"],"number"],EPDFAnnot_GetObjectNumber:[["number"],"number"],EPDFAnnot_GetOpacity:[["number","number"],"boolean"],EPDFAnnot_GetOverlayText:[["number","number","number"],"number"],EPDFAnnot_GetOverlayTextRepeat:[["number"],"boolean"],EPDFAnnot_GetRect:[["number","number"],"boolean"],EPDFAnnot_GetRectangleDifferences:[["number","number","number","number","number"],"boolean"],EPDFAnnot_GetReplyType:[["number"],"number"],EPDFAnnot_GetRichContent:[["number","number","number"],"number"],EPDFAnnot_GetRotate:[["number","number"],"boolean"],EPDFAnnot_GetTextAlignment:[["number"],"number"],EPDFAnnot_GetUnrotatedRect:[["number","number"],"boolean"],EPDFAnnot_GetVerticalAlignment:[["number"],"number"],EPDFAnnot_HasAppearanceStream:[["number","number"],"boolean"],EPDFAnnot_SetAction:[["number","number"],"boolean"],EPDFAnnot_SetAPMatrix:[["number","number","number"],"boolean"],EPDFAnnot_SetAppearanceFromPage:[["number","number","number"],"boolean"],EPDFAnnot_SetBorderDashPattern:[["number","number","number"],"boolean"],EPDFAnnot_SetBorderEffect:[["number","number"],"boolean"],EPDFAnnot_SetBorderStyle:[["number","number","number"],"boolean"],EPDFAnnot_SetCalloutLine:[["number","number","number"],"boolean"],EPDFAnnot_SetColor:[["number","number","number","number","number"],"boolean"],EPDFAnnot_SetDefaultAppearance:[["number","number","number","number","number","number"],"boolean"],EPDFAnnot_SetExtendedRotation:[["number","number"],"boolean"],EPDFAnnot_SetFormFieldName:[["number","number","number"],"boolean"],EPDFAnnot_SetFormFieldOptions:[["number","number","number","number"],"boolean"],EPDFAnnot_SetFormFieldValue:[["number","number","number"],"boolean"],EPDFAnnot_SetIntent:[["number","string"],"boolean"],EPDFAnnot_SetLine:[["number","number","number"],"boolean"],EPDFAnnot_SetLineEndings:[["number","number","number"],"boolean"],EPDFAnnot_SetLinkedAnnot:[["number","string","number"],"boolean"],EPDFAnnot_SetMKColor:[["number","number","number","number","number"],"boolean"],EPDFAnnot_SetName:[["number","number"],"boolean"],EPDFAnnot_SetNumberValue:[["number","string","number"],"boolean"],EPDFAnnot_SetOpacity:[["number","number"],"boolean"],EPDFAnnot_SetOverlayText:[["number","number"],"boolean"],EPDFAnnot_SetOverlayTextRepeat:[["number","boolean"],"boolean"],EPDFAnnot_SetRectangleDifferences:[["number","number","number","number","number"],"boolean"],EPDFAnnot_SetReplyType:[["number","number"],"boolean"],EPDFAnnot_SetRotate:[["number","number"],"boolean"],EPDFAnnot_SetTextAlignment:[["number","number"],"boolean"],EPDFAnnot_SetUnrotatedRect:[["number","number"],"boolean"],EPDFAnnot_SetVerticalAlignment:[["number","number"],"boolean"],EPDFAnnot_SetVertices:[["number","number","number"],"boolean"],EPDFAnnot_ShareFormField:[["number","number","number"],"boolean"],EPDFAnnot_UpdateAppearanceToRect:[["number","number"],"boolean"],EPDFAttachment_GetDescription:[["number","number","number"],"number"],EPDFAttachment_GetIntegerValue:[["number","string","number"],"boolean"],EPDFAttachment_SetDescription:[["number","number"],"boolean"],EPDFAttachment_SetSubtype:[["number","string"],"boolean"],EPDFBookmark_AppendChild:[["number","number","number"],"number"],EPDFBookmark_Clear:[["number"],"boolean"],EPDFBookmark_ClearTarget:[["number"],"boolean"],EPDFBookmark_Create:[["number","number"],"number"],EPDFBookmark_Delete:[["number","number"],"boolean"],EPDFBookmark_InsertAfter:[["number","number","number","number"],"number"],EPDFBookmark_SetAction:[["number","number","number"],"boolean"],EPDFBookmark_SetDest:[["number","number","number"],"boolean"],EPDFBookmark_SetTitle:[["number","number"],"boolean"],EPDFCatalog_GetLanguage:[["number","number","number"],"number"],EPDFDest_CreateRemoteView:[["number","number","number","number","number"],"number"],EPDFDest_CreateRemoteXYZ:[["number","number","boolean","number","boolean","number","boolean","number"],"number"],EPDFDest_CreateView:[["number","number","number","number"],"number"],EPDFDest_CreateXYZ:[["number","boolean","number","boolean","number","boolean","number"],"number"],EPDFDoc_GetPageObjectNumberByIndex:[["number","number"],"number"],EPDFDoc_LoadPageByObjectNumber:[["number","number"],"number"],EPDFImageObj_SetJpeg:[["number","number","number","number","number"],"boolean"],EPDFImageObj_SetPng:[["number","number","number","number","number"],"boolean"],EPDFNamedDest_Remove:[["number","string"],"boolean"],EPDFNamedDest_SetDest:[["number","string","number"],"boolean"],EPDFPage_ApplyRedactions:[["number"],"boolean"],EPDFPage_CreateAnnot:[["number","number"],"number"],EPDFPage_CreateFormField:[["number","number","number","number"],"number"],EPDFPage_GetAnnotByName:[["number","number"],"number"],EPDFPage_GetAnnotByObjectNumber:[["number","number"],"number"],EPDFPage_GetAnnotCountRaw:[["number","number"],"number"],EPDFPage_GetAnnotRaw:[["number","number","number"],"number"],EPDFPage_GetObjectNumber:[["number"],"number"],EPDFPage_MoveAnnots:[["number","number","number","number"],"boolean"],EPDFPage_RemoveAnnot:[["number","number"],"boolean"],EPDFPage_RemoveAnnotByName:[["number","number"],"boolean"],EPDFPage_RemoveAnnotByObjectNumber:[["number","number"],"boolean"],EPDFPage_RemoveAnnotRaw:[["number","number","number"],"boolean"],EPDFText_RedactInQuads:[["number","number","number","boolean","boolean"],"boolean"],EPDFText_RedactInRect:[["number","number","boolean","boolean"],"boolean"],FORM_CanRedo:[["number","number"],"boolean"],FORM_CanUndo:[["number","number"],"boolean"],FORM_DoDocumentAAction:[["number","number"],null],FORM_DoDocumentJSAction:[["number"],null],FORM_DoDocumentOpenAction:[["number"],null],FORM_DoPageAAction:[["number","number","number"],null],FORM_ForceToKillFocus:[["number"],"boolean"],FORM_GetFocusedAnnot:[["number","number","number"],"boolean"],FORM_GetFocusedText:[["number","number","number","number"],"number"],FORM_GetSelectedText:[["number","number","number","number"],"number"],FORM_IsIndexSelected:[["number","number","number"],"boolean"],FORM_OnAfterLoadPage:[["number","number"],null],FORM_OnBeforeClosePage:[["number","number"],null],FORM_OnChar:[["number","number","number","number"],"boolean"],FORM_OnFocus:[["number","number","number","number","number"],"boolean"],FORM_OnKeyDown:[["number","number","number","number"],"boolean"],FORM_OnKeyUp:[["number","number","number","number"],"boolean"],FORM_OnLButtonDoubleClick:[["number","number","number","number","number"],"boolean"],FORM_OnLButtonDown:[["number","number","number","number","number"],"boolean"],FORM_OnLButtonUp:[["number","number","number","number","number"],"boolean"],FORM_OnMouseMove:[["number","number","number","number","number"],"boolean"],FORM_OnMouseWheel:[["number","number","number","number","number","number"],"boolean"],FORM_OnRButtonDown:[["number","number","number","number","number"],"boolean"],FORM_OnRButtonUp:[["number","number","number","number","number"],"boolean"],FORM_Redo:[["number","number"],"boolean"],FORM_ReplaceAndKeepSelection:[["number","number","number"],null],FORM_ReplaceSelection:[["number","number","number"],null],FORM_SelectAllText:[["number","number"],"boolean"],FORM_SetFocusedAnnot:[["number","number"],"boolean"],FORM_SetIndexSelected:[["number","number","number","boolean"],"boolean"],FORM_Undo:[["number","number"],"boolean"],FPDF_AddInstalledFont:[["number","number","number"],null],FPDF_CloseDocument:[["number"],null],FPDF_ClosePage:[["number"],null],FPDF_CloseXObject:[["number"],null],FPDF_CopyViewerPreferences:[["number","number"],"boolean"],FPDF_CountNamedDests:[["number"],"number"],FPDF_CreateClipPath:[["number","number","number","number"],"number"],FPDF_CreateNewDocument:[[],"number"],FPDF_DestroyClipPath:[["number"],null],FPDF_DestroyLibrary:[[],null],FPDF_DeviceToPage:[["number","number","number","number","number","number","number","number","number","number"],"boolean"],FPDF_DocumentHasValidCrossReferenceTable:[["number"],"boolean"],FPDF_FFLDraw:[["number","number","number","number","number","number","number","number","number"],null],FPDF_FreeDefaultSystemFontInfo:[["number"],null],FPDF_GetDefaultSystemFontInfo:[[],"number"],FPDF_GetDefaultTTFMap:[[],"number"],FPDF_GetDefaultTTFMapCount:[[],"number"],FPDF_GetDefaultTTFMapEntry:[["number"],"number"],FPDF_GetDocPermissions:[["number"],"number"],FPDF_GetDocUserPermissions:[["number"],"number"],FPDF_GetFileIdentifier:[["number","number","number","number"],"number"],FPDF_GetFileVersion:[["number","number"],"boolean"],FPDF_GetFormType:[["number"],"number"],FPDF_GetLastError:[[],"number"],FPDF_GetMetaText:[["number","string","number","number"],"number"],FPDF_GetNamedDest:[["number","number","number","number"],"number"],FPDF_GetNamedDestByName:[["number","string"],"number"],FPDF_GetPageAAction:[["number","number"],"number"],FPDF_GetPageBoundingBox:[["number","number"],"boolean"],FPDF_GetPageCount:[["number"],"number"],FPDF_GetPageHeight:[["number"],"number"],FPDF_GetPageHeightF:[["number"],"number"],FPDF_GetPageLabel:[["number","number","number","number"],"number"],FPDF_GetPageSizeByIndex:[["number","number","number","number"],"number"],FPDF_GetPageSizeByIndexF:[["number","number","number"],"boolean"],FPDF_GetPageWidth:[["number"],"number"],FPDF_GetPageWidthF:[["number"],"number"],FPDF_GetSecurityHandlerRevision:[["number"],"number"],FPDF_GetSignatureCount:[["number"],"number"],FPDF_GetSignatureObject:[["number","number"],"number"],FPDF_GetTrailerEnds:[["number","number","number"],"number"],FPDF_GetXFAPacketContent:[["number","number","number","number","number"],"boolean"],FPDF_GetXFAPacketCount:[["number"],"number"],FPDF_GetXFAPacketName:[["number","number","number","number"],"number"],FPDF_ImportNPagesToOne:[["number","number","number","number","number"],"number"],FPDF_ImportPages:[["number","number","string","number"],"boolean"],FPDF_ImportPagesByIndex:[["number","number","number","number","number"],"boolean"],FPDF_InitLibrary:[[],null],FPDF_InitLibraryWithConfig:[["number"],null],FPDF_LoadCustomDocument:[["number","string"],"number"],FPDF_LoadDocument:[["number","string"],"number"],FPDF_LoadMemDocument:[["number","number","string"],"number"],FPDF_LoadMemDocument64:[["number","number","string"],"number"],FPDF_LoadPage:[["number","number"],"number"],FPDF_LoadXFA:[["number"],"boolean"],FPDF_MovePages:[["number","number","number","number"],"boolean"],FPDF_NewFormObjectFromXObject:[["number"],"number"],FPDF_NewXObjectFromPage:[["number","number","number"],"number"],FPDF_PageToDevice:[["number","number","number","number","number","number","number","number","number","number"],"boolean"],FPDF_RemoveFormFieldHighlight:[["number"],null],FPDF_RenderPage_Close:[["number"],null],FPDF_RenderPage_Continue:[["number","number"],"number"],FPDF_RenderPageBitmap:[["number","number","number","number","number","number","number","number"],null],FPDF_RenderPageBitmap_Start:[["number","number","number","number","number","number","number","number","number"],"number"],FPDF_RenderPageBitmapWithColorScheme_Start:[["number","number","number","number","number","number","number","number","number","number"],"number"],FPDF_RenderPageBitmapWithMatrix:[["number","number","number","number","number"],null],FPDF_SaveAsCopy:[["number","number","number"],"boolean"],FPDF_SaveWithVersion:[["number","number","number","number"],"boolean"],FPDF_SetFormFieldHighlightAlpha:[["number","number"],null],FPDF_SetFormFieldHighlightColor:[["number","number","number"],null],FPDF_SetSandBoxPolicy:[["number","boolean"],null],FPDF_SetSystemFontInfo:[["number"],null],FPDF_StructElement_Attr_CountChildren:[["number"],"number"],FPDF_StructElement_Attr_GetBlobValue:[["number","number","number","number"],"boolean"],FPDF_StructElement_Attr_GetBooleanValue:[["number","number"],"boolean"],FPDF_StructElement_Attr_GetChildAtIndex:[["number","number"],"number"],FPDF_StructElement_Attr_GetCount:[["number"],"number"],FPDF_StructElement_Attr_GetName:[["number","number","number","number","number"],"boolean"],FPDF_StructElement_Attr_GetNumberValue:[["number","number"],"boolean"],FPDF_StructElement_Attr_GetStringValue:[["number","number","number","number"],"boolean"],FPDF_StructElement_Attr_GetType:[["number"],"number"],FPDF_StructElement_Attr_GetValue:[["number","string"],"number"],FPDF_StructElement_CountChildren:[["number"],"number"],FPDF_StructElement_GetActualText:[["number","number","number"],"number"],FPDF_StructElement_GetAltText:[["number","number","number"],"number"],FPDF_StructElement_GetAttributeAtIndex:[["number","number"],"number"],FPDF_StructElement_GetAttributeCount:[["number"],"number"],FPDF_StructElement_GetChildAtIndex:[["number","number"],"number"],FPDF_StructElement_GetChildMarkedContentID:[["number","number"],"number"],FPDF_StructElement_GetID:[["number","number","number"],"number"],FPDF_StructElement_GetLang:[["number","number","number"],"number"],FPDF_StructElement_GetMarkedContentID:[["number"],"number"],FPDF_StructElement_GetMarkedContentIdAtIndex:[["number","number"],"number"],FPDF_StructElement_GetMarkedContentIdCount:[["number"],"number"],FPDF_StructElement_GetObjType:[["number","number","number"],"number"],FPDF_StructElement_GetParent:[["number"],"number"],FPDF_StructElement_GetStringAttribute:[["number","string","number","number"],"number"],FPDF_StructElement_GetTitle:[["number","number","number"],"number"],FPDF_StructElement_GetType:[["number","number","number"],"number"],FPDF_StructTree_Close:[["number"],null],FPDF_StructTree_CountChildren:[["number"],"number"],FPDF_StructTree_GetChildAtIndex:[["number","number"],"number"],FPDF_StructTree_GetForPage:[["number"],"number"],FPDF_VIEWERREF_GetDuplex:[["number"],"number"],FPDF_VIEWERREF_GetName:[["number","string","number","number"],"number"],FPDF_VIEWERREF_GetNumCopies:[["number"],"number"],FPDF_VIEWERREF_GetPrintPageRange:[["number"],"number"],FPDF_VIEWERREF_GetPrintPageRangeCount:[["number"],"number"],FPDF_VIEWERREF_GetPrintPageRangeElement:[["number","number"],"number"],FPDF_VIEWERREF_GetPrintScaling:[["number"],"boolean"],FPDFAction_GetDest:[["number","number"],"number"],FPDFAction_GetFilePath:[["number","number","number"],"number"],FPDFAction_GetType:[["number"],"number"],FPDFAction_GetURIPath:[["number","number","number","number"],"number"],FPDFAnnot_AddFileAttachment:[["number","number"],"number"],FPDFAnnot_AddInkStroke:[["number","number","number"],"number"],FPDFAnnot_AppendAttachmentPoints:[["number","number"],"boolean"],FPDFAnnot_AppendObject:[["number","number"],"boolean"],FPDFAnnot_CountAttachmentPoints:[["number"],"number"],FPDFAnnot_GetAP:[["number","number","number","number"],"number"],FPDFAnnot_GetAttachmentPoints:[["number","number","number"],"boolean"],FPDFAnnot_GetBorder:[["number","number","number","number"],"boolean"],FPDFAnnot_GetColor:[["number","number","number","number","number","number"],"boolean"],FPDFAnnot_GetFileAttachment:[["number"],"number"],FPDFAnnot_GetFlags:[["number"],"number"],FPDFAnnot_GetFocusableSubtypes:[["number","number","number"],"boolean"],FPDFAnnot_GetFocusableSubtypesCount:[["number"],"number"],FPDFAnnot_GetFontColor:[["number","number","number","number","number"],"boolean"],FPDFAnnot_GetFontSize:[["number","number","number"],"boolean"],FPDFAnnot_GetFormAdditionalActionJavaScript:[["number","number","number","number","number"],"number"],FPDFAnnot_GetFormControlCount:[["number","number"],"number"],FPDFAnnot_GetFormControlIndex:[["number","number"],"number"],FPDFAnnot_GetFormFieldAlternateName:[["number","number","number","number"],"number"],FPDFAnnot_GetFormFieldAtPoint:[["number","number","number"],"number"],FPDFAnnot_GetFormFieldExportValue:[["number","number","number","number"],"number"],FPDFAnnot_GetFormFieldFlags:[["number","number"],"number"],FPDFAnnot_GetFormFieldName:[["number","number","number","number"],"number"],FPDFAnnot_GetFormFieldType:[["number","number"],"number"],FPDFAnnot_GetFormFieldValue:[["number","number","number","number"],"number"],FPDFAnnot_GetInkListCount:[["number"],"number"],FPDFAnnot_GetInkListPath:[["number","number","number","number"],"number"],FPDFAnnot_GetLine:[["number","number","number"],"boolean"],FPDFAnnot_GetLink:[["number"],"number"],FPDFAnnot_GetLinkedAnnot:[["number","string"],"number"],FPDFAnnot_GetNumberValue:[["number","string","number"],"boolean"],FPDFAnnot_GetObject:[["number","number"],"number"],FPDFAnnot_GetObjectCount:[["number"],"number"],FPDFAnnot_GetOptionCount:[["number","number"],"number"],FPDFAnnot_GetOptionLabel:[["number","number","number","number","number"],"number"],FPDFAnnot_GetRect:[["number","number"],"boolean"],FPDFAnnot_GetStringValue:[["number","string","number","number"],"number"],FPDFAnnot_GetSubtype:[["number"],"number"],FPDFAnnot_GetValueType:[["number","string"],"number"],FPDFAnnot_GetVertices:[["number","number","number"],"number"],FPDFAnnot_HasAttachmentPoints:[["number"],"boolean"],FPDFAnnot_HasKey:[["number","string"],"boolean"],FPDFAnnot_IsChecked:[["number","number"],"boolean"],FPDFAnnot_IsObjectSupportedSubtype:[["number"],"boolean"],FPDFAnnot_IsOptionSelected:[["number","number","number"],"boolean"],FPDFAnnot_IsSupportedSubtype:[["number"],"boolean"],FPDFAnnot_RemoveInkList:[["number"],"boolean"],FPDFAnnot_RemoveObject:[["number","number"],"boolean"],FPDFAnnot_SetAP:[["number","number","number"],"boolean"],FPDFAnnot_SetAttachmentPoints:[["number","number","number"],"boolean"],FPDFAnnot_SetBorder:[["number","number","number","number"],"boolean"],FPDFAnnot_SetColor:[["number","number","number","number","number","number"],"boolean"],FPDFAnnot_SetFlags:[["number","number"],"boolean"],FPDFAnnot_SetFocusableSubtypes:[["number","number","number"],"boolean"],FPDFAnnot_SetFontColor:[["number","number","number","number","number"],"boolean"],FPDFAnnot_SetFormFieldFlags:[["number","number","number"],"boolean"],FPDFAnnot_SetRect:[["number","number"],"boolean"],FPDFAnnot_SetStringValue:[["number","string","number"],"boolean"],FPDFAnnot_SetURI:[["number","number"],"boolean"],FPDFAnnot_UpdateObject:[["number","number"],"boolean"],FPDFAttachment_GetFile:[["number","number","number","number"],"boolean"],FPDFAttachment_GetName:[["number","number","number"],"number"],FPDFAttachment_GetStringValue:[["number","string","number","number"],"number"],FPDFAttachment_GetSubtype:[["number","number","number"],"number"],FPDFAttachment_GetValueType:[["number","string"],"number"],FPDFAttachment_HasKey:[["number","string"],"boolean"],FPDFAttachment_SetFile:[["number","number","number","number"],"boolean"],FPDFAttachment_SetStringValue:[["number","string","number"],"boolean"],FPDFAvail_Create:[["number","number"],"number"],FPDFAvail_Destroy:[["number"],null],FPDFAvail_GetDocument:[["number","string"],"number"],FPDFAvail_GetFirstPageNum:[["number"],"number"],FPDFAvail_IsDocAvail:[["number","number"],"number"],FPDFAvail_IsFormAvail:[["number","number"],"number"],FPDFAvail_IsLinearized:[["number"],"number"],FPDFAvail_IsPageAvail:[["number","number","number"],"number"],FPDFBitmap_Create:[["number","number","number"],"number"],FPDFBitmap_CreateEx:[["number","number","number","number","number"],"number"],FPDFBitmap_Destroy:[["number"],null],FPDFBitmap_FillRect:[["number","number","number","number","number","number"],"boolean"],FPDFBitmap_GetBuffer:[["number"],"number"],FPDFBitmap_GetFormat:[["number"],"number"],FPDFBitmap_GetHeight:[["number"],"number"],FPDFBitmap_GetStride:[["number"],"number"],FPDFBitmap_GetWidth:[["number"],"number"],FPDFBookmark_Find:[["number","number"],"number"],FPDFBookmark_GetAction:[["number"],"number"],FPDFBookmark_GetCount:[["number"],"number"],FPDFBookmark_GetDest:[["number","number"],"number"],FPDFBookmark_GetFirstChild:[["number","number"],"number"],FPDFBookmark_GetNextSibling:[["number","number"],"number"],FPDFBookmark_GetTitle:[["number","number","number"],"number"],FPDFCatalog_GetLanguage:[["number","number","number"],"number"],FPDFCatalog_IsTagged:[["number"],"boolean"],FPDFCatalog_SetLanguage:[["number","number"],"boolean"],FPDFClipPath_CountPaths:[["number"],"number"],FPDFClipPath_CountPathSegments:[["number","number"],"number"],FPDFClipPath_GetPathSegment:[["number","number","number"],"number"],FPDFDest_GetDestPageIndex:[["number","number"],"number"],FPDFDest_GetLocationInPage:[["number","number","number","number","number","number","number"],"boolean"],FPDFDest_GetView:[["number","number","number"],"number"],FPDFDoc_AddAttachment:[["number","number"],"number"],FPDFDoc_CloseJavaScriptAction:[["number"],null],FPDFDoc_DeleteAttachment:[["number","number"],"boolean"],FPDFDOC_ExitFormFillEnvironment:[["number"],null],FPDFDoc_GetAttachment:[["number","number"],"number"],FPDFDoc_GetAttachmentCount:[["number"],"number"],FPDFDoc_GetJavaScriptAction:[["number","number"],"number"],FPDFDoc_GetJavaScriptActionCount:[["number"],"number"],FPDFDoc_GetPageMode:[["number"],"number"],FPDFDOC_InitFormFillEnvironment:[["number","number"],"number"],FPDFFont_Close:[["number"],null],FPDFFont_GetAscent:[["number","number","number"],"boolean"],FPDFFont_GetBaseFontName:[["number","number","number"],"number"],FPDFFont_GetDescent:[["number","number","number"],"boolean"],FPDFFont_GetFamilyName:[["number","number","number"],"number"],FPDFFont_GetFlags:[["number"],"number"],FPDFFont_GetFontData:[["number","number","number","number"],"boolean"],FPDFFont_GetGlyphPath:[["number","number","number"],"number"],FPDFFont_GetGlyphWidth:[["number","number","number","number"],"boolean"],FPDFFont_GetIsEmbedded:[["number"],"number"],FPDFFont_GetItalicAngle:[["number","number"],"boolean"],FPDFFont_GetWeight:[["number"],"number"],FPDFFormObj_CountObjects:[["number"],"number"],FPDFFormObj_GetObject:[["number","number"],"number"],FPDFFormObj_RemoveObject:[["number","number"],"boolean"],FPDFGlyphPath_CountGlyphSegments:[["number"],"number"],FPDFGlyphPath_GetGlyphPathSegment:[["number","number"],"number"],FPDFImageObj_GetBitmap:[["number"],"number"],FPDFImageObj_GetIccProfileDataDecoded:[["number","number","number","number","number"],"boolean"],FPDFImageObj_GetImageDataDecoded:[["number","number","number"],"number"],FPDFImageObj_GetImageDataRaw:[["number","number","number"],"number"],FPDFImageObj_GetImageFilter:[["number","number","number","number"],"number"],FPDFImageObj_GetImageFilterCount:[["number"],"number"],FPDFImageObj_GetImageMetadata:[["number","number","number"],"boolean"],FPDFImageObj_GetImagePixelSize:[["number","number","number"],"boolean"],FPDFImageObj_GetRenderedBitmap:[["number","number","number"],"number"],FPDFImageObj_LoadJpegFile:[["number","number","number","number"],"boolean"],FPDFImageObj_LoadJpegFileInline:[["number","number","number","number"],"boolean"],FPDFImageObj_SetBitmap:[["number","number","number","number"],"boolean"],FPDFImageObj_SetMatrix:[["number","number","number","number","number","number","number"],"boolean"],FPDFJavaScriptAction_GetName:[["number","number","number"],"number"],FPDFJavaScriptAction_GetScript:[["number","number","number"],"number"],FPDFLink_CloseWebLinks:[["number"],null],FPDFLink_CountQuadPoints:[["number"],"number"],FPDFLink_CountRects:[["number","number"],"number"],FPDFLink_CountWebLinks:[["number"],"number"],FPDFLink_Enumerate:[["number","number","number"],"boolean"],FPDFLink_GetAction:[["number"],"number"],FPDFLink_GetAnnot:[["number","number"],"number"],FPDFLink_GetAnnotRect:[["number","number"],"boolean"],FPDFLink_GetDest:[["number","number"],"number"],FPDFLink_GetLinkAtPoint:[["number","number","number"],"number"],FPDFLink_GetLinkZOrderAtPoint:[["number","number","number"],"number"],FPDFLink_GetQuadPoints:[["number","number","number"],"boolean"],FPDFLink_GetRect:[["number","number","number","number","number","number","number"],"boolean"],FPDFLink_GetTextRange:[["number","number","number","number"],"boolean"],FPDFLink_GetURL:[["number","number","number","number"],"number"],FPDFLink_LoadWebLinks:[["number"],"number"],FPDFPage_CloseAnnot:[["number"],null],FPDFPage_CountObjects:[["number"],"number"],FPDFPage_CreateAnnot:[["number","number"],"number"],FPDFPage_Delete:[["number","number"],null],FPDFPage_Flatten:[["number","number"],"number"],FPDFPage_FormFieldZOrderAtPoint:[["number","number","number","number"],"number"],FPDFPage_GenerateContent:[["number"],"boolean"],FPDFPage_GetAnnot:[["number","number"],"number"],FPDFPage_GetAnnotCount:[["number"],"number"],FPDFPage_GetAnnotIndex:[["number","number"],"number"],FPDFPage_GetArtBox:[["number","number","number","number","number"],"boolean"],FPDFPage_GetBleedBox:[["number","number","number","number","number"],"boolean"],FPDFPage_GetCropBox:[["number","number","number","number","number"],"boolean"],FPDFPage_GetDecodedThumbnailData:[["number","number","number"],"number"],FPDFPage_GetMediaBox:[["number","number","number","number","number"],"boolean"],FPDFPage_GetObject:[["number","number"],"number"],FPDFPage_GetRawThumbnailData:[["number","number","number"],"number"],FPDFPage_GetRotation:[["number"],"number"],FPDFPage_GetThumbnailAsBitmap:[["number"],"number"],FPDFPage_GetTrimBox:[["number","number","number","number","number"],"boolean"],FPDFPage_HasFormFieldAtPoint:[["number","number","number","number"],"number"],FPDFPage_HasTransparency:[["number"],"boolean"],FPDFPage_InsertClipPath:[["number","number"],null],FPDFPage_InsertObject:[["number","number"],null],FPDFPage_InsertObjectAtIndex:[["number","number","number"],"boolean"],FPDFPage_New:[["number","number","number","number"],"number"],FPDFPage_RemoveAnnot:[["number","number"],"boolean"],FPDFPage_RemoveObject:[["number","number"],"boolean"],FPDFPage_SetArtBox:[["number","number","number","number","number"],null],FPDFPage_SetBleedBox:[["number","number","number","number","number"],null],FPDFPage_SetCropBox:[["number","number","number","number","number"],null],FPDFPage_SetMediaBox:[["number","number","number","number","number"],null],FPDFPage_SetRotation:[["number","number"],null],FPDFPage_SetTrimBox:[["number","number","number","number","number"],null],FPDFPage_TransformAnnots:[["number","number","number","number","number","number","number"],null],FPDFPage_TransFormWithClip:[["number","number","number"],"boolean"],FPDFPageObj_AddMark:[["number","string"],"number"],FPDFPageObj_CountMarks:[["number"],"number"],FPDFPageObj_CreateNewPath:[["number","number"],"number"],FPDFPageObj_CreateNewRect:[["number","number","number","number"],"number"],FPDFPageObj_CreateTextObj:[["number","number","number"],"number"],FPDFPageObj_Destroy:[["number"],null],FPDFPageObj_GetBounds:[["number","number","number","number","number"],"boolean"],FPDFPageObj_GetClipPath:[["number"],"number"],FPDFPageObj_GetDashArray:[["number","number","number"],"boolean"],FPDFPageObj_GetDashCount:[["number"],"number"],FPDFPageObj_GetDashPhase:[["number","number"],"boolean"],FPDFPageObj_GetFillColor:[["number","number","number","number","number"],"boolean"],FPDFPageObj_GetIsActive:[["number","number"],"boolean"],FPDFPageObj_GetLineCap:[["number"],"number"],FPDFPageObj_GetLineJoin:[["number"],"number"],FPDFPageObj_GetMark:[["number","number"],"number"],FPDFPageObj_GetMarkedContentID:[["number"],"number"],FPDFPageObj_GetMatrix:[["number","number"],"boolean"],FPDFPageObj_GetRotatedBounds:[["number","number"],"boolean"],FPDFPageObj_GetStrokeColor:[["number","number","number","number","number"],"boolean"],FPDFPageObj_GetStrokeWidth:[["number","number"],"boolean"],FPDFPageObj_GetType:[["number"],"number"],FPDFPageObj_HasTransparency:[["number"],"boolean"],FPDFPageObj_NewImageObj:[["number"],"number"],FPDFPageObj_NewTextObj:[["number","string","number"],"number"],FPDFPageObj_RemoveMark:[["number","number"],"boolean"],FPDFPageObj_SetBlendMode:[["number","string"],null],FPDFPageObj_SetDashArray:[["number","number","number","number"],"boolean"],FPDFPageObj_SetDashPhase:[["number","number"],"boolean"],FPDFPageObj_SetFillColor:[["number","number","number","number","number"],"boolean"],FPDFPageObj_SetIsActive:[["number","boolean"],"boolean"],FPDFPageObj_SetLineCap:[["number","number"],"boolean"],FPDFPageObj_SetLineJoin:[["number","number"],"boolean"],FPDFPageObj_SetMatrix:[["number","number"],"boolean"],FPDFPageObj_SetStrokeColor:[["number","number","number","number","number"],"boolean"],FPDFPageObj_SetStrokeWidth:[["number","number"],"boolean"],FPDFPageObj_Transform:[["number","number","number","number","number","number","number"],null],FPDFPageObj_TransformClipPath:[["number","number","number","number","number","number","number"],null],FPDFPageObj_TransformF:[["number","number"],"boolean"],FPDFPageObjMark_CountParams:[["number"],"number"],FPDFPageObjMark_GetName:[["number","number","number","number"],"boolean"],FPDFPageObjMark_GetParamBlobValue:[["number","string","number","number","number"],"boolean"],FPDFPageObjMark_GetParamFloatValue:[["number","string","number"],"boolean"],FPDFPageObjMark_GetParamIntValue:[["number","string","number"],"boolean"],FPDFPageObjMark_GetParamKey:[["number","number","number","number","number"],"boolean"],FPDFPageObjMark_GetParamStringValue:[["number","string","number","number","number"],"boolean"],FPDFPageObjMark_GetParamValueType:[["number","string"],"number"],FPDFPageObjMark_RemoveParam:[["number","number","string"],"boolean"],FPDFPageObjMark_SetBlobParam:[["number","number","number","string","number","number"],"boolean"],FPDFPageObjMark_SetFloatParam:[["number","number","number","string","number"],"boolean"],FPDFPageObjMark_SetIntParam:[["number","number","number","string","number"],"boolean"],FPDFPageObjMark_SetStringParam:[["number","number","number","string","string"],"boolean"],FPDFPath_BezierTo:[["number","number","number","number","number","number","number"],"boolean"],FPDFPath_Close:[["number"],"boolean"],FPDFPath_CountSegments:[["number"],"number"],FPDFPath_GetDrawMode:[["number","number","number"],"boolean"],FPDFPath_GetPathSegment:[["number","number"],"number"],FPDFPath_LineTo:[["number","number","number"],"boolean"],FPDFPath_MoveTo:[["number","number","number"],"boolean"],FPDFPath_SetDrawMode:[["number","number","boolean"],"boolean"],FPDFPathSegment_GetClose:[["number"],"boolean"],FPDFPathSegment_GetPoint:[["number","number","number"],"boolean"],FPDFPathSegment_GetType:[["number"],"number"],FPDFSignatureObj_GetByteRange:[["number","number","number"],"number"],FPDFSignatureObj_GetContents:[["number","number","number"],"number"],FPDFSignatureObj_GetDocMDPPermission:[["number"],"number"],FPDFSignatureObj_GetReason:[["number","number","number"],"number"],FPDFSignatureObj_GetSubFilter:[["number","number","number"],"number"],FPDFSignatureObj_GetTime:[["number","number","number"],"number"],FPDFText_ClosePage:[["number"],null],FPDFText_CountChars:[["number"],"number"],FPDFText_CountRects:[["number","number","number"],"number"],FPDFText_FindClose:[["number"],null],FPDFText_FindNext:[["number"],"boolean"],FPDFText_FindPrev:[["number"],"boolean"],FPDFText_FindStart:[["number","number","number","number"],"number"],FPDFText_GetBoundedText:[["number","number","number","number","number","number","number"],"number"],FPDFText_GetCharAngle:[["number","number"],"number"],FPDFText_GetCharBox:[["number","number","number","number","number","number"],"boolean"],FPDFText_GetCharIndexAtPos:[["number","number","number","number","number"],"number"],FPDFText_GetCharIndexFromTextIndex:[["number","number"],"number"],FPDFText_GetCharOrigin:[["number","number","number","number"],"boolean"],FPDFText_GetFillColor:[["number","number","number","number","number","number"],"boolean"],FPDFText_GetFontInfo:[["number","number","number","number","number"],"number"],FPDFText_GetFontSize:[["number","number"],"number"],FPDFText_GetFontWeight:[["number","number"],"number"],FPDFText_GetLooseCharBox:[["number","number","number"],"boolean"],FPDFText_GetMatrix:[["number","number","number"],"boolean"],FPDFText_GetRect:[["number","number","number","number","number","number"],"boolean"],FPDFText_GetSchCount:[["number"],"number"],FPDFText_GetSchResultIndex:[["number"],"number"],FPDFText_GetStrokeColor:[["number","number","number","number","number","number"],"boolean"],FPDFText_GetText:[["number","number","number","number"],"number"],FPDFText_GetTextIndexFromCharIndex:[["number","number"],"number"],FPDFText_GetTextObject:[["number","number"],"number"],FPDFText_GetUnicode:[["number","number"],"number"],FPDFText_HasUnicodeMapError:[["number","number"],"number"],FPDFText_IsGenerated:[["number","number"],"number"],FPDFText_IsHyphen:[["number","number"],"number"],FPDFText_LoadCidType2Font:[["number","number","number","string","number","number"],"number"],FPDFText_LoadFont:[["number","number","number","number","boolean"],"number"],FPDFText_LoadPage:[["number"],"number"],FPDFText_LoadStandardFont:[["number","string"],"number"],FPDFText_SetCharcodes:[["number","number","number"],"boolean"],FPDFText_SetText:[["number","number"],"boolean"],FPDFTextObj_GetFont:[["number"],"number"],FPDFTextObj_GetFontSize:[["number","number"],"boolean"],FPDFTextObj_GetRenderedBitmap:[["number","number","number","number"],"number"],FPDFTextObj_GetText:[["number","number","number","number"],"number"],FPDFTextObj_GetTextRenderMode:[["number"],"number"],FPDFTextObj_SetTextRenderMode:[["number","number"],"boolean"],PDFiumExt_CloseFileWriter:[["number"],null],PDFiumExt_CloseFormFillInfo:[["number"],null],PDFiumExt_ExitFormFillEnvironment:[["number"],null],PDFiumExt_GetFileWriterData:[["number","number","number"],"number"],PDFiumExt_GetFileWriterSize:[["number"],"number"],PDFiumExt_Init:[[],null],PDFiumExt_InitFormFillEnvironment:[["number","number"],"number"],PDFiumExt_OpenFileWriter:[[],"number"],PDFiumExt_OpenFormFillInfo:[[],"number"],PDFiumExt_SaveAsCopy:[["number","number"],"number"]};async function Ri(l){let o={pdfium:l};for(let a in $n){let e=a,s=$n[e][0],u=$n[e][1];o[e]=l.cwrap(a,u,s)}return o}async function Xn(l){let o=await Oi(l);return Ri(o)}async function Po(l,o,a){let e=[1,96,o,...Array(o).fill(127),1,127],s=new Uint8Array([0,97,115,109,1,0,0,0,1,e.length,...e,2,7,1,1,101,1,102,0,0,7,5,1,1,102,0,0]),u=await WebAssembly.instantiate(s,{e:{f:a}});return l.pdfium.addFunction(u.instance.exports.f)}async function go(l,o){if(typeof WebAssembly>"u")throw new ae("unsupported","当前环境无法加载 PDFium WebAssembly");let a;try{l instanceof WebAssembly.Module?a=await new Promise((g,h)=>{Xn({instantiateWasm(b,_){return WebAssembly.instantiate(l,b).then(P=>_(P,l)).catch(h),{}}}).then(g,h)}):a=await Xn(typeof l=="string"?{locateFile:()=>l}:{wasmBinary:l.byteOffset===0&&l.byteLength===l.buffer.byteLength?l.buffer:l.slice().buffer})}catch(g){throw new ae("unsupported","PDFium 加载失败："+String(g),g)}let e=a.pdfium,s=()=>e.HEAPU8;return{api:a,heap:s,view:()=>new DataView(s().buffer),alloc:g=>{ie(g>0&&g<=o,"PDF 引擎内存超过预算");let h=e.wasmExports.malloc(g);if(h&&s().byteLength>o)throw e.wasmExports.free(h),new ae("budget-exceeded","PDFium 内存不足");return ie(h>0,"PDFium 内存不足"),h},free:g=>{g&&e.wasmExports.free(g)}}}var Mi=new Uint8Array(new Uint32Array([16909060]).buffer)[0]===4;function Do(l,o,a,e,s=1/0){let{api:u,heap:F,view:f,alloc:g,free:h}=l,b=u.pdfium.wasmExports,_=b.FPDF_PageToDevice,P=b.FPDFText_LoadPage,p=b.FPDFText_ClosePage,y=b.FPDFText_CountChars,T=b.FPDFText_GetUnicode,E=b.FPDFText_GetCharBox,N=b.FPDF_GetPageWidth,S=b.FPDF_GetPageHeight,w=b.FPDFBitmap_Create,C=b.FPDFBitmap_FillRect,B=b.FPDF_RenderPageBitmap,A=b.FPDFBitmap_GetStride,V=b.FPDFBitmap_GetBuffer,re=b.FPDFBitmap_Destroy,Q=b.FPDFLink_Enumerate,fe=b.FPDFLink_GetAction,O=b.FPDFLink_GetDest,H=b.FPDFAction_GetDest,he=b.FPDFDest_GetDestPageIndex,Fe=b.FPDFAction_GetType,le=b.FPDFAction_GetURIPath,ge=b.FPDFLink_GetAnnotRect;function _e(J,Z,I,R,K,W){_(J,0,0,1e5,1e5,0,I,R,o+40,o+44);let k=Z.getInt32(o+40,!0)/1e5,q=Z.getInt32(o+44,!0)/1e5;_(J,0,0,1e5,1e5,0,K,W,o+40,o+44);let me=Z.getInt32(o+40,!0)/1e5,se=Z.getInt32(o+44,!0)/1e5;return{x:k<me?k:me,y:q<se?q:se,width:Math.abs(k-me),height:Math.abs(q-se)}}async function Ce(J,Z){let I=[],R=await a(()=>P(J));if(!R)return{runs:[],blocks:I};try{let me=function(){if(!q)return;if(!Z){I.push({offset:I.length,text:q}),q="";return}let r=1,ue=1,ve=0,ce=0;for(let xe=0;xe<k.length;xe++){let De=k[xe];De.x<r&&(r=De.x),De.y<ue&&(ue=De.y);let je=De.x+De.width,Je=De.y+De.height;je>ve&&(ve=je),Je>ce&&(ce=Je)}G.push({text:q,charBoxes:k,x:r,y:ue,width:ve>r?ve-r:0,height:ce>ue?ce-ue:0}),k=[],q=""};var K=me;let W=y(R);ie(W<=25e4,"PDF 单页文字过多");let G=[],k=[],q="";if(!Z){for(let r=0;r<W;r++){let ue=T(R,r);if(ue===10||ue===13){q&&(I.push({offset:I.length,text:q}),q="");continue}!ue||ue>1114111||(q+=ue<=65535?String.fromCharCode(ue):String.fromCodePoint(ue))}return q&&I.push({offset:I.length,text:q}),{runs:G,blocks:I}}let se=f();for(let r=0;r<W;r++){let ue=T(R,r);if(ue===10||ue===13){me();continue}if(!ue||ue>1114111||!E(R,r,o,o+8,o+16,o+24))continue;let ve=F().buffer;se.buffer!==ve&&(se=new DataView(ve));let ce=_e(J,se,se.getFloat64(o,!0),se.getFloat64(o+16,!0),se.getFloat64(o+8,!0),se.getFloat64(o+24,!0));ue<=65535?(q+=String.fromCharCode(ue),k.push(ce)):(q+=String.fromCodePoint(ue),k.push(ce,ce))}return me(),{runs:G,blocks:I}}finally{p(R)}}async function Se(J,Z){let I=[];for(f().setInt32(o,0,!0);I.length<4096&&await a(()=>Q(J,o,o+4));){let R=f().getUint32(o+4,!0),K=await a(()=>fe(R)),W=await a(()=>O(Z,R))||K&&await a(()=>H(Z,K)),G;if(W)G={kind:"page",page:await a(()=>he(Z,W))+1};else if(K&&await a(()=>Fe(K))===3){let k=await a(()=>le(Z,K,0,0));if(k>0&&k<8192){let q=g(k);try{await a(()=>le(Z,K,q,k));let me=ke.decode(F().subarray(q,q+k-1));/^(https?:\\/\\/|mailto:)/i.test(me)&&(G={kind:"external",url:me})}finally{h(q)}}}if(G&&await a(()=>ge(R,o+8))){let k=f();I.push({target:G,rect:_e(J,k,k.getFloat32(o+8,!0),k.getFloat32(o+20,!0),k.getFloat32(o+16,!0),k.getFloat32(o+12,!0))})}}return I}function U(J,Z,I,R,K){let W=F(),G=W.byteOffset+J;if(Mi&&(G&3)===0&&(Z&3)===0){let k=new Uint32Array(W.buffer,G,(Z>>>2)*R),q=new Uint32Array(K.buffer,K.byteOffset,I*R),me=Z>>>2;if(me===I){let se=I*R;for(let r=0;r<se;r++){let ue=k[r];q[r]=(ue&255)<<16|ue&65280|ue>>>16&255|4278190080}}else for(let se=0;se<R;se++){let r=se*me,ue=se*I;for(let ve=0;ve<I;ve++){let ce=k[r+ve];q[ue+ve]=(ce&255)<<16|ce&65280|ce>>>16&255|4278190080}}}else for(let k=0;k<R;k++)for(let q=0;q<I;q++){let me=J+k*Z+q*4,se=(k*I+q)*4;K[se]=W[me+2],K[se+1]=W[me+1],K[se+2]=W[me],K[se+3]=255}}async function L(J,Z){let I=N(J),R=S(J),K=Z.clip||{x:0,y:0,width:I,height:R},W=Math.ceil(K.width*Z.scale),G=Math.ceil(K.height*Z.scale);ie(Number.isSafeInteger(W*G)&&W>0&&G>0&&W*G<=e,"PDF 渲染像素超过预算");let k=w(W,G,0);ie(k,"PDF 位图内存不足");try{C(k,0,0,W,G,4294967295),await a(()=>B(k,J,-Math.round(K.x*Z.scale),-Math.round(K.y*Z.scale),Math.ceil(I*Z.scale),Math.ceil(R*Z.scale),0,1));let q=A(k),me=V(k),se=new Uint8ClampedArray(W*G*4);return U(me,q,W,G,se),{width:W,height:G,rgba:se}}finally{re(k)}}let M;async function j(J,Z){let I=N(J),R=S(J),K=Z.clip||{x:0,y:0,width:I,height:R},W=Math.ceil(K.width*Z.scale),G=Math.ceil(K.height*Z.scale);ie(Number.isSafeInteger(W*G)&&W>0&&G>0&&W*G<=e,"PDF 渲染像素超过预算");let k=w(W,G,0);ie(k,"PDF 位图内存不足");let q,me=!1;try{C(k,0,0,W,G,4294967295),await a(()=>B(k,J,-Math.round(K.x*Z.scale),-Math.round(K.y*Z.scale),Math.ceil(I*Z.scale),Math.ceil(R*Z.scale),0,1));let se=A(k),r=V(k),ue=W*G*4,ve=Math.min(16*1024*1024,Math.max(0,s-F().byteLength));M&&M.byteLength>ve&&(M=void 0),ue<=ve?((!M||M.length<ue||M.length>Math.max(ue*4,2*1024*1024))&&(M=new Uint8ClampedArray(ue)),q=M.length===ue?M:M.subarray(0,ue)):(q=new Uint8ClampedArray(ue),me=!0),U(r,se,W,G,q)}finally{re(k)}return{raster:{width:W,height:G,rgba:q},exclusive:me}}function z(){return(M==null?void 0:M.byteLength)??0}function X(){M=void 0}async function te(J){return{runs:(await Ce(J,!0)).runs}}async function ee(J){return{blocks:(await Ce(J,!1)).blocks}}return{layer:te,plainText:ee,links:Se,render:L,renderScratch:j,scratchBytes:z,releaseScratch:X}}var Sn=new TextDecoder("utf-16le");async function po(l,o,a,e){let s=await go(a,l.budgets.pdfEngineBytes),{api:u,heap:F,view:f,alloc:g,free:h}=s,b=u.pdfium.wasmExports,_=0,P=0,p=0,y=0,T=0,E=!1,N=!1,S=0,w=0,C,B=Promise.resolve(),A=Math.min(16*Ge,Math.max(4*Ge,Math.floor(l.budgets.pdfEngineBytes/2))),V=0,re=0,Q=!1,fe=new Set,O=new Set;function H(R){return O.add(R),()=>{O.delete(R)}}function he(){for(let R of Array.from(fe))R()}async function Fe(R){for(;Q||V>0&&V+re>A;)Ee(R),Y(!E,"PDF 已关闭"),await new Promise((K,W)=>{let G=()=>{fe.delete(k),R==null||R.removeEventListener("abort",q),se()},k=()=>{G(),K()},q=()=>{G(),W(new ae("aborted","操作已取消"))},se=H(()=>{G(),W(new ae("corrupted","PDF 已关闭"))});fe.add(k),R==null||R.addEventListener("abort",q,{once:!0})})}let le=l.size<=l.budgets.pdfFullLoadMaxBytes,ge=Math.min(32*Ge,l.budgets.pdfEngineBytes/8),_e=!le&&l.size>2*ge,Ce=0;async function Se(){if(p=await X(()=>le?u.FPDF_LoadMemDocument(_,l.size,""):u.FPDF_LoadCustomDocument(P,"")),!p)throw new ae(u.FPDF_GetLastError()===4?"drm":"corrupted","PDFium 无法打开文档");Ce=l.readBytes}let U,L=()=>0;function M(){F().byteLength+L()>l.budgets.pdfEngineBytes&&(U==null||U()),ie(F().byteLength+L()<=l.budgets.pdfEngineBytes,"PDF 引擎内存超过预算")}function j(){N||(N=!0,U==null||U(),p&&(u.FPDF_CloseDocument(p),p=0),y&&(u.pdfium.removeFunction(y),y=0),_&&(h(_),_=0),P&&(h(P),P=0),T&&(h(T),T=0),w&&(h(w),w=0),u.FPDF_DestroyLibrary())}function z(){if(!E){E=!0,C==null||C.close();for(let R of Array.from(O))R();O.clear(),S===0&&j()}}let X=R=>C?C.invoke(R):Promise.resolve(R());function te(R,K){let W=B.then(async()=>{Ee(K),Y(!E,"PDF 已关闭"),C&&(C.signal=K),S++;try{let G=await R();return Y(!E,"PDF 已关闭"),M(),G}finally{S--,E&&S===0&&j()}});return B=W.then(()=>{},()=>{}),W}let ee=448;async function J(R){let K=T+64,W=C?await C.invoke(()=>R(K,ee)):R(K,ee);if(W<2||W>Ge)return"";if(W<=ee)return Sn.decode(F().subarray(K,K+W-2));let G=g(W);try{return C?await C.invoke(()=>R(G,W)):R(G,W),Sn.decode(F().subarray(G,G+W-2))}finally{h(G)}}async function Z(R,K){_e&&p&&l.readBytes-Ce>=ge&&(u.FPDF_CloseDocument(p),p=0),p||await Se();let W=C?await C.invoke(()=>b.FPDF_LoadPage(p,R-1)):b.FPDF_LoadPage(p,R-1);Y(W,"无法读取 PDF 第 "+R+" 页");try{return await K(W)}finally{N||b.FPDF_ClosePage(W)}}function I(R,K,W){return te(()=>Z(R,K),W)}try{if(u.FPDF_InitLibrary(),T=g(64+ee),le){_=g(l.size);let ce=Math.max(1,Math.min(Ge,l.budgets.sourceInFlightBytes));for(let xe=0;xe<l.size;xe+=ce){let De=await l.read(xe,Math.min(ce,l.size-xe),e);F().set(De,_+xe)}}else{w=g(256*Ke),C=new wn(l,F,w,u,_e),C.signal=e,y=await Po(u,4,C.read),P=g(12);let ce=f();ce.setUint32(P,l.size,!0),ce.setUint32(P+4,y,!0),ce.setUint32(P+8,0,!0)}await Se();let{layer:R,plainText:K,links:W,render:G,renderScratch:k,scratchBytes:q,releaseScratch:me}=Do(s,T,X,l.budgets.pdfRenderPixels,l.budgets.pdfEngineBytes);U=me,L=q;let se=await te(async()=>{let ce=await X(()=>u.FPDF_GetPageCount(p));Y(ce,"PDF 没有页面"),ie(ce<=1e5,"PDF 页数超过上限");let xe=He=>J((We,ze)=>u.FPDF_GetMetaText(p,He,We,ze)),De=new Set;async function je(He,We){let ze=[];if(We>48)return ze;for(let Le=await X(()=>u.FPDFBookmark_GetFirstChild(p,He));Le&&!De.has(Le);Le=await X(()=>u.FPDFBookmark_GetNextSibling(p,Le))){De.add(Le),ie(De.size<=2e4,"PDF 书签过多");let yt=await X(()=>u.FPDFBookmark_GetDest(p,Le)),Ne=await je(Le,We+1);(yt||Ne.length)&&ze.push({id:"bookmark-"+De.size+"-"+Le,label:await J((at,mt)=>u.FPDFBookmark_GetTitle(Le,at,mt)),target:yt?{kind:"page",page:await X(()=>u.FPDFDest_GetDestPageIndex(p,yt))+1}:Ne[0].target,children:Ne})}return ze}let Je=await je(0,0),Ft=0;function ne(He){return He.map(We=>({...We,id:"b"+Ft++,children:ne([...We.children])}))}let we=[],Ve=b.FPDF_GetPageLabel,ht=T+64;for(let He=0;He<ce;He++){let We="",ze=C?await C.invoke(()=>Ve(p,He,ht,ee)):Ve(p,He,ht,ee);if(ze>=2&&ze<=Ge)if(ze<=ee)We=Sn.decode(F().subarray(ht,ht+ze-2));else{let Le=g(ze);try{C?await C.invoke(()=>Ve(p,He,Le,ze)):Ve(p,He,Le,ze),We=Sn.decode(F().subarray(Le,Le+ze-2))}finally{h(Le)}}We&&we.push({label:We,target:{kind:"page",page:He+1}})}return{count:ce,title:await xe("Title"),author:await xe("Author"),description:await xe("Subject"),toc:ne(Je),printedPages:we}},e),r=Array.from({length:se.count},(ce,xe)=>({id:"p@"+(xe+1),start:{kind:"page",page:xe+1},size:1,fixed:!0})),ue=[],ve=(ce,xe)=>{for(let De of ce)ue.push({title:De.label,depth:xe,start:De.target}),ve([...De.children],xe+1)};return ve(se.toc,1),{format:"pdf",metadata:{...At(se.title||o),authors:se.author?[se.author]:[],description:se.description||void 0},rendition:{...vt,layout:"fixed"},toc:se.toc,chapters:ue,units:r,printedPages:se.printedPages,async*parts(ce,xe){let De=ce.start;Y(De.kind==="page","PDF 页码无效"),yield await I(De.page,async je=>{let Je=await K(je);return{start:De,end:De,content:{kind:"fixed-page",width:b.FPDF_GetPageWidth(je),height:b.FPDF_GetPageHeight(je),hasText:!!Je.blocks.length,links:await W(je,p)},text:Je}},xe)},layer:(ce,xe)=>I(ce,R,xe),raster:(ce,xe,De)=>I(ce,je=>G(je,xe),De),rasterBlob:async(ce,xe,De)=>{await Fe(De),Q=!0;let je;try{je=await te(async()=>{let ne=await Z(ce,Ve=>k(Ve,xe));Ee(De),Y(!E,"PDF 已关闭"),M();let we=Cr(ne.raster,ne.exclusive);return we.bytes>0&&(V+=we.bytes,re=we.bytes),we},De)}finally{Q=!1,he()}let Je=!1,Ft=()=>{Je||(Je=!0,Tr(je),je.bytes>0&&(V-=je.bytes,he()))};(De!=null&&De.aborted||E)&&(Ft(),Ee(De),Y(!E,"PDF 已关闭"));try{return await Or(je,De,H)}catch(ne){if(Ft(),De!=null&&De.aborted||E)throw ne;let we=await I(ce,Ve=>G(Ve,xe),De);return Ee(De),Y(!E,"PDF 已关闭"),qt(we)}finally{Ft()}},heapBytes:()=>F().byteLength+L(),close:z}}catch(R){throw z(),R}}var yo="",Jn=new Map;self.addEventListener("message",l=>{l.data.type==="asset"&&(yo=l.data.url,Jn=new Map(l.data.modules))});bo(self,async(l,o,a)=>{var u;if(typeof WebAssembly>"u")throw new ae("unsupported","当前环境无法加载 PDFium WebAssembly");let e=l.size>l.budgets.pdfFullLoadMaxBytes?"pdfium-range.wasm":"pdfium.wasm",s=Jn.get(e);if(!s)try{let F=await fetch(new URL(e,yo).href,{signal:a});if(!F.ok)throw Error(String(F.status));typeof WebAssembly.compileStreaming=="function"&&((u=F.headers.get("content-type"))!=null&&u.startsWith("application/wasm"))?s=await WebAssembly.compileStreaming(F):s=await WebAssembly.compile(await F.arrayBuffer()),Jn.set(e,s);try{self.postMessage({type:"compiled",name:e,module:s})}catch{}}catch(F){throw a!=null&&a.aborted?new ae("aborted","PDF 打开已取消"):new ae("unsupported","PDFium 加载失败："+String(F),F)}return po(l,o,s,a)});})();\n' : `(()=>{var Y=class extends Error{constructor(n,e,r){super(e);this.code=n;this.cause=r;this.name="EbookError",this.retryable=n==="source-failed"||n==="aborted"}};function ee(s){if(s!=null&&s.aborted)throw new Y("aborted","操作已取消")}function C(s,t){if(!s)throw new Y("corrupted",t)}function K(s,t){if(!s)throw new Y("budget-exceeded",t)}var ye=1024,ce=ye*ye,_e="3",et={totalTargetBytes:500*ce,sourceInFlightBytes:16*ce,inflateWindowBytes:4*ce,shardCacheBytes:32*ce,resourceCacheBytes:64*ce,resourceMaxBytes:32*ce,resourceMaxPixels:48*1e3*1e3,indexBuildBytes:32*ce,pdfEngineBytes:256*ce,pdfFullLoadMaxBytes:16*ce,pdfRenderPixels:16*1e3*1e3,viewMountedShards:5,viewDecodedImageBytes:128*ce},ze={layout:"reflowable",pageProgression:"ltr",writingMode:"horizontal-tb",spread:"auto"},Oe=s=>({title:s,authors:[],identifiers:[],subjects:[]}),le=new TextEncoder,te=new TextDecoder,ie=s=>new DataView(s.buffer,s.byteOffset,s.byteLength),ne=s=>s.kind==="page"?s.page:s.offset,$n=/[&<>"]/;function Ie(s){if(!$n.test(s))return s;let t="",n=0;for(let e=0;e<s.length;e++){let r=s.charCodeAt(e),i;if(r===38)i="&amp;";else if(r===60)i="&lt;";else if(r===62)i="&gt;";else if(r===34)i="&quot;";else continue;e>n&&(t+=s.slice(n,e)),t+=i,n=e+1}return n<s.length?t+s.slice(n):t}function Ce(s){return s>=11904&&s<=40959||s>=44032&&s<=55215}function Ne(s){return s<128?s===32||s>=9&&s<=13:s===160||s===5760||s>=8192&&s<=8202||s===8232||s===8233||s===8239||s===8287||s===12288||s===65279}function tt(s){let t=s.length,n=0;for(let e=0;e<t;){let r=s.charCodeAt(e);if(Ce(r))e++,n++;else if(Ne(r))e++;else{let i=0;for(;e<t&&i<32;){let o=s.charCodeAt(e);if(Ce(o)||Ne(o))break;if(o>=55296&&o<=56319&&e+1<t){let a=s.charCodeAt(e+1);a>=56320&&a<=57343?e+=2:e+=1}else e+=1;i++}n++}}return n}function bt(s,t=s.reduce((n,e)=>n+e.length,0)){let n=new Uint8Array(t),e=0;for(let r of s)n.set(r,e),e+=r.length;return n}var Pe=class{constructor(t){this.max=t;this.entries=new Map;this.bytes=0}get(t){let n=this.entries.get(t);return n&&(this.entries.delete(t),this.entries.set(t,n)),n==null?void 0:n.value}put(t,n,e){let r=this.entries.get(t);if(r&&(this.entries.delete(t),this.bytes-=r.size),!(e>this.max)){for(;this.bytes+e>this.max;){let i=this.entries.keys().next().value;this.bytes-=this.entries.get(i).size,this.entries.delete(i)}this.entries.set(t,{value:n,size:e}),this.bytes+=e}}};function Zt(s,t,n){C(Number.isSafeInteger(t)&&Number.isSafeInteger(n)&&t>=0&&n>=0&&t+n<=s,"读取范围超出文件边界")}var Gn=new WeakMap;function Vt(s){let t={size:s.size,async read(n,e,r){ee(r),Zt(s.size,n,e);let i=await s.slice(n,n+e).arrayBuffer();return ee(r),new Uint8Array(i)}};return Gn.set(t,s),t}var Qe=class{constructor(t,n){this.source=t;this.budgets=n;this.log=[];this.reads=0;this.readBytes=0;this.merged=0;this.inFlight=0;this.peakInFlight=0;this.queue=[];this.active=[];this.scheduled=!1;this.size=t.size,K(Number.isSafeInteger(this.size)&&this.size<=4294967295&&this.size>0,"文件为空或超过 4 GiB")}async read(t,n,e,r=Math.min(4096,Math.ceil(this.size/4))){if(ee(e),Zt(this.size,t,n),!n)return new Uint8Array;let i=this.budgets.sourceInFlightBytes;if(K(i>=1,"区间读取预算不足"),n>i){let u=new Uint8Array(n);for(let l=0;l<n;l+=i)u.set(await this.read(t+l,Math.min(n-l,i),e),l);return u}let o=this.last,a=t+n;return o&&t>=o.start&&a<=o.start+o.bytes.length?(this.merged++,o.bytes.subarray(t-o.start,a-o.start)):new Promise((u,l)=>{let h={start:t,end:a,windowBytes:r,signal:e,resolve:u,reject:l,cancel:()=>{l(new Y("aborted","读取已取消"));let f=this.active.find(p=>p.jobs.includes(h));f&&f.jobs.every(p=>{var d;return(d=p.signal)==null?void 0:d.aborted})&&f.controller.abort()}};e==null||e.addEventListener("abort",h.cancel,{once:!0});let c=this.active.find(f=>!f.controller.signal.aborted&&t>=f.start&&a<=f.end);if(c){c.jobs.push(h),this.merged++;return}this.queue.push(h),this.schedule()})}schedule(){this.scheduled||(this.scheduled=!0,queueMicrotask(()=>{this.scheduled=!1,this.drain()}))}drain(){this.queue=this.queue.filter(n=>{var e;return!((e=n.signal)!=null&&e.aborted)}).sort((n,e)=>n.start-e.start);let t=this.budgets.sourceInFlightBytes;for(;this.queue.length&&this.active.length<8;){let n=this.queue[0],e=t-this.inFlight;if(n.end-n.start>e)return;this.queue.shift();let r=n.start,i=[n],o=n.end;for(;this.queue.length;){let u=this.queue[0],l=Math.max(o,u.end);if(u.start-o>128*ye||l-r>e)break;i.push(this.queue.shift()),o=l,this.merged++}o=Math.min(this.size,r+e,Math.max(o,r+Math.min(n.windowBytes,128*ye)));let a={start:r,end:o,jobs:i,controller:new AbortController};this.active.push(a),this.fetch(a)}}async fetch(t){var a,u;let{start:n,end:e,jobs:r,controller:i}=t,o=e-n;this.inFlight+=o,this.peakInFlight=Math.max(this.peakInFlight,this.inFlight),this.readBytes+=o,this.reads++,this.log.length===256&&this.log.shift(),this.log.push({offset:n,length:o});try{let l=await this.source.read(n,o,i.signal);if(l.length!==o)throw Error("文件读取不完整");o<=128*ye&&(this.last={start:n,bytes:l});for(let h of r)(a=h.signal)!=null&&a.aborted||h.resolve(l.subarray(h.start-n,h.end-n))}catch(l){let h=l instanceof Y?l:new Y("source-failed",String(l),l);for(let c of r)c.reject(h)}finally{for(let l of r)(u=l.signal)==null||u.removeEventListener("abort",l.cancel);this.inFlight-=o,this.active.splice(this.active.indexOf(t),1),this.schedule()}}};var Wn=s=>"ebook/v4/"+encodeURIComponent(s)+"/",ve=512*ye,qt=ce,He=72,Ze=66,Ve=67,nt=49,je=50,qe=52,rt=53,wt=54,Kn=new TextDecoder("utf-8",{ignoreBOM:!0}),kt=new WeakMap;function Wt(s){return kt.get(s)}function Xn(s,t=0,n=s.length){let e=2166136261;for(let r=t;r<n;r++)e=Math.imul(e^s[r],16777619);return e>>>0}function $e(s,t,n,e=0,r=n.length){let i=2166136261;i=Math.imul(i^t&255,16777619),i=Math.imul(i^t>>>8&255,16777619),i=Math.imul(i^t>>>16&255,16777619),i=Math.imul(i^t>>>24&255,16777619);for(let o=0;o<s.length;o++)i=Math.imul(i^s[o],16777619);i=Math.imul(i^255,16777619);for(let o=e;o<r;o++)i=Math.imul(i^n[o],16777619);return i>>>0}function Ge(s,t,n,e=0,r=n.length){let i=(2216829733^Math.imul(t|0,2654435761))>>>0;for(let o=0;o<s.length;o++)i=Math.imul(i^s[o],2246822519),i^=i>>>15;i=Math.imul(i^255,2246822519),i^=i>>>15;for(let o=e;o<r;o++)i=Math.imul(i^n[o],2246822519),i^=i>>>15;return i=Math.imul(i^r-e^t<<24,3266489917),i^=i>>>16,i>>>0}function Kt(s){return Xn(s).toString(36)}function Xt(s,t,n){return t+"-"+$e(s,t,n).toString(36)+"-"+Ge(s,t,n).toString(36)}function Le(s,t,n){let e=new Uint8Array(12+n.length);e[0]=He,e[1]=Ze,e[2]=Ve,e[3]=t;let r=ie(e);return r.setUint32(4,$e(s,t,n),!0),r.setUint32(8,Ge(s,t,n),!0),e.set(n,12),e}function Fe(s,t,n,e){let r=ie(n);return $e(s,t,n,e,n.length)===r.getUint32(4,!0)&&Ge(s,t,n,e,n.length)===r.getUint32(8,!0)}function $t(s){if(!s||typeof s!="object")return!1;let t=s;if(!Array.isArray(t.blocks))return!1;for(let n in t)if(Object.prototype.hasOwnProperty.call(t,n)&&n!=="blocks")return!1;return!0}var Jn=/[\\ud800-\\udfff]/;function Yn(s){if(!Jn.test(s))return!1;for(let t=0;t<s.length;t++){let n=s.charCodeAt(t);if(n>=55296&&n<=56319){if(t+1>=s.length||s.charCodeAt(t+1)<56320||s.charCodeAt(t+1)>57343)return!0;t++}else if(n>=56320&&n<=57343)return!0}return!1}function Gt(s,t){let n=t.blocks,e=n.length,r="";for(let c=0;c<e;c++){let f=n[c];if(!f||typeof f!="object"||typeof f.offset!="number"||!Number.isInteger(f.offset)||f.offset<0||f.offset>4294967295||typeof f.text!="string"||f.headingLevel!==void 0&&(!Number.isInteger(f.headingLevel)||f.headingLevel<1||f.headingLevel>65535))return;for(let p in f)if(Object.prototype.hasOwnProperty.call(f,p)&&p!=="offset"&&p!=="text"&&p!=="headingLevel")return;r+=f.text}if(Yn(r))return;let i=le.encode(r),o=16+e*14;if(o+i.length>ve)return;let a=new Uint8Array(o+i.length);a[0]=He,a[1]=Ze,a[2]=Ve,a[3]=qe;let u=ie(a);u.setUint32(12,e,!0);let l=16,h=kt.get(t);for(let c=0;c<e;c++){let f=n[c],p=h&&h.length===e?h[c]:tt(f.text);u.setUint32(l,f.offset,!0),u.setUint16(l+4,f.headingLevel??0,!0),u.setUint32(l+6,f.text.length,!0),u.setUint32(l+10,p,!0),l+=14}return a.set(i,o),u.setUint32(4,$e(s,qe,a,12,a.length),!0),u.setUint32(8,Ge(s,qe,a,12,a.length),!0),a}function Qn(s,t){if(t.length<16||!Fe(s,qe,t,12))return;let n=ie(t),e=n.getUint32(12,!0),r=16+e*14;if(r>t.length)return;let i=Kn.decode(t.subarray(r)),o=new Array(e),a=new Uint32Array(e),u=16,l=0;for(let c=0;c<e;c++){let f=n.getUint32(u,!0),p=n.getUint16(u+4,!0),d=n.getUint32(u+6,!0);if(a[c]=n.getUint32(u+10,!0),u+=14,l+d>i.length)return;o[c]=p?{offset:f,text:i.slice(l,l+d),headingLevel:p}:{offset:f,text:i.slice(l,l+d)},l+=d}if(l!==i.length)return;let h={blocks:o};return kt.set(h,a),h}function xt(s,t,n){let e=[],r=[];for(let i=0,o=0;i<n.length;i+=ve,o++){let a=n.slice(i,i+ve),u=Xt(t,o,a);e.push(u),r.push({key:s+"/"+u,value:a})}return{chunks:e,entries:r}}function Jt(s,t){let n=s.txt,e=JSON.stringify([t,s.fileName||"",n==null?void 0:n.encoding,n==null?void 0:n.chapterPatterns,n==null?void 0:n.volumePatterns,n==null?void 0:n.unwrapHardLines]);return s.cacheKey?Wn(s.cacheKey)+_e+"/"+Kt(le.encode(e))+"/":""}var it=class{constructor(t,n){this.store=t;this.prefix=n;this.staged=new Map;this.queuedBytes=0;this.writes=Promise.resolve()}get enabled(){return!!this.store&&!!this.prefix}async putBatch(t){if(!t.length||!this.enabled)return;if(!this.store.setMany){for(let r of t)await this.store.set(r.key,r.value);return}let n=[],e=0;for(let r=0;r<t.length;r++){let i=t[r],o=i.value.byteLength;n.length&&e+o>qt&&(await this.store.setMany(n),n=[],e=0),n.push(i),e+=o}n.length&&await this.store.setMany(n)}async readIndexedChunks(t,n,e,r){if(!Array.isArray(e)||!Number.isSafeInteger(r)||r<0||r>128*1024*1024||e.length!==Math.ceil(r/ve))return;let i=r,o=[];for(let a=0;a<e.length;a++){let u=e[a];if(typeof u!="string")return;let l=a+1<e.length?ve:i-a*ve,h=await this.store.get(t+"/"+u);if(!h||h.length!==l||Xt(n,a,h)!==u)return;o.push(h)}return i?bt(o,i):new Uint8Array(0)}async get(t){if(!this.enabled)return;let n=this.staged.get(t);if(n)return n.value;try{let e=this.prefix+t,r=await this.store.get(e);if(!r||r.length<2)return;if(r.length>=12&&r[0]===He&&r[1]===Ze&&r[2]===Ve){let l=le.encode(e),h=r[3];if(h===qe)return Qn(l,r);if(h===nt)return Fe(l,nt,r,12)?JSON.parse(te.decode(r.subarray(12))):void 0;if(h===rt){if(!Fe(l,rt,r,12))return;let{chunks:c,length:f}=JSON.parse(te.decode(r.subarray(12))),p=await this.readIndexedChunks(e,l,c,f);return p?JSON.parse(te.decode(p)):void 0}return}let{chunks:i,length:o}=JSON.parse(te.decode(r));if(!Array.isArray(i)||!Number.isSafeInteger(o)||o<0||o>128*1024*1024||i.length!==Math.ceil(o/ve))return;let a=[],u=0;for(let l of i){if(typeof l!="string")return;let h=await this.store.get(e+"/"+l);if(!h||Kt(h)!==l)return;u+=h.length,a.push(h)}return u!==o?void 0:JSON.parse(te.decode(bt(a,o)))}catch{return}}async getRaw(t){if(this.enabled)try{let n=this.prefix+t,e=await this.store.get(n);if(!e||e.length<12||e[0]!==He||e[1]!==Ze||e[2]!==Ve)return;let r=le.encode(n);if(e[3]===je){if(e.length<16||!Fe(r,je,e,12))return;let i=ie(e).getUint32(12,!0);if(16+i>e.length)return;let o=JSON.parse(te.decode(e.subarray(16,16+i))),a=16+i<e.length?e.subarray(16+i):void 0;return{meta:o,binary:a}}if(e[3]===wt){if(!Fe(r,wt,e,12))return;let i=JSON.parse(te.decode(e.subarray(12)));if(!i||typeof i!="object")return;let o=await this.readIndexedChunks(n,r,i.chunks,i.length);return o?{meta:i.meta,binary:o.length?o:void 0}:void 0}}catch{return}}async setRaw(t,n,e){if(await this.flush(),!!this.enabled)try{let r=this.prefix+t,i=le.encode(r),o=le.encode(JSON.stringify(n)),a=(e==null?void 0:e.length)??0;if(16+o.length+a<=ve){let c=new Uint8Array(16+o.length+a);c[0]=He,c[1]=Ze,c[2]=Ve,c[3]=je;let f=ie(c);f.setUint32(12,o.length,!0),c.set(o,16),e&&a&&c.set(e,16+o.length),f.setUint32(4,$e(i,je,c,12,c.length),!0),f.setUint32(8,Ge(i,je,c,12,c.length),!0),await this.store.set(r,c);return}let{chunks:u,entries:l}=e?xt(r,i,e):{chunks:[],entries:[]},h=Le(i,wt,le.encode(JSON.stringify({meta:n,length:a,chunks:u})));if(h.length>ve)return;await this.putBatch(l),await this.store.set(r,h)}catch{this.store=void 0}}async stage(t,n,e){if(!this.enabled)return;let r=this.staged.get(t);this.queuedBytes+=e-((r==null?void 0:r.bytes)||0),this.staged.set(t,{value:n,bytes:e}),this.staged.size>=32||this.queuedBytes>=4*1024*1024?await this.flush():this.timer||(this.timer=setTimeout(()=>{this.flush()},500))}flush(){clearTimeout(this.timer),this.timer=void 0;let t=this.staged;return this.staged=new Map,this.queuedBytes=0,t.size&&(this.writes=this.writes.then(async()=>{if(!this.enabled)return;if(!this.store.setMany){for(let[i,o]of t)await this.write(i,o.value);return}let n=[],e=0,r=async()=>{n.length&&(await this.store.setMany(n),n=[],e=0)};for(let[i,o]of t){let a=this.prefix+i,u=le.encode(a),l;if(i.startsWith("text/")&&$t(o.value)&&(l=Gt(u,o.value)),!l){let h=le.encode(JSON.stringify(o.value));if(12+h.length<=ve)l=Le(u,nt,h);else{let{chunks:c,entries:f}=xt(a,u,h),p=Le(u,rt,le.encode(JSON.stringify({length:h.length,chunks:c})));if(p.length>ve)continue;await this.putBatch(f),l=p}}n.length&&e+l.byteLength>qt&&await r(),n.push({key:a,value:l}),e+=l.byteLength}await r()}).catch(()=>{this.store=void 0})),this.writes}async set(t,n){await this.flush();try{await this.write(t,n)}catch{this.store=void 0}}async write(t,n){if(!this.enabled)return;let e=this.prefix+t,r=le.encode(e);if(t.startsWith("text/")&&$t(n)){let l=Gt(r,n);if(l){await this.store.set(e,l);return}}let i=le.encode(JSON.stringify(n));if(12+i.length<=ve){await this.store.set(e,Le(r,nt,i));return}let{chunks:o,entries:a}=xt(e,r,i),u=Le(r,rt,le.encode(JSON.stringify({length:i.length,chunks:o})));u.length>ve||(await this.putBatch(a),await this.store.set(e,u))}};var We=s=>({v:1,source:s});var Yt=new WeakSet;function st(s,t){return We({...s.source,char:(s.source.char??0)+t})}function Re(s,t,n){return{...s,text:s.text.slice(t,n),location:t?st(s.location,t):s.location}}async function*_n(s,t,n){let e=s.adapter.units[t].start,r=0;for await(let i of s.texts(t,n)){let o=Wt(i),a=o&&o.length===i.blocks.length?o:void 0;for(let u=0;u<i.blocks.length;u++){let l=i.blocks[u];ee(n);let{offset:h,text:c,headingLevel:f}=l,p=e.kind==="page"?{...e,char:r}:{...e,offset:h,char:0},d=We(p);(l.continued||i.continued&&u===0)&&Yt.add(d),yield{block:{text:c,location:d,type:f?"heading":e.kind==="page"?"text":"paragraph",headingLevel:f},tokens:a?a[u]:void 0},r+=c.length+1}}}function er(s){let t=[],n=s.length;for(let e=0;e<n;){let r=s.charCodeAt(e);if(Ce(r))e++,t.push(e);else if(Ne(r))e++;else{let i=0;for(;e<n&&i<32;){let o=s.charCodeAt(e);if(Ce(o)||Ne(o))break;if(o>=55296&&o<=56319&&e+1<n){let a=s.charCodeAt(e+1);a>=56320&&a<=57343?e+=2:e+=1}else e+=1;i++}t.push(e)}}return t}var St="content/starts/v2";function Qt(s,t){return Array.isArray(s)&&s.length>0&&s.every(n=>!!n&&typeof n=="object"&&Number.isInteger(n.unit)&&n.unit>=0&&n.unit<t&&!!n.point&&typeof n.point.kind=="string"&&Number.isInteger(n.block)&&n.block>=0)}async function*ot(s,t,n,e,r){let{units:i,rendition:o}=s.adapter,a=o.layout==="fixed",u=!a&&r===void 0&&s.cache.enabled,l=u?await s.cache.get(St):void 0,h=Qt(l,i.length)?l:[],c=h[t-1],f=a||c?t:1,p=[],d=0,w=0,m,T=u&&!h.length,y=b=>{var N;let z=((N=p[0])==null?void 0:N.location)??We(b),F={page:f++,blocks:p,location:z};return T&&h.push({unit:w,point:z.source,block:m??0}),p=[],d=0,m=void 0,F},g=r??(a?t-1:(c==null?void 0:c.unit)??0),S=r===void 0?i.length:r+1,x=!c;for(let b=g;b<S;b++){ee(e);let z=i[b],F=a||z.fixed;if(F&&p.length){let $=y(z.start);if($.page>=t&&(yield $),f>n)return}let N=0;for await(let $ of _n(s,b,e)){let O=N++,R=$.block,X=$.tokens;if(F){p.push(R);continue}if(!x&&c&&b===c.unit){if(O<c.block)continue;x=!0,O===c.block&&c.point.char&&(R=Re(R,c.point.char),X=void 0)}let Z=X??tt(R.text);if(d&&(d>=1e3||Z<=1e3&&d+Z>1e3)){let W=y(z.start);if(W.page>=t&&(yield W),f>n)return}if(d+Z<=1e3){p.length||(w=b,m=O),d+=Z,p.push(R);continue}let q=er(R.text),J=0;for(let W=0;W<q.length;){p.length||(w=b,m=O);let fe=Math.min(1e3-d,q.length-W);if(d+=fe,W+=fe,W===q.length)break;p.push(Re(R,J,q[W-1])),J=q[W-1];let oe=y(z.start);if(oe.page>=t&&(yield oe),f>n)return}p.length||(w=b,m=O),p.push(J?Re(R,J):R)}if(F){w=b;let $=y(z.start);if($.page>=t&&(yield $),f>n)return}}if(p.length||f===1){let b=y(i[g].start);b.page>=t&&(yield b)}T&&await s.cache.set(St,h)}async function _t(s,t){if(s.adapter.rendition.layout==="fixed")return s.adapter.units.length;let n=await s.cache.get(St);if(Qt(n,s.adapter.units.length))return n.length;let e=0;for await(let r of ot(s,1,1/0,t))e=r.page;return e}async function en(s,t,n){C(Number.isSafeInteger(t)&&t>=1,"页码无效");for await(let e of ot(s,t,t,n))return e;throw new RangeError("页码超出书籍范围")}async function tn(s,t,n,e,r,i){let o=t.source,a=s.unitFor(o);C(a>=0&&a<s.adapter.units.length,"位置无效");let u=[];if(!n&&!e)return{location:t,blocks:u};let l=Math.floor((r-1)/2),h=r-1-l,c=y=>ot(s,1,1/0,i,y),f=[],p=0;function d(y,g){if(!n||!g)return;let S=y.blocks.reduce((x,b)=>x+b.text.length,0);for(f.push({blocks:y.blocks,size:S}),p+=S;f.length>g||p-f[0].size>=n;)p-=f.shift().size}function w(y){for(let g=y.length-1;g>=0&&n>0;g--){let S=y[g],x=Math.max(0,S.text.length-n);u.unshift(x?Re(S,x):S),n-=S.text.length-x}}function m(y){for(let g of y){if(e<=0)break;u.push(g.text.length>e?Re(g,0,e):g),e-=g.text.length}}let T=!1;for await(let y of c(a)){if(T)m(y.blocks),h--;else{let g=y.blocks.findIndex(({location:F,text:N})=>{let $=ne(F.source)-ne(o);return $>0||$===0&&(o.char??0)<(F.source.char??0)+N.length});if(g<0){d(y,l+1);continue}T=!0;let S=y.blocks[g],x=S.location.source,b=ne(x)===ne(o)?Math.max(0,(o.char??0)-(x.char??0)):0,z=Math.max(0,b-n);(z<b||e)&&u.push(Re(S,z,b+e)),n-=b-z,e-=S.text.length-b,w(y.blocks.slice(0,g)),e>0&&m(y.blocks.slice(g+1))}if(!h||e<=0)break}!T&&f.length&&w(f.pop().blocks);for(let y=a+1;h>0&&e>0&&y<s.adapter.units.length;y++)for await(let g of c(y))if(m(g.blocks),--h===0||e<=0)break;for(let y=a-1;n>0&&l>0;y--){for(;f.length&&n>0&&l>0;)w(f.pop().blocks),l--;if(y<0||!n||!l)break;p=0;for await(let g of c(y))d(g,l)}return{location:t,blocks:u}}async function*nn(s,t,n,e){let{fromPage:r=1,toPage:i=1/0,limit:o=1/0,signal:a}=n;if(C(Number.isSafeInteger(r)&&r>=1&&i>=r&&(i===1/0||Number.isSafeInteger(i))&&(o===1/0||Number.isSafeInteger(o)&&o>=0),"搜索范围无效"),!t||!o)return;e&&(t=e(t));let u=new RegExp(t.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&"),n.caseSensitive?"gu":"giu"),l=!1,h=!0,c=!1,f=!1;for(let g=0;g<t.length;g++){let S=t.charCodeAt(g);S>=55296&&S<=56319?g+1<t.length&&t.charCodeAt(g+1)>=56320&&t.charCodeAt(g+1)<=57343?(h=!1,g++):(l=!0,h=!1):S>=56320&&S<=57343?(l=!0,h=!1):S<128?(S>=65&&S<=90||S>=97&&S<=122)&&(c=!0,(S===83||S===115)&&(f=!0)):Ce(S)||(h=!1)}let p=!!n.caseSensitive&&!l||!n.caseSensitive&&h&&!c,d=!p&&!n.caseSensitive&&h,w=p?t:d?t.toLowerCase():"",m=t.length,T=0,y=[];for await(let g of ot(s,r,i,a))for(let S of g.blocks){ee(a);let x=S.location.source;(x.kind==="page"||!x.char&&!Yt.has(S.location))&&(y=[]);let b;if(y.length===0)b=S.text;else if(y.length===1)b=y[0].text+S.text;else{let O="";for(let R=0;R<y.length;R++)O+=y[R].text;b=O+S.text}y.push({text:S.text,at:S.location,page:g.page});let z=0,F=e?e(b):b,N;if(p)N=F;else if(d){let O=F.toLowerCase();O.length===F.length&&(!f||!F.includes("ſ"))&&(N=O)}if(N!==void 0){let O=N.indexOf(w,0);for(;O>=0;){let R=O>24?O-24:0,X=O+m;z=X;let Z=O,q=y[0];for(let J=0;J<y.length;J++){let W=y[J];if(Z<W.text.length){q=W;break}Z-=W.text.length}if(yield{page:q.page,location:st(q.at,Z),excerpt:b.slice(R,X+24),matchOffset:O-R,matchLength:m},++T>=o)return;O=N.indexOf(w,X)}}else for(let O of F.matchAll(u)){let R=O.index,X=Math.max(R-24,0),Z=R+O[0].length;z=Z;let q=R,J=y.find(fe=>q<fe.text.length?!0:(q-=fe.text.length,!1)),W=st(J.at,q);if(yield{page:J.page,location:W,excerpt:b.slice(X,Z+24),matchOffset:R-X,matchLength:O[0].length},++T>=o)return}let $=Math.max(z,b.length-m+1);for(;y.length&&$>=y[0].text.length;)$-=y.shift().text.length;if($&&y.length){let O=y[0];O.text=O.text.slice($),O.at=st(O.at,$)}}}function rn(s){let t=new Map,n=new Map;for(let[e,r,i,o]of s){let a=e.charCodeAt(0)*65536;for(let u of i)t.set(a+u.charCodeAt(0),r.charCodeAt(0));for(let u of o)n.set(a+u.charCodeAt(0),r.charCodeAt(0))}return(e,r)=>{let i=e.charCodeAt(r)*65536;return t.get(i+e.charCodeAt(r-1))??n.get(i+e.charCodeAt(r+1))}}function sn(s,t,n){let e=0,r="";for(let i=0;i<s.length;i++){let o=s.charCodeAt(i),a=(n==null?void 0:n(s,i))??t[o];!a||a===o||(r+=s.slice(e,i)+String.fromCharCode(a),e=i+1)}return e?r+s.slice(e):s}function on(s){let t=new Uint16Array(65536),n=new Uint16Array(65536),e=new Uint16Array(65536);function r(a){for(;e[a];)a=e[a];return a}function i(a,u){for(let l=0;l<a.length;l+=2){let h=a.charCodeAt(u==="simplified"?l+1:l),c=a.charCodeAt(u==="simplified"?l:l+1);u!=="traditional"&&(t[c]=h),u!=="simplified"&&(n[h]=c);let f=r(h),p=r(c);f!==p&&(e[p]=f)}}i(s.pairs,"both"),i(s.toSimplified,"simplified"),i(s.toTraditional,"traditional");for(let a=13312;a<=40959;a++)e[a]&&(e[a]=r(a));let o={simplified:rn([["乾","乾","康","坤隆卦元綱"]]),traditional:rn([["发","髮","头頭理毛剪染假秀洗脱脫短卷鬓鬢","型丝絲梢髻辫辮际際廊夹夾"],["后","后","皇太王帝母","妃羿稷"],["干","乾","晒曬饼餅晾烘擦吹风風","净淨燥杯旱脆湿濕粮糧洗枯涸坤隆"],["干","干","若无無","涉扰擾预預戈支"],["制","製","复複定订訂印录錄研","作造品药藥衣"],["复","複","重繁","杂雜制製数數印合写寫"],["钟","鐘","分时時秒闹鬧点點警敲","表錶声聲楼樓摆擺"],["表","錶","手钟鐘怀懷腕秒","盘盤带帶"],["面","麵","拉泡煮吃炒汤湯碗","粉包条條饼餅馆館团團"],["松","鬆","轻輕放宽寬蓬","开開弛散软軟"],["历","曆","日月公农農阴陰阳陽","法"],["里","里","公英千百十万萬邻鄰乡鄉","程"],["系","係","关關",""],["系","繫","联聯维維牵牽","紧緊带帶"],["台","颱","","风風"],["只","隻","一两兩三四五六七八九十每",""],["签","簽","","名字订訂证證署收约約"]])};return{fold:a=>sn(a,e),display(a,u){return sn(a,u==="simplified"?t:n,o[u])}}}function tr(s){let{width:t,height:n,rgba:e}=s,r=new Uint8Array(54),i=new DataView(r.buffer);r.set([66,77]),i.setUint32(2,r.length+e.length,!0),i.setUint32(10,r.length,!0),i.setUint32(14,40,!0),i.setInt32(18,t,!0),i.setInt32(22,-n,!0),i.setUint16(26,1,!0),i.setUint16(28,32,!0),i.setUint32(34,e.length,!0);for(let o=0;o<e.length;o+=4){let a=e[o];e[o]=e[o+2],e[o+2]=a}return new Blob([r,e],{type:"image/bmp"})}async function an(s,t=!0){if(typeof OffscreenCanvas<"u"){let{width:n,height:e,rgba:r}=s,i;try{i=new OffscreenCanvas(n,e);let o=i.getContext("2d",{alpha:!1});if(o)return o.putImageData(new ImageData(r,n,e),0,0),await i.convertToBlob({type:"image/png"})}catch{}finally{i&&(i.width=i.height=0)}}return tr(t?s:{width:s.width,height:s.height,rgba:s.rgba.slice()})}function fn(s,t){return s.kind===t.kind&&(s.kind!=="entry"||t.kind==="entry"&&s.href===t.href)}var ln=new WeakMap,cn=new WeakSet;function At(s,t,n){(Number.isNaN(n)||s.offsets.length&&n<s.offsets[s.offsets.length-1])&&(s.monotonic=!1),s.indices.push(t),s.offsets.push(n)}function nr(s){let t=new Map,n=!0,e,r,i;for(let a=0;a<s.length;a++){let u=s[a];t.has(u.id)||t.set(u.id,a);let l=u.start;if(l.kind==="page")l.page!==a+1&&(n=!1),e||(e={indices:[],offsets:[],monotonic:!0}),At(e,a,l.page);else if(l.kind==="text")n=!1,r||(r={indices:[],offsets:[],monotonic:!0}),At(r,a,l.offset);else{n=!1,i||(i=new Map);let h=i.get(l.href);h||(h={indices:[],offsets:[],monotonic:!0},i.set(l.href,h)),At(h,a,l.offset)}}let o={length:s.length,byId:t,allPageLinear:n,pages:e,texts:r,entries:i};return ln.set(s,o),o}function rr(s){let t=ln.get(s);if(t&&t.length===s.length)return t;if(!cn.has(s)){cn.add(s);return}return nr(s)}function Ut(s,t){let n=rr(s);if(n)return n.byId.get(t)??-1;for(let e=0;e<s.length;e++)if(s[e].id===t)return e;return-1}var ir=/\\s/,hn="text/v2/",un="part/v2/";function sr(s){let t=0,n=!1;for(let e=0;e<s.length;e++){let r=s.charCodeAt(e);r>=11904&&r<=40959||r>=44032&&r<=55215?(t++,n=!1):(r<128?r===32||r>=9&&r<=13:ir.test(s[e]))?n=!1:n||(t++,n=!0)}return t}function or(s){let t=0,n=0;for(let e=0;e<s.length;e++){let r=s[e].text;t+=sr(r),n+=r.length+(e>0?1:0)}return{chars:t,textLen:n}}var at=class{constructor(t,n,e){this.reader=t;this.adapter=n;this.cache=e;this.done=new Set;this.entryUnits=new Map;this.unitIds=new Set;this.foreground=Promise.resolve();this.totalShards=0;this.revision=0;this.tocVersion=0;this.cachedTocVersion=-1;this.cachedToc=[];this.cachedChapters=[];this.shardsVersion=0;this.cachedShardsVersion=-1;this.cachedShards=[];this.cachedStarts=[];this.cachedTotal=1;this.closed=!1;this.content=new Pe(t.budgets.shardCacheBytes),this.resources=new Pe(t.budgets.resourceCacheBytes),this.groups=n.units.map((r,i)=>(this.unitIds.add(r.id),r.start.kind==="entry"&&!this.entryUnits.has(r.start.href)&&this.entryUnits.set(r.start.href,i),[{id:r.id,start:r.start,unit:i,kind:r.fixed?"fixed":"flow",linear:r.linear!==!1,chapterStart:!0,breakBefore:!0,pageSpread:r.spread,chars:{value:r.size,exact:!1}}])),this.totalShards=this.groups.length}replaceGroup(t,n){let e=this.groups[t];e.length===n.length&&n.every((r,i)=>e[i]===r)||((this.adapter.hrefPoint||!this.adapter.chapters.length||this.hasTocData(e)||this.hasTocData(n))&&this.tocVersion++,this.totalShards+=n.length-e.length,this.groups[t]=n,this.shardsVersion++)}setShard(t,n,e){let r=this.groups[t],i=r[n];i!==e&&((this.adapter.hrefPoint||!this.adapter.chapters.length&&n===0||i&&this.shardHasTocData(i)||this.shardHasTocData(e))&&this.tocVersion++,!i&&n>=r.length&&(this.totalShards+=n-r.length+1),r[n]=e,this.shardsVersion++)}validUnitShards(t,n){var r;if(!Array.isArray(n)||!n.length)return!1;let e=new Set;for(let i=0;i<n.length;i++){let o=n[i];if(!o||typeof o.id!="string"||!o.id||o.unit!==t||!((r=o.chars)!=null&&r.exact)||!o.start)return!1;let a=this.shardId(t,o.start,i,e);if(o.id!==a)return!1;e.add(o.id)}return!0}async restore(){var n,e;let t=await this.cache.get("index");if((t==null?void 0:t.length)===this.groups.length&&t.every((r,i)=>this.validUnitShards(i,r))){let r=new Set;for(let o=0;o<t.length;o++)for(let a of t[o]){if(r.has(a.id))return;r.add(a.id)}this.groups=t;let i=0;for(let o=0;o<t.length;o++){let a=t[o];i+=a.length,(e=(n=this.adapter).restoreUnit)==null||e.call(n,o,a),this.done.add(o)}this.totalShards=i,this.shardsVersion++,this.tocVersion++,this.changed()}}changed(){this.revision++,this.snapshot=void 0}shardHasTocData(t){var n;if((n=t.headings)!=null&&n.length)return!0;if(t.anchors){for(let e in t.anchors)if(Object.prototype.hasOwnProperty.call(t.anchors,e))return!0}return!1}hasTocData(t){for(let n=0;n<t.length;n++)if(this.shardHasTocData(t[n]))return!0;return!1}get index(){if(this.snapshot)return this.snapshot;let t=this.adapter,n=t.format==="pdf",e,r,i;if(this.cachedShardsVersion===this.shardsVersion)e=this.cachedShards,r=this.cachedStarts,i=this.cachedTotal;else{e=new Array(this.totalShards);let l=0;for(let c=0;c<this.groups.length;c++){let f=this.groups[c];for(let p=0;p<f.length;p++)e[l++]=f[p]}l!==e.length&&(e.length=l);let h=0;if(r=new Array(e.length),n){for(let c=0;c<e.length;c++)r[c]=c+1;i=e.length}else{for(let c=0;c<e.length;c++)r[c]=Math.floor(h/1e3)+1,h+=e[c].chars.value;i=Math.max(1,Math.ceil(h/1e3),r[r.length-1]||1)}this.cachedShards=e,this.cachedStarts=r,this.cachedTotal=i,this.cachedShardsVersion=this.shardsVersion}let o,a;if(this.cachedTocVersion===this.tocVersion)o=this.cachedChapters,a=this.cachedToc;else{o=[],a=[];let l,h=f=>{var m,T,y;let p=(m=t.hrefPoint)==null?void 0:m.call(t,f);if(p)return p;if(f.kind!=="entry")return f;if(!f.fragment)return{...f,offset:0};let d=(T=t.fragmentOffset)==null?void 0:T.call(t,f.href,f.fragment);if(d!==void 0)return{kind:"entry",href:f.href,offset:d};if(!l){l=new Map;for(let g=0;g<e.length;g++){let S=e[g];if(S.start.kind!=="entry"||!S.anchors)continue;let x=l.get(S.start.href);x||(x=new Map,l.set(S.start.href,x));for(let b in S.anchors)Object.prototype.hasOwnProperty.call(S.anchors,b)&&!x.has(b)&&x.set(b,S.anchors[b])}}let w=(y=l.get(f.href))==null?void 0:y.get(f.fragment);if(w!==void 0)return{kind:"entry",href:f.href,offset:w}},c=f=>f.map(p=>({...p,resolved:h(p.target),children:c(p.children)}));if(t.chapters.length)o.push(...t.chapters.map(f=>({...f,resolved:h(f.start)}))),a.push(...c(t.toc));else{let f;for(let p of e)for(let d of p.headings||[]){let w={kind:"text",offset:d.offset},m={id:"h"+d.offset,label:d.title,target:w,resolved:w,children:[]};o.push({title:d.title,depth:d.depth,start:w,resolved:w}),d.depth===1||!f?a.push(m):f.children.push(m),d.depth===1&&(f=m)}if(!o.length&&t.format!=="pdf")for(let p of this.groups){let d=p[0];o.push({title:this.groups.length===1?t.metadata.title:"§ "+(d.unit+1),depth:1,start:d.start,resolved:d.start})}}this.cachedToc=a,this.cachedChapters=o,this.cachedTocVersion=this.tocVersion}let u=this.done.size===this.groups.length;return this.snapshot={engineVersion:_e,revision:this.revision,completeness:u?"complete":this.revision?"partial":"skeleton",metadata:t.metadata,rendition:t.rendition,toc:a,chapters:o,shards:e,pages:{total:i,exact:n||u,shardStarts:r},printedPages:t.printedPages},this.snapshot}shardId(t,n,e,r){let i=this.adapter.units[t];if(e===0)return i.id;let o=ne(n),a=i.id.replace(/@\\d+$/,"@"+o),u=this.adapter.units[t+1];return o<ne(i.start)||u!==void 0&&fn(i.start,u.start)&&o>=ne(u.start)||this.unitIds.has(a)||r!=null&&r.has(a)?a+"-"+t+"-"+e:a}async*scan(t,n){var u,l;ee(n),C(!this.closed,"书籍已关闭");let e=this.adapter.units[t],r=0,i=[],o=new Set,a=this.adapter.parts(e,n);try{for await(let h of a){ee(n);let c=r++,f=this.shardId(t,h.start,c,o);o.add(f);let{chars:p,textLen:d}=or(h.text.blocks),w={id:f,start:h.start,end:h.end,unit:t,kind:h.content.kind==="flow"?"flow":"fixed",linear:e.linear!==!1,chapterStart:r===1||!!((u=h.headings)!=null&&u.length),breakBefore:r===1,pageSpread:e.spread,chars:{value:p,exact:!0},anchors:h.anchors,headings:h.headings,...h.sourceBytes===void 0?{}:{sourceBytes:h.sourceBytes},...h.content.kind==="fixed-page"?{fixedSize:{width:h.content.width,height:h.content.height}}:{}};if(i.push(w),!this.done.has(t)){this.setShard(t,r-1,w);let T=ne(h.end),y=ne(e.start)+(h.sourceBytes??e.size)-T;w.kind==="flow"&&T>ne(h.start)&&y>0&&!((l=this.groups[t][r])!=null&&l.end)&&this.setShard(t,r,{...w,id:this.shardId(t,h.end,r,o),start:h.end,end:void 0,anchors:void 0,headings:void 0,chapterStart:!1,breakBefore:!1,chars:{value:y,exact:!1}}),this.changed()}let m=(d+("html"in h.content?h.content.html.length:0))*2+512;this.content.put(f,h,m),this.cache.enabled&&(await this.cache.stage(hn+f,h.text,d*2),(e.size>256*1024||this.adapter.format==="mobi")&&await this.cache.stage(un+f,h,m)),yield{id:f,part:h}}}catch(h){if(!(h instanceof Y)||h.code!=="corrupted"&&h.code!=="budget-exceeded"||this.adapter.format!=="epub")throw h;let c=i.length?i[i.length-1].end:e.start,f={start:c,end:c},p={...f,content:{kind:"flow",span:f,html:"",resources:[],diagnostics:[{severity:"error",code:h.code,message:h.message}]},text:{blocks:[]}},d=this.shardId(t,p.start,r,o);o.add(d),i.push({...this.groups[t][0],id:d,...f,chars:{value:0,exact:!0}}),this.content.put(d,p,512),yield{id:d,part:p}}this.done.has(t)||(this.replaceGroup(t,i),this.done.add(t),this.changed(),this.cache.enabled&&await this.cache.stage("unit/"+t,i,i.length*256))}unitFor(t){if(t.kind==="entry")return this.entryUnits.get(t.href)??-1;if(t.kind==="page")return t.page-1;let n=0,e=this.adapter.units.length;for(;n+1<e;){let r=n+e>>1;ne(this.adapter.units[r].start)<=t.offset?n=r:e=r}return n>0&&this.groups[n][0].start.kind==="text"&&ne(this.groups[n][0].start)>t.offset&&n--,n}locate(t,n,e,r=0){let i=this.foreground.then(async()=>{var u,l,h,c,f,p;C(t>=0&&t<this.groups.length,"目标超出书籍范围"),ee(e),(!this.cursor||this.cursor.unit!==t||this.cursor.end>r||(u=this.cursor.signal)!=null&&u.aborted)&&(await((c=(l=this.cursor)==null?void 0:(h=l.iterator).return)==null?void 0:c.call(h)),this.cursor={unit:t,end:-1,iterator:this.scan(t,e)[Symbol.asyncIterator](),signal:e});let o=this.cursor,a;try{for(;;){ee(e);let d=await o.iterator.next();if(d.done){this.cursor=void 0;break}if(a=d.value,o.end=ne(a.part.end),n(a.part,a.id))return a}}catch(d){throw this.cursor=void 0,await((p=(f=o.iterator).return)==null?void 0:p.call(f)),d}if(!a){let d=this.groups[t],w=d[d.length-1].id,m=this.content.get(w);if(m)return{id:w,part:m}}return C(a,"分片不存在"),a});return this.foreground=i.then(()=>{},()=>{}),i}async resolve(t,n){var h,c,f,p,d;ee(n);let e,r,i="v"in t?t:void 0;if("v"in t?(e=t.source,e.kind==="entry"&&e.fragment&&(r=e.fragment,e={kind:"entry",href:e.href,offset:e.offset})):t.kind==="entry"?(e=((c=(h=this.adapter).hrefPoint)==null?void 0:c.call(h,t))||{kind:"entry",href:t.href,offset:0},r=t.fragment):e=t,e.kind==="entry"&&r){let w=(p=(f=this.adapter).fragmentOffset)==null?void 0:p.call(f,e.href,r);w!==void 0&&(e={...e,offset:w},r=void 0)}let o=this.unitFor(e);(o<0||o>=this.groups.length)&&(o=Math.max(0,Math.min(this.groups.length-1,Math.floor(((i==null?void 0:i.progression)||0)*this.groups.length))),e=this.adapter.units[o].start);let a=this.groups[o],u=ne(e),l=a.find(w=>r?w.anchors&&Object.prototype.hasOwnProperty.call(w.anchors,r):w.end&&(w.start.kind==="page"||u>=ne(w.start)&&u<ne(w.end)));if(!l){let w=await this.locate(o,m=>r?!!m.anchors&&Object.prototype.hasOwnProperty.call(m.anchors,r):m.start.kind==="page"||u<ne(m.end),n,r?0:u);l=this.groups[o].find(m=>m.id===w.id)||this.groups[o][0]}return r&&e.kind==="entry"&&(e={...e,offset:((d=l.anchors)==null?void 0:d[r])??ne(l.start)}),{shardId:l.id,locator:{...i,v:1,source:e}}}validCachedText(t,n){if(!Array.isArray(n.blocks))return!1;let e=this.index.shards,r=Ut(e,t),i=r>=0?e[r]:void 0;return!(i!=null&&i.end&&i.start.kind==="text"&&n.blocks.length>0&&(n.blocks[0].offset<ne(i.start)||n.blocks[0].offset>=ne(i.end)))}async part(t,n){ee(n);let e=this.content.get(t);if(e)return e;let r=await this.cache.get(un+t);if(r!=null&&r.content&&r.text&&this.validCachedText(t,r.text))return r;let i=this.index.shards,o=Ut(i,t),a=o>=0?i[o]:void 0;C(a,"未知分片 "+t);let u=await this.locate(a.unit,(l,h)=>h===t,n,ne(a.start));return C(u.id===t,"分片已变更"),u.part}async text(t,n){ee(n);let e=this.content.get(t);if(e)return e.text;let r=await this.cache.get(hn+t);return r&&this.validCachedText(t,r)?r:(await this.part(t,n)).text}async resource(t,n){ee(n),C(this.adapter.resource,"该书没有资源");let e=this.resources.get(t);if(e)return e;let r=await this.adapter.resource(t,n);return this.resources.put(t,r,r.bytes.length),r}async textLayer(t,n){ee(n),C(this.adapter.layer&&/^p@\\d+$/.test(t),"该分片没有 PDF 文字层");let e="layer/"+t,r=await this.cache.get(e);if(r)return ee(n),r;let i=await this.adapter.layer(Number(t.slice(2)),n),o=i.runs.reduce((a,u)=>{var l;return a+u.text.length*2+(((l=u.charBoxes)==null?void 0:l.length)||0)*40},128);return await this.cache.stage(e,i,o),i}async restoreUnit(t){var e,r;if(this.done.has(t))return!0;let n=await this.cache.get("unit/"+t);return!n||!this.validUnitShards(t,n)?!1:(this.replaceGroup(t,n),(r=(e=this.adapter).restoreUnit)==null||r.call(e,t,n),this.done.add(t),this.tocVersion++,this.changed(),!0)}async build(t,n){let e=performance.now(),r=this.cache.enabled;for(let i=0;i<this.groups.length;i++)if(ee(t),!(this.done.has(i)||r&&await this.restoreUnit(i)))for await(let{part:o}of this.scan(i,t)){let a=0,u=o.text.blocks;for(let h=0;h<u.length;h++)a+=u[h].text.length;let l=(a+("html"in o.content?o.content.html.length:0))*2+256;K(l<=this.reader.budgets.indexBuildBytes,"建索引工作集超过预算"),performance.now()-e>16&&(n==null||n(),await new Promise(h=>setTimeout(h,0)),e=performance.now())}r&&await this.cache.set("index",this.groups),n==null||n()}async*texts(t,n){if(this.done.has(t)||this.cache.enabled&&await this.restoreUnit(t))for(let e of this.groups[t])yield await this.text(e.id,n);else for await(let{part:e}of this.scan(t,n))yield e.text}flushCache(){return this.cache.flush()}metrics(){var n,e;let t=this.reader;return{inFlightBytes:t.inFlight,pdfHeapBytes:((e=(n=this.adapter).heapBytes)==null?void 0:e.call(n))||0,reads:t.reads,bytes:t.readBytes,merged:t.merged,peakInFlight:t.peakInFlight,shardCacheBytes:this.content.bytes,resourceCacheBytes:this.resources.bytes,ranges:t.log.slice()}}close(){var t,n,e,r,i;this.closed||(this.closed=!0,(e=(t=this.cursor)==null?void 0:(n=t.iterator).return)==null||e.call(n),this.cursor=void 0,(i=(r=this.adapter).close)==null||i.call(r))}};var de=Uint8Array,Ee=Uint16Array,ar=Int32Array,dn=new de([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),pn=new de([0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),cr=new de([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),gn=function(s,t){for(var n=new Ee(31),e=0;e<31;++e)n[e]=t+=1<<s[e-1];for(var r=new ar(n[30]),e=1;e<30;++e)for(var i=n[e];i<n[e+1];++i)r[i]=i-n[e]<<5|e;return{b:n,r}},mn=gn(dn,2),yn=mn.b,fr=mn.r;yn[28]=258,fr[258]=28;var vn=gn(pn,0),lr=vn.b,Jr=vn.r,Mt=new Ee(32768);for(re=0;re<32768;++re)Ue=(re&43690)>>1|(re&21845)<<1,Ue=(Ue&52428)>>2|(Ue&13107)<<2,Ue=(Ue&61680)>>4|(Ue&3855)<<4,Mt[re]=((Ue&65280)>>8|(Ue&255)<<8)>>1;var Ue,re,Ke=(function(s,t,n){for(var e=s.length,r=0,i=new Ee(t);r<e;++r)s[r]&&++i[s[r]-1];var o=new Ee(t);for(r=1;r<t;++r)o[r]=o[r-1]+i[r-1]<<1;var a;if(n){a=new Ee(1<<t);var u=15-t;for(r=0;r<e;++r)if(s[r])for(var l=r<<4|s[r],h=t-s[r],c=o[s[r]-1]++<<h,f=c|(1<<h)-1;c<=f;++c)a[Mt[c]>>u]=l}else for(a=new Ee(e),r=0;r<e;++r)s[r]&&(a[r]=Mt[o[s[r]-1]++]>>15-s[r]);return a}),Xe=new de(288);for(re=0;re<144;++re)Xe[re]=8;var re;for(re=144;re<256;++re)Xe[re]=9;var re;for(re=256;re<280;++re)Xe[re]=7;var re;for(re=280;re<288;++re)Xe[re]=8;var re,bn=new de(32);for(re=0;re<32;++re)bn[re]=5;var re;var hr=Ke(Xe,9,1);var ur=Ke(bn,5,1),Bt=function(s){for(var t=s[0],n=1;n<s.length;++n)s[n]>t&&(t=s[n]);return t},ke=function(s,t,n){var e=t/8|0;return(s[e]|s[e+1]<<8)>>(t&7)&n},It=function(s,t){var n=t/8|0;return(s[n]|s[n+1]<<8|s[n+2]<<16)>>(t&7)},dr=function(s){return(s+7)/8|0},ct=function(s,t,n){return(t==null||t<0)&&(t=0),(n==null||n>s.length)&&(n=s.length),new de(s.subarray(t,n))};var pr=["unexpected EOF","invalid block type","invalid length/literal","invalid distance","stream finished","no stream handler",,"no callback","invalid UTF-8 data","extra field too long","date not in range 1980-2099","filename too long","stream finishing","invalid zip data"],Se=function(s,t,n){var e=new Error(t||pr[s]);if(e.code=s,Error.captureStackTrace&&Error.captureStackTrace(e,Se),!n)throw e;return e},gr=function(s,t,n,e){var r=s.length,i=e?e.length:0;if(!r||t.f&&!t.l)return n||new de(0);var o=!n,a=o||t.i!=2,u=t.i;o&&(n=new de(r*3));var l=function(j){var V=n.length;if(j>V){var G=new de(Math.max(V*2,j));G.set(n),n=G}},h=t.f||0,c=t.p||0,f=t.b||0,p=t.l,d=t.d,w=t.m,m=t.n,T=r*8;do{if(!p){h=ke(s,c,1);var y=ke(s,c+1,3);if(c+=3,y)if(y==1)p=hr,d=ur,w=9,m=5;else if(y==2){var b=ke(s,c,31)+257,z=ke(s,c+10,15)+4,F=b+ke(s,c+5,31)+1;c+=14;for(var N=new de(F),$=new de(19),O=0;O<z;++O)$[cr[O]]=ke(s,c+O*3,7);c+=z*3;for(var R=Bt($),X=(1<<R)-1,Z=Ke($,R,1),O=0;O<F;){var q=Z[ke(s,c,X)];c+=q&15;var g=q>>4;if(g<16)N[O++]=g;else{var J=0,W=0;for(g==16?(W=3+ke(s,c,3),c+=2,J=N[O-1]):g==17?(W=3+ke(s,c,7),c+=3):g==18&&(W=11+ke(s,c,127),c+=7);W--;)N[O++]=J}}var fe=N.subarray(0,b),oe=N.subarray(b);w=Bt(fe),m=Bt(oe),p=Ke(fe,w,1),d=Ke(oe,m,1)}else Se(1);else{var g=dr(c)+4,S=s[g-4]|s[g-3]<<8,x=g+S;if(x>r){u&&Se(0);break}a&&l(f+S),n.set(s.subarray(g,x),f),t.b=f+=S,t.p=c=x*8,t.f=h;continue}if(c>T){u&&Se(0);break}}a&&l(f+131072);for(var B=(1<<w)-1,k=(1<<m)-1,U=c;;U=c){var J=p[It(s,c)&B],v=J>>4;if(c+=J&15,c>T){u&&Se(0);break}if(J||Se(2),v<256)n[f++]=v;else if(v==256){U=c,p=null;break}else{var A=v-254;if(v>264){var O=v-257,P=dn[O];A=ke(s,c,(1<<P)-1)+yn[O],c+=P}var D=d[It(s,c)&k],L=D>>4;D||Se(3),c+=D&15;var oe=lr[L];if(L>3){var P=pn[L];oe+=It(s,c)&(1<<P)-1,c+=P}if(c>T){u&&Se(0);break}a&&l(f+131072);var H=f+A;if(f<oe){var Q=i-oe,M=Math.min(oe,H);for(Q+f<0&&Se(3);f<M;++f)n[f]=e[Q+f]}for(;f<H;++f)n[f]=n[f-oe]}}t.l=p,t.p=U,t.b=f,t.f=h,p&&(h=1,t.m=w,t.d=d,t.n=m)}while(!h);return f!=n.length&&o?ct(n,0,f):n.subarray(0,f)};var mr=new de(0);var wn=(function(){function s(t,n){typeof t=="function"&&(n=t,t={}),this.ondata=n;var e=t&&t.dictionary&&t.dictionary.subarray(-32768);this.s={i:0,b:e?e.length:0},this.o=new de(32768),this.p=new de(0),e&&this.o.set(e)}return s.prototype.e=function(t){if(this.ondata||Se(5),this.d&&Se(4),!this.p.length)this.p=t;else if(t.length){var n=new de(this.p.length+t.length);n.set(this.p),n.set(t,this.p.length),this.p=n}},s.prototype.c=function(t){this.s.i=+(this.d=t||!1);var n=this.s.b,e=gr(this.p,this.s,this.o);this.ondata(ct(e,n,this.s.b),this.d),this.o=ct(e,this.s.b-32768),this.s.b=this.o.length,this.p=ct(this.p,this.s.p/8|0),this.s.p&=7},s.prototype.push=function(t,n){this.e(t),this.c(n)},s})();var yr=typeof TextDecoder<"u"&&new TextDecoder,vr=0;try{yr.decode(mr,{stream:!0}),vr=1}catch{}function br(s=et.inflateWindowBytes){let t=Math.max(1,Math.min(4096,Math.floor(s/1032))),n=new Uint8Array(0),e=0,r=new Uint8Array(0),i=!1,o=!1,a=new wn((u,l)=>{r=u,o=l});return{write(u){C(e===n.length&&!i,"解压输入未消费"),n=u,e=0},pull(u){for(K(u>0,"解压窗口不足");!r.length&&!o&&(e<n.length||i);){let h=Math.min(n.length,e+t);a.push(n.subarray(e,h),i&&h===n.length),e=h}let l=r.subarray(0,u);return r=r.subarray(l.length),l},finish(){i=!0},get ended(){return o&&!r.length},dispose(){n=r=new Uint8Array(0)}}}function wr(s,t){let n=new Uint8Array(t),e=s.length,r=0;for(let i=0;i<e;){let o=s[i++];if(o>=1&&o<=8){C(i+o<=e,"PalmDOC 字面量不完整"),K(r+o<=t,"PalmDOC 记录超过预算");for(let a=i+o;i<a;)n[r++]=s[i++]}else if(o<128)K(r<t,"PalmDOC 记录超过预算"),n[r++]=o;else if(o>=192)K(r+2<=t,"PalmDOC 记录超过预算"),n[r++]=32,n[r++]=o^128;else{C(i<e,"PalmDOC 引用不完整");let a=o<<8|s[i++],u=a>>3&2047,l=(a&7)+3;C(u>0&&u<=r,"PalmDOC 引用无效"),K(r+l<=t,"PalmDOC 记录超过预算");for(let h=0;h<l;h++)n[r]=n[r-u],r++}}return r===t?n:n.slice(0,r)}function xr({huff:s,cdic:t}){let n=ie(s),e=n.getUint32(8),r=n.getUint32(12);C(te.decode(s.subarray(0,4))==="HUFF"&&e+1024<=s.length&&r+256<=s.length,"HUFF 码表无效");let i=new Uint32Array(256);for(let l=0;l<256;l++)i[l]=n.getUint32(e+l*4);let o=new Uint32Array(32),a=new Uint32Array(32);for(let l=0;l<32;l++)o[l]=n.getUint32(r+l*8),a[l]=n.getUint32(r+l*8+4);let u=[];for(let l of t){let h=ie(l),c=h.getUint32(4),f=h.getUint32(12);C(te.decode(l.subarray(0,4))==="CDIC"&&f<=20,"CDIC 码表无效");let p=Math.min(2**f,h.getUint32(8)-u.length);K(u.length+p<=1048576,"CDIC 词典过大");for(let d=0;d<p;d++){let w=c+h.getUint16(c+d*2),m=h.getUint16(w);C(w+2+(m&32767)<=l.length,"CDIC 项不完整"),u.push({literal:!!(m&32768),data:l.subarray(w+2,w+2+(m&32767))})}}return{decode(l,h){let c=new Uint8Array(h),f=0,p=0,d=h*16+128;function w(m,T){K(T<48,"HUFF 递归过深");let y=m.length*8,g=m.length;for(let S=0;S<y;){K(++p<d,"HUFF 展开次数超限");let x=S>>>3,b=S&7,z=m[x]||0,F=x+1<g?m[x+1]:0,N=x+2<g?m[x+2]:0,$=x+3<g?m[x+3]:0,O=x+4<g?m[x+4]:0,R=((z<<24|F<<16|N<<8|$)<<b|(b?O>>>8-b:0))>>>0,X=i[R>>>24],Z=X&31,q=X>>>8;if(C(Z>0,"HUFF 码长无效"),!(X&128)){for(;Z<=32&&R>>>32-Z<o[Z-1];)Z++;C(Z<=32,"HUFF 无匹配码字"),q=a[Z-1]}if(S+=Z,S>y)break;let J=u[q-(R>>>32-Z)];if(C(J,"HUFF 词典引用无效"),J.literal){let W=J.data.length;K(f+W<=h,"HUFF 记录过大"),c.set(J.data,f),f+=W}else w(J.data,T+1)}}return w(l,0),f===h?c:c.slice(0,f)}}}var xn={createRawInflate:br,decompressPalmDoc:wr,createHuffCdicDecoder:xr};function kn(s,t){if(/^[a-z][a-z0-9+.-]*:|^[/\\\\]|[\\\\\\u0000-\\u001f]/i.test(t))return;let n=s.split("/");n.pop();for(let e of t.split("/"))if(!(!e||e==="."))if(e===".."){if(!n.length)return;n.pop()}else n.push(e);return n.join("/")}function be(s,t){let n=t.indexOf("#");try{let e=decodeURIComponent(n<0?t:t.slice(0,n)),r=e?kn(s,e):s;if(r)return{kind:"entry",href:r,...n<0?{}:{fragment:decodeURIComponent(t.slice(n+1))}}}catch{}}var kr="ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";function Je(s,t){let n=s.getUint32(t+4,!0);return K(n===0,"ZIP64 条目超过 4 GiB"),s.getUint32(t,!0)}var xe=new Uint32Array(256),Sn=new Uint32Array(256),An=new Uint32Array(256),Un=new Uint32Array(256),Bn=new Uint32Array(256),In=new Uint32Array(256),Mn=new Uint32Array(256),Tn=new Uint32Array(256);for(let s=0;s<256;s++){let t=s;for(let n=0;n<8;n++)t=t>>>1^(t&1?3988292384:0);xe[s]=t>>>0}for(let s=0;s<256;s++){let t=xe[s]>>>8^xe[xe[s]&255],n=t>>>8^xe[t&255],e=n>>>8^xe[n&255],r=e>>>8^xe[e&255],i=r>>>8^xe[r&255],o=i>>>8^xe[i&255],a=o>>>8^xe[o&255];Sn[s]=t>>>0,An[s]=n>>>0,Un[s]=e>>>0,Bn[s]=r>>>0,In[s]=i>>>0,Mn[s]=o>>>0,Tn[s]=a>>>0}function Sr(s,t){let n=s|0,e=t.length,r=0,i=e-7;for(;r<i;){let o=n^(t[r]|t[r+1]<<8|t[r+2]<<16|t[r+3]<<24);n=Tn[o&255]^Mn[o>>>8&255]^In[o>>>16&255]^Bn[o>>>24]^Un[t[r+4]]^An[t[r+5]]^Sn[t[r+6]]^xe[t[r+7]],r+=8}for(;r<e;)n=n>>>8^xe[(n^t[r++])&255];return n}var ft=class{constructor(t,n){this.reader=t;this.codecs=n;this.entries=new Map}async init(t){let n=this.reader;C(n.size>=22,"ZIP 文件尾缺失");let e=await n.read(n.size-22,22,t),r=ie(e),i=0;if(r.getUint32(0,!0)!==101010256||r.getUint16(20,!0)!==0){let h=Math.min(n.size,65557);for(e=await n.read(n.size-h,h,t),r=ie(e),i=h-22;i>=0&&!(r.getUint32(i,!0)===101010256&&i+22+r.getUint16(i+20,!0)===h);i--);C(i>=0,"ZIP 中央目录缺失")}let o=r.getUint16(i+10,!0),a=r.getUint32(i+12,!0),u=r.getUint32(i+16,!0);if(C(r.getUint16(i+4,!0)===0&&r.getUint16(i+6,!0)===0,"不支持多卷 ZIP"),o===65535||a===4294967295||u===4294967295){let h=ie(await n.read(n.size-e.length+i-20,20,t));C(h.getUint32(0,!0)===117853008,"ZIP64 定位器无效");let c=ie(await n.read(Je(h,8),56,t));C(c.getUint32(0,!0)===101075792,"ZIP64 目录无效"),o=Je(c,32),a=Je(c,40),u=Je(c,48)}K(o<=2e4&&a<=16*ce,"ZIP 目录超过预算");let l=await n.read(u,a,t);r=ie(l),i=0;for(let h=0;h<o;h++){C(i+46<=a&&r.getUint32(i,!0)===33639248,"ZIP 条目头无效");let c=r.getUint16(i+8,!0),f=r.getUint16(i+28,!0),p=i+46+f,d=p+r.getUint16(i+30,!0),w=d+r.getUint16(i+32,!0);C(w<=a,"ZIP 条目不完整");let m=l.subarray(i+46,p),T=te.decode(m);!(c&2048)&&T.includes("�")&&(T=Array.from(m,g=>g<128?String.fromCharCode(g):kr[g-128]).join(""));let y={name:T,size:r.getUint32(i+24,!0),compressed:r.getUint32(i+20,!0),offset:r.getUint32(i+42,!0),method:r.getUint16(i+10,!0),flags:c,crc:r.getUint32(i+16,!0)};for(let g=p;g+4<=d;){let S=r.getUint16(g,!0),x=r.getUint16(g+2,!0);if(g+=4,C(g+x<=d,"ZIP 扩展字段不完整"),S===1){let b=g;for(let z of["size","compressed","offset"])y[z]===4294967295&&(C(b+8<=g+x,"ZIP64 尺寸缺失"),y[z]=Je(r,b),b+=8)}else S===28789&&x>=5&&(y.name=te.decode(l.subarray(g+5,g+x)));g+=x}kn("",y.name)===y.name&&this.entries.set(y.name,y),i=w}return this}async*stream(t,n){let e=this.entries.get(t);if(C(e,"ZIP 缺少条目 "+t),e.flags&1)throw new Y("drm","ZIP 条目已加密");C(e.method===0||e.method===8,"不支持的 ZIP 压缩方式"),K(e.size<=192*ce&&e.size<=Math.max(ce,e.compressed*1100),"ZIP 条目解压超限");let r=ie(await this.reader.read(e.offset,30,n));C(r.getUint32(0,!0)===67324752,"ZIP 本地文件头无效");let i=e.offset+30+r.getUint16(26,!0)+r.getUint16(28,!0),o=i+e.compressed,a=this.reader.budgets.inflateWindowBytes,u=Math.min(32*ye,a);K(u>=1,"解压窗口不足");let l=e.method===8?this.codecs.createRawInflate(a):void 0,h=0,c=-1,f=p=>(ee(n),h+=p.length,C(h<=e.size,"ZIP 声明尺寸错误"),c=Sr(c,p),p);try{for(;i<o;){ee(n);let p=await this.reader.read(i,Math.min(u,o-i),n);if(i+=p.length,!l){yield f(p);continue}l.write(p);for(let d=l.pull(u);d.length;d=l.pull(u))yield f(d)}if(l)for(l.finish();!l.ended;){let p=l.pull(u);p.length?yield f(p):C(l.ended,"ZIP 数据流不完整")}C(h===e.size&&~c>>>0===e.crc,"ZIP 条目校验失败")}finally{l==null||l.dispose()}}async bytes(t,n,e){let r=this.entries.get(t);C(r,"找不到书内资源 "+t),K(r.size<=n&&r.compressed<=n,"条目超过读取预算 "+t);let i,o=0;for await(let a of this.stream(t,e))i??=new Uint8Array(r.size),i.set(a,o),o+=a.length;return i??new Uint8Array}};var lt=class{constructor(t){this.reader=t;this.offsets=[]}async init(t){let n=await this.reader.read(0,78,t);C(te.decode(n.subarray(60,68))==="BOOKMOBI","PDB 类型错误");let e=ie(n).getUint16(76),r=ie(await this.reader.read(78,e*8,t));C(e>1,"MOBI 缺少记录");for(let i=0;i<e;i++){let o=r.getUint32(i*8);C(o>=78+e*8&&o<=this.reader.size&&(!i||o>=this.offsets[i-1]),"PDB 记录范围不正确"),this.offsets.push(o)}return this.offsets.push(this.reader.size),this}record(t,n,e,r){C(Number.isInteger(t)&&t>=0&&t+1<this.offsets.length,"PDB 记录号无效");let i=this.offsets[t],o=this.offsets[t+1]-i;if(K(o<=n,"PDB 记录超出预算"),r===void 0)return this.reader.read(i,o,e);let a=this.offsets[r+1]??i;return this.reader.read(i,o,e,Math.min(64*ye,a-i))}};async function ht(s,t){let n=await s(t),e=ie(n),r=e.getUint32(4),i=e.getUint32(24);C(te.decode(n.subarray(0,4))==="INDX"&&te.decode(n.subarray(r,r+4))==="TAGX","KF8 索引头错误");let o=r+e.getUint32(r+4),a=e.getUint32(r+8);C(o<=n.length&&a<=64,"KF8 标签表错误");let u=[];for(let d=0;d<i;d++){let w=await s(t+d+1),m=ie(w),T=m.getUint32(20),y=m.getUint32(24);K(y+u.length<=1e5,"KF8 索引项过多");for(let g=0;g<y;g++){let N=function(){let R=0;for(let X=0;X<5;X++){C(z<w.length,"KF8 整数不完整");let Z=w[z++];if(R=R*128+(Z&127),Z&128)return R}throw new Error("KF8 整数溢出")};var p=N;let S=m.getUint16(T+4+g*2),x=te.decode(w.subarray(S+1,S+1+w[S])),b=S+1+w[S],z=b+a,F=0,$=[];for(let R=r+12;R+4<=o;R+=4){let[X,Z,q,J]=n.subarray(R,R+4);if(J){F++;continue}if(!q)continue;let W=w[b+F]&q,fe=q&-q,oe=W===q&&q!==fe;$.push({id:X,count:oe?0:W/fe*Z,bytes:oe?N():0})}let O=Object.create(null);for(let R of $){let X=[],Z=z+R.bytes;for(let q=0;q<R.count||z<Z;q++)X.push(N());O[R.id]=X}u.push({name:x,tags:O})}}let l=new Map,h=e.getUint32(28)===1252?"windows-1252":"utf-8",c=new TextDecoder(h),f=e.getUint32(52);K(f<=256,"CNCX 字符串表过大");for(let d=0;d<f;d++){let w=await s(t+i+1+d);for(let m=0;m<w.length;){let T=d*65536+m,y=0,g=!1;for(let S=0;S<5&&m<w.length;S++){let x=w[m++];if(y=y*128+(x&127),x&128){g=!0;break}}if(!g&&!y&&m===w.length)break;C(g&&m+y<=w.length,"CNCX 字符串不完整"),l.set(T,c.decode(w.subarray(m,m+y))),m+=y}}return{rows:u,labels:l}}var ut=s=>s.replace(/&(#x[\\da-f]+|#\\d+|amp|lt|gt|quot|apos|nbsp);/gi,(t,n)=>{if(n[0]==="#"){let e=n[1].toLowerCase()==="x"?parseInt(n.slice(2),16):Number(n.slice(1));return e>0&&e<=1114111&&!(e>=55296&&e<=57343)?String.fromCodePoint(e):"�"}return{amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "}[n]||t}),Ar=new Set("img image br hr meta link input area col source wbr mbp:pagebreak".split(" ")),Be=class{constructor(t=0,n=i=>le.encode(i).length,e=!0,r=!1){this.offset=t;this.byteLength=n;this.htmlVoids=e;this.captureRawText=r;this.rest=""}*write(t,n=!1){this.rest+=t;let e=0;for(;e<this.rest.length;){let r=this.rest,i=e,o,a="text",u=!1,l="",h=!1,c=Object.create(null);if(r[i]!=="<"){let d=r.indexOf("<",i);if(o=d<0?r.length:d,o-i>2048){o=i+2048,r.charCodeAt(o-1)>=55296&&r.charCodeAt(o-1)<=56319&&o--;let w=r.lastIndexOf("&",o-1);if(w>i&&o-w<16){let m=r.indexOf(";",w);(m>=o||m<0&&!n&&d<0)&&(o=w)}}else if(!n&&d<0)break}else if(r.startsWith("<!--",i)||r.startsWith("<![CDATA[",i)){let d=r.startsWith("<!--",i),w=d?"-->":"]]>",m=r.indexOf(w,i+4);if(m<0&&!n)break;o=m<0?r.length:m+3,u=d}else{let d="",w=i+1;for(;w<r.length;w++){let y=r[w];if(d)y===d&&(d="");else if(y==='"'||y==="'")d=y;else if(y===">")break}if(w===r.length&&!n)break;o=Math.min(w+1,r.length);let m=r.slice(i+1,w),T=/^(\\/?)\\s*([a-zA-Z][\\w:.-]*)/.exec(m);if(T){l=T[2].toLowerCase(),a=T[1]?"end":"start",h=/\\/\\s*$/.test(m)||this.htmlVoids&&Ar.has(l);let y=/([^\\s=/>]+)(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+)))?/g;y.lastIndex=T[0].length;let g;for(;g=y.exec(m);)c[g[1].toLowerCase()]=ut(g[2]??g[3]??g[4]??"")}else u=/^[!?]/.test(m)}let f=r.slice(i,o),p=this.offset;this.offset+=this.byteLength(f),e=o,u||(yield{kind:a,name:l,attrs:c,value:a==="text"?f.startsWith("<![CDATA[")?f.slice(9,-3):ut(f):"",rawText:this.captureRawText&&a==="text"?f:void 0,offset:p,end:this.offset,empty:h})}this.rest=this.rest.slice(e),K(this.rest.length<=256*1024,"标记长度超过预算")}};function Tt(s){let t={name:"",attrs:{},children:[],value:""},n=[t];for(let e of new Be(0,void 0,!1).write(s,!0)){let r=n[n.length-1];if(e.kind==="text")r.value+=e.value;else if(e.kind==="start"){let i={name:e.name.split(":").pop(),attrs:e.attrs,children:[],value:""};r.children.push(i),e.empty||n.push(i),K(n.length<=128,"XML 嵌套过深")}else{let i=e.name.split(":").pop();for(let o=n.length-1;o>0;o--)if(n[o].name===i){n.length=o;break}}}return t}function se(s,t){let n=[];function e(r){r.name===t&&n.push(r),r.children.forEach(e)}return e(s),n}var Ae=s=>s?(s.value+s.children.map(Ae).join("")).trim():"";function Pt(s){return(s==null?void 0:s.kind)==="start"&&s.name==="p"&&!s.empty&&Object.keys(s.attrs).every(t=>t==="class")}function Pn(s,t,n,e){var h;let r=((h=n[0])==null?void 0:h.kind)==="text"&&/^[\\t\\n\\r ]*$/.test(n[0].value)?1:0,i=n[r],o=n[r+1],a=n[r+2],u=n[r+3];if(!Pt(i)||i.attrs.class!==s.attrs.class||(o==null?void 0:o.kind)!=="start"||o.name!=="a"||o.empty||Object.keys(o.attrs).length!==1||!/^p\\d+$/.test(o.attrs.id)||e.has(o.attrs.id)||(a==null?void 0:a.kind)!=="end"||a.name!=="a"||(u==null?void 0:u.kind)!=="text")return;let l=t.trim();if(!(l.length<40)&&(/[a-zA-Z,-]$/.test(l)&&/^[a-z]/.test(u.value)||/\\b(?:of|and)$/i.test(l)&&/^[A-Z]/.test(u.value)))return{paragraph:i,skip:r+1,space:!/[-\\s]$/.test(t)}}var Cn=new Set("p h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd table thead tbody tfoot tr th td pre figure figcaption hr aside div section".split(" ")),Ur=new Set("a em strong i b u s sub sup small code br ruby rt rp img span col colgroup".split(" ")),zn=new Set("svg g path rect circle ellipse line polyline polygon text tspan image math mrow mi mn mo mtext msqrt mfrac msup msub msubsup mtable mtr mtd munderover mover munder".split(" ")),On=new Set("head script style iframe frame object embed form input button textarea select audio video foreignobject template noscript".split(" ")),Br=/^(?:position|(?:min-|max-)?(?:width|height)|top|right|bottom|left|display|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|color|background(?:-color|-image|-size|-position|-repeat)?|font(?:-family|-size|-weight|-style)?|src|line-height|letter-spacing|text-align|text-indent|white-space|writing-mode|direction|vertical-align|transform(?:-origin)?|opacity|overflow|z-index|border(?:-[a-z]+)?)$/;function Rn(s,t,n,e){let r=[];for(let i of s.replace(/\\/\\*[\\s\\S]*?\\*\\//g,"").matchAll(/([^{}]+)\\{([^{}]*)\\}/g)){let o=i[1].trim();if(o!=="@font-face"&&!/^[\\w.#,\\s>:+*~-]+$/.test(o))continue;let a=[];for(let u of i[2].split(";")){let l=u.indexOf(":"),h=u.slice(0,l).trim().toLowerCase(),c=u.slice(l+1).trim();if(!Br.test(h)||/[\\\\@<>{}\\u0000-\\u001f]|(?:expression|image-set|var|attr|image|paint)\\s*\\(/i.test(c))continue;let f=!0;c=c.replace(/url\\(\\s*(['"]?)([^()'"]+)\\1\\s*\\)/gi,(p,d,w)=>{let m=be(t,w.trim()),T=m&&n(m.href);return T?(e.set(T.id,T),'url("hb-res://'+encodeURIComponent(T.id)+'")'):(f=!1,"")}),f&&!/url\\s*\\(/i.test(c.replace(/url\\("hb-res:\\/\\/[^"]+"\\)/g,""))&&a.push(h+":"+c)}a.length&&r.push(o+"{"+a.join(";")+"}")}return r.join(\`
\`)}function En(s,t,n,e){let r=s.rawText,i=r.startsWith("<![CDATA["),o=i?r.slice(9,-3):r,a=s.offset+(i?9:0),u=-1,l=0;for(let c=0;c<o.length&&a<n;){let f=o.codePointAt(c),p=!i&&f===38&&/^&(?:#\\d+|#x[\\da-f]+|amp|lt|gt|quot|apos|nbsp);/i.exec(o.slice(c,c+32)),d=p?p[0].length:f>65535?2:1;a>=t&&(u===-1&&(u=c),l=c+d),a+=p||e?d:f<128?1:f<2048?2:f<65536?3:4,c+=d}let h=u<0?"":o.slice(u,l);return i?h:ut(h)}async function*dt(s){let{unit:t,base:n,resource:e,fixed:r}=s,i=s.textWindow,o=new TextDecoder(s.encoding||"utf-8",{ignoreBOM:!0}),a=s.start??ne(t.start),u=new Be(a,s.byteLength,!0,!!i),l=B=>t.start.kind==="entry"?{kind:"entry",href:t.start.href,offset:B}:{kind:"text",offset:B},h=[],c=[],f="",p=a,d=a,w=0,m=!1,T=!1,y=[],g=new Map,S=Object.create(null),x=[],b=!1,z=s.lang,F=s.dir,N=(B,k)=>" "+B+'="'+Ie(k)+'"';function $(){let B=f+h.slice().reverse().map(A=>"</"+A.name+">").join(""),k=r?{kind:"fixed-html",html:B,css:r.styles.map(A=>Rn(A.css,A.base,e,g)).join(\`
\`),viewport:{width:r.width,height:r.height},resources:Array.from(g.values()),diagnostics:x}:{kind:"flow",span:{start:l(p),end:l(d)},html:B,lang:z,dir:F,resources:Array.from(g.values()),diagnostics:x},U={start:l(p),end:l(d),content:k,text:{blocks:y.filter(A=>A.text.trim()),...b&&y[0].text.trim()&&{continued:!0}},anchors:S},v=y[y.length-1];b=!1,y=[],g=new Map,S=Object.create(null),x=[];for(let A of h)!r&&A.name==="p"&&!A.open.includes(" data-hb-continued")&&(A.open=A.open.replace("<p",'<p data-hb-continued=""')),A.open=A.open.replace(/ data-hb-id="[^"]*"/,""),A.block!==void 0&&(A.continued||=A.name==="p"&&(v==null?void 0:v.offset)===A.block&&!!v.text.trim(),A.block=d,A.open=A.open.replace(/data-hb-o="\\d+"/,'data-hb-o="'+d+'"'));return f=h.map(A=>A.open).join(""),w=0,p=d,m=!1,T=!0,U}let O;function*R(B,k=!1){var L,H,Q;if(c.length){if(s.epubChapters&&c.length===1&&c[0]==="head"&&B.name==="meta"&&B.attrs.name==="generator"&&/^pdftohtml\\b/i.test(B.attrs.content)&&!O){O=new Set;for(let{start:M}of s.epubChapters)M.kind==="entry"&&M.href===n&&M.fragment&&O.add(M.fragment)}B.kind==="end"&&B.name===c[c.length-1]?c.pop():B.kind==="start"&&On.has(B.name)&&!B.empty&&c.push(B.name),K(c.length<128,"HTML 嵌套过深"),d=B.end;return}if(B.kind==="start"&&On.has(B.name)){B.empty||c.push(B.name),d=B.end;return}if(!r&&m&&(w>=12e3||f.length>=48e3||B.name==="mbp:pagebreak")&&(d=B.offset,yield $()),d=B.end,B.kind==="text"){if(!B.value)return;f+=Ie(B.value),w+=B.value.length,m=!0;let M=h.slice().reverse().find(G=>G.block!==void 0),j=(M==null?void 0:M.block)??p,V=y[y.length-1];!V&&(M!=null&&M.continued)&&(b=!0),(V==null?void 0:V.offset)===j?V.text+=B.value:y.push({offset:j,text:B.value,headingLevel:M&&/^h[1-6]$/.test(M.name)?Number(M.name[1]):void 0});return}B.kind==="start"&&(B.name==="html"||B.name==="body")&&(z=B.attrs.lang||B.attrs["xml:lang"]||z,/^(rtl|ltr)$/.test(B.attrs.dir)&&(F=B.attrs.dir));let U=B.name;if(U==="mbp:pagebreak"&&(U="hr"),U==="a"&&h.some(M=>M.name==="svg")&&(U="g"),!Cn.has(U)&&!Ur.has(U)&&!zn.has(U)&&!(U==="title"&&h.some(M=>M.name==="svg")))return;if(B.kind==="end"){let M=h.length-1;for(;M>=0&&h[M].name!==U;)M--;if(M>=0)for(;h.length>M;)f+="</"+h.pop().name+">";return}let v=B.attrs,A=[],P=Cn.has(U)||k?B.offset:void 0;if(k&&y.push({offset:B.offset,text:"",continued:!0}),P!==void 0&&A.push(N("data-hb-o",String(P))),v.id||v.name&&U==="a"){let M=v.id||v.name;S[M]=B.offset,A.push(N("data-hb-id",M))}for(let M of["lang","dir","alt","colspan","rowspan"])v[M]&&A.push(N(M,v[M]));if(U==="img"||U==="image"||U==="svg")for(let M of["aria-label","title"])v[M]&&A.push(N(M,v[M]));if(v["xml:lang"]&&!v.lang&&A.push(N("lang",v["xml:lang"])),/^(center|right)$/.test(v.align||"")&&A.push(N("data-hb-align",v.align)),/^(footnote|noteref|pagebreak)$/.test(v["epub:type"]||"")&&A.push(N("data-hb-role",v["epub:type"])),B.name==="a"){let M=v.href||v["xlink:href"],j=v.filepos&&/^\\d+$/.test(v.filepos)&&((L=s.link)==null?void 0:L.call(s,"filepos:"+v.filepos));if(j)A.push(N("data-hb-href",j.href));else if(M&&/^(https?:\\/\\/|mailto:)/i.test(M)&&!/[\\u0000-\\u001f]/.test(M))A.push(N("data-hb-ext",M));else if(M){let V=((H=s.link)==null?void 0:H.call(s,M))||be(n,M);V&&A.push(N("data-hb-href",V.href+(V.fragment?"#"+V.fragment:"")))}}if(U==="img"||U==="image"){let M=v.src||v["xlink:href"]||v.href||(v.recindex?"resource-"+Number(v.recindex):""),j=/^kindle:embed:[\\da-v]+/i.exec(M),V=j?"resource-"+parseInt(j[0].slice(13),32):(Q=be(n,M))==null?void 0:Q.href,G=V?e(V):void 0;G?(A.push(N("data-hb-res",G.id)),g.set(G.id,G)):x.push({severity:"warning",code:"missing-image",message:"图片缺失或地址不可用",target:M});for(let[I,E]of[["width","data-hb-w"],["height","data-hb-h"]])/^\\d+$/.test(v[I])&&A.push(N(E,v[I]))}if(zn.has(U))for(let M of["viewbox","d","x","y","x1","x2","y1","y2","cx","cy","r","rx","ry","width","height","points","fill","stroke","stroke-width","transform"])v[M]&&/^[\\w\\s.,#%()+-]+$/.test(v[M])&&!/url/i.test(v[M])&&A.push(N(M==="viewbox"?"viewBox":M,v[M]));if(r&&(v.class&&A.push(N("class",v.class)),v.id&&A.push(N("id",v.id)),v.style)){let M=Rn("x{"+v.style+"}",n,e,g);M&&A.push(N("style",M.slice(2,-1)))}let D="<"+U+A.join("")+">";f+=D,m=!0,B.empty?["img","br","hr","col"].includes(U)||(f+="</"+U+">"):(h.push({name:U,open:D,block:P,continued:k}),K(h.length<=128,"HTML 嵌套过深"))}let X=[],Z;function*q(B){for(B&&X.push(B);X.length&&(!B||X.length>=6);){let k=X.shift();if(k.kind==="end"&&k.name==="p"&&Z){let U=y[y.length-1],v=(U==null?void 0:U.offset)===Z.offset&&Pn(Z,U.text,X,O);if(v){v.space&&(f+=" ",U.text+=" ",w++),X.splice(0,v.skip),Z=void 0,yield*R({...v.paragraph,name:"span"},!0);continue}}k.kind!=="text"&&(Z=!h.length&&!c.length&&/^(en|eng)(?:[-_]|$)/i.test(z||"")&&Pt(k)?k:void 0),yield*R(k)}}let J=!i;function W(){J||!i||(d=i.start,$(),T=!1,J=!0)}function*fe(B){if(!i){O?yield*q(B):yield*R(B);return}if(B.offset<i.start){let k=B.kind==="text"&&B.end>i.start,U=k?{...B,end:i.start,value:En(B,B.offset,i.start,s.encoding==="windows-1252")}:B;for(let v of R(U));if(!k)return}W(),!(B.offset>=i.end)&&(B.kind==="text"&&(B.offset<i.start||B.end>i.end)&&(B={...B,value:En(B,i.start,i.end,s.encoding==="windows-1252")}),yield*R(B))}let oe=!0;e:for await(let B of s.input){ee(s.signal);for(let k of u.write(o.decode(B,{stream:!0})))if(yield*fe(k),i&&k.end>=i.end){oe=!1;break e}r&&K(f.length<=4*1024*1024,"固定版式页面超过预算")}if(oe)for(let B of u.write(o.decode(),!0))yield*fe(B);O&&(yield*q()),W(),i&&(d=i.end),(m||!T)&&(yield $())}function Ir(s,t){let n=new Set("svg g path defs symbol use rect circle ellipse line polyline polygon text tspan title desc lineargradient radialgradient stop clippath".split(" ")),e={lineargradient:"linearGradient",radialgradient:"radialGradient",clippath:"clipPath",viewbox:"viewBox",preserveaspectratio:"preserveAspectRatio",gradientunits:"gradientUnits",gradienttransform:"gradientTransform"},r=new Set("id viewbox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy d points fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin opacity transform preserveaspectratio gradientunits gradienttransform offset stop-color stop-opacity clip-path href xlink:href".split(" ")),i=[],o="",a=0,u=300,l=150,h=!1;for(let c of new Be(0,void 0,!1).write(te.decode(s),!0)){if(a){c.kind==="start"&&!c.empty&&a++,c.kind==="end"&&a--;continue}if(c.kind==="text"){i.length&&(o+=Ie(c.value));continue}if(!n.has(c.name)){c.kind==="start"&&!c.empty&&(a=1);continue}let f=e[c.name]||c.name;if(c.kind==="end"){let p=i.lastIndexOf(f);if(p>=0)for(;i.length>p;)o+="</"+i.pop()+">";continue}if(!h){if(f!=="svg")continue;h=!0;let p=(c.attrs.viewbox||"").split(/[ ,]+/).map(Number);u=parseFloat(c.attrs.width)||p[2]||300,l=parseFloat(c.attrs.height)||p[3]||150,K(u>0&&l>0&&u*l<=t,"SVG 超过解码像素上限")}if(!(!i.length&&f!=="svg")){o+="<"+f+(f==="svg"?' xmlns="http://www.w3.org/2000/svg"':"");for(let[p,d]of Object.entries(c.attrs))!r.has(p)||/[\\\\<>]/.test(d)||(p==="href"||p==="xlink:href")&&!/^#[\\w.-]+$/.test(d)||/url\\s*\\(/i.test(d)&&!/^url\\(#[\\w.-]+\\)$/.test(d)||(o+=" "+(p==="xlink:href"?"href":e[p]||p)+'="'+Ie(d)+'"');o+=">",c.empty?o+="</"+f+">":(i.push(f),K(i.length<128,"SVG 嵌套过深"))}}for(;i.length;)o+="</"+i.pop()+">";return{bytes:le.encode(o),mediaType:"image/svg+xml",width:u,height:l}}function pt(s,t,n){let e=ie(s),r=0,i=0;if(t==="image/svg+xml")return Ir(s,n);if(s.length>=26&&e.getUint16(0)===16973)t="image/bmp",r=e.getInt32(18,!0),i=Math.abs(e.getInt32(22,!0));else if(s.length>=24&&e.getUint32(0)===2303741511)t="image/png",r=e.getUint32(16),i=e.getUint32(20);else if(s.length>=10&&e.getUint16(0)===18249)t="image/gif",r=e.getUint16(6,!0),i=e.getUint16(8,!0);else if(s.length>=4&&e.getUint16(0)===65496){t="image/jpeg";let o=2;for(;o+8<s.length&&s[o]===255;){let a=s[++o];if(o++,a===255||a===216){o--;continue}if(a===218||a===217)break;if(a>=192&&a<=207&&![196,200,204].includes(a)){i=e.getUint16(o+3),r=e.getUint16(o+5);break}let u=e.getUint16(o);if(u<2)break;o+=u}}else if(s.length>=30&&e.getUint32(8)===1464156752){t="image/webp";let o=e.getUint32(12);if(o===1448097880&&(r=1+(e.getUint32(24,!0)&16777215),i=1+(s[27]|s[28]<<8|s[29]<<16)),o===1448097824&&(r=e.getUint16(26,!0)&16383,i=e.getUint16(28,!0)&16383),o===1448097868){let a=e.getUint32(21,!0);r=1+(a&16383),i=1+(a>>>14&16383)}}return t.startsWith("image/")&&t!=="image/svg+xml"&&K(r>0&&i>0&&r*i<=n,"图片尺寸未知或超过解码像素上限"),{bytes:s,mediaType:t,...r?{width:r,height:i}:{}}}function Dn(s,t,n){let e=0;function r(i){let o=[];for(let a of i.children.filter(u=>u.name===(n?"navpoint":"li"))){let u=n?a.children.find(f=>f.name==="content"):a.children.find(f=>f.name==="a"),l=r(n?a:a.children.find(f=>f.name==="ol")||{...a,children:[]}),h=u&&be(t,n?u.attrs.src||"":u.attrs.href||""),c=Ae(n?a.children.find(f=>f.name==="navlabel"):u||a.children.find(f=>f.name==="span"));(h||l.length)&&o.push({id:"nav-"+e++,label:c,target:h||l[0].target,children:l})}return o}return r(s)}async function Nn(s,t,n){var oe,B,k,U,v,A,P,D,L,H,Q,M,j,V,G;let e=async(I,E)=>Tt(te.decode(await s.bytes(I,4*ce,E))),r=await e("META-INF/container.xml",n),i=(oe=se(r,"rootfile")[0])==null?void 0:oe.attrs["full-path"];C(i,"EPUB 缺少包描述");let o=await e(i,n),a=se(o,"metadata")[0]||o,u=I=>se(a,I).map(Ae).filter(Boolean),l=se(a,"meta"),h=I=>Ae(l.find(E=>E.attrs.property===I)),c=((B=se(o,"manifest")[0])==null?void 0:B.children.filter(I=>I.name==="item").map(I=>{var E;return{id:I.attrs.id,path:((E=be(i,I.attrs.href))==null?void 0:E.href)||"",type:I.attrs["media-type"]||"",properties:(I.attrs.properties||"").split(/\\s+/)}}))||[],f=new Map(c.map(I=>[I.id,I])),p=new Map(c.map(I=>[I.path,I])),d=(k=l.find(I=>I.attrs.name==="cover"))==null?void 0:k.attrs.content,w=c.find(I=>I.properties.includes("cover-image"))||f.get(d||""),m=se(a,"identifier"),T=(U=se(o,"package")[0])==null?void 0:U.attrs["unique-identifier"],y=Ae(m.find(I=>I.attrs.id===T)||m[0]),g=new Map;if(s.entries.has("META-INF/encryption.xml"))for(let I of se(await e("META-INF/encryption.xml",n),"encrypteddata")){let E=(v=se(I,"encryptionmethod")[0])==null?void 0:v.attrs.algorithm,_=(A=se(I,"cipherreference")[0])==null?void 0:A.attrs.uri;if(!_||!["http://www.idpf.org/2008/embedding","http://ns.adobe.com/pdf/enc#RC"].includes(E))throw new Y("drm","EPUB 正文已加密");g.set(((P=be("",_))==null?void 0:P.href)||_,E)}let S={...Oe(u("title")[0]||t),authors:u("creator"),subjects:u("subject"),identifiers:m.map(I=>({value:Ae(I),scheme:I.attrs["opf:scheme"]})),language:u("language")[0],publisher:u("publisher")[0],publishedAt:u("date")[0],description:u("description")[0],cover:w==null?void 0:w.path},x=se(o,"spine")[0];C(x,"EPUB 缺少阅读顺序");let b=h("rendition:spread"),z=h("primary-writing-mode")||((D=l.find(I=>I.attrs.name==="primary-writing-mode"))==null?void 0:D.attrs.content)||"",F={...ze,layout:h("rendition:layout")==="pre-paginated"?"fixed":"reflowable",pageProgression:x.attrs["page-progression-direction"]==="rtl"?"rtl":"ltr",writingMode:z.includes("vertical-lr")?"vertical-lr":z.includes("vertical")?"vertical-rl":"horizontal-tb",spread:b==="none"||b==="landscape"||b==="both"?b:"auto"},N=[];for(let I of x.children){let E=f.get(I.attrs.idref);if(!E)continue;let _=(I.attrs.properties||"").split(/\\s+/);N.push({id:"e"+N.length+"@0",start:{kind:"entry",href:E.path,offset:0},size:((L=s.entries.get(E.path))==null?void 0:L.size)||0,linear:I.attrs.linear!=="no",fixed:_.includes("rendition:layout-pre-paginated")||F.layout==="fixed"&&!_.includes("rendition:layout-reflowable"),spread:_.includes("page-spread-left")?"left":_.includes("page-spread-right")?"right":void 0})}C(N.length,"EPUB 阅读顺序为空");let $=[],O=[],R=c.find(I=>I.properties.includes("nav")),X=f.get(x.attrs.toc)||c.find(I=>I.type==="application/x-dtbncx+xml");if(R||X){let I=R||X;if(s.entries.has(I.path)){let E=await e(I.path,n);if(R){let _=se(E,"nav"),ae=(ue,ge)=>(ue.attrs["epub:type"]||"").split(/\\s+/).includes(ge),we=_.find(ue=>ae(ue,"toc"))||_[0],he=we&&se(we,"ol")[0];he&&($=Dn(he,I.path,!1));let pe=_.find(ue=>ae(ue,"page-list"));if(pe)for(let ue of se(pe,"a")){let ge=be(I.path,ue.attrs.href||"");ge&&O.push({label:Ae(ue),target:ge})}}else{let _=se(E,"navmap")[0];_&&($=Dn(_,I.path,!0));for(let ae of se(E,"pagetarget")){let we=be(I.path,((H=se(ae,"content")[0])==null?void 0:H.attrs.src)||"");we&&O.push({label:Ae(se(ae,"navlabel")[0]),target:we})}}}}let Z=h("belongs-to-collection")||((Q=l.find(I=>I.attrs.name==="calibre:series"))==null?void 0:Q.attrs.content);if(Z){let I=h("group-position")||((M=l.find(E=>E.attrs.name==="calibre:series_index"))==null?void 0:M.attrs.content);S={...S,series:{name:Z,position:I&&Number.isFinite(Number(I))?Number(I):void 0}}}if(!S.cover&&N[0].start.kind==="entry"){let I=N[0].start.href,E=(j=p.get(I))!=null&&j.type.startsWith("image/")?I:void 0;if(!E&&s.entries.has(I)){let _=new Be,ae=new TextDecoder,we=0;try{e:for await(let he of s.stream(I,n)){for(let pe of _.write(ae.decode(he,{stream:!0})))if(pe.kind==="start"&&(pe.name==="img"||pe.name==="image")){E=(V=be(I,pe.attrs.src||pe.attrs.href||pe.attrs["xlink:href"]||""))==null?void 0:V.href;break e}if((we+=he.length)>=65536)break}}catch(he){if(!(he instanceof Y)||he.code!=="corrupted"&&he.code!=="budget-exceeded")throw he}}E&&((G=p.get(E))!=null&&G.type.startsWith("image/"))&&(S={...S,cover:E})}let q=[];function J(I,E){for(let _ of I)q.push({title:_.label,depth:E,start:_.target}),J(_.children,E+1)}if(J($,1),!q.length)for(let I of N)I.start.kind==="entry"&&q.push({title:I.start.href.split("/").pop(),depth:1,start:{kind:"entry",href:I.start.href}});let W=I=>{let E=p.get(I);if(E&&s.entries.has(I))return{id:I,mediaType:E.type}};async function fe(I,E){let _=W(I);C(_,"书内资源不存在");let ae=await s.bytes(I,s.reader.budgets.resourceMaxBytes,E),we=g.get(I);if(we){let he=we.includes("idpf"),pe=y.replace(/^urn:uuid:/i,"").replace(/-/g,""),ue=he?new Uint8Array(await crypto.subtle.digest("SHA-1",new TextEncoder().encode(y.replace(/\\s/g,"")))):new Uint8Array((pe.match(/../g)||[]).map(ge=>parseInt(ge,16)));C(ue.length,"EPUB 字体混淆缺少标识符");for(let ge=0;ge<Math.min(ae.length,he?1040:1024);ge++)ae[ge]^=ue[ge%ue.length]}return pt(ae,_.mediaType,s.reader.budgets.resourceMaxPixels)}return{format:"epub",metadata:S,rendition:F,toc:$,chapters:q,printedPages:O,units:N,resource:fe,async*parts(I,E){var ge,Ct,zt,Ot,Rt;ee(E);let _=I.start;C(_.kind==="entry","EPUB 分片无效");let ae=_.href,we=p.get(ae),he={..._,offset:I.size},pe=s.stream(ae,E),ue;if(I.fixed){if(we.type.startsWith("image/")){let me=await fe(ae,E);yield{start:_,end:he,content:{kind:"fixed-page",width:me.width||800,height:me.height||1e3,hasText:!1,image:{id:ae,mediaType:me.mediaType}},text:{blocks:[]}};return}let Et=await s.bytes(ae,4*ce,E),Me=Tt(te.decode(Et)),Dt=((ge=se(Me,"meta").find(me=>me.attrs.name==="viewport"))==null?void 0:ge.attrs.content)||"",Nt=Number((Ct=/width\\s*=\\s*(\\d+)/i.exec(Dt))==null?void 0:Ct[1])||800,jt=Number((zt=/height\\s*=\\s*(\\d+)/i.exec(Dt))==null?void 0:zt[1])||1e3,Lt=se(Me,"style").map(me=>({css:me.value,base:ae}));for(let me of se(Me,"link")){let Te=(Ot=be(ae,me.attrs.href||""))==null?void 0:Ot.href;Te&&me.attrs.rel==="stylesheet"&&s.entries.has(Te)&&Lt.push({css:te.decode(await s.bytes(Te,ce,E)),base:Te})}let Ye=[...se(Me,"img"),...se(Me,"image")],yt=se(Me,"body")[0],[De,qn]=se(Me,"svg");if(Ye.length===1&&yt&&!Ae(yt)&&!se(yt,"a").length&&(!De||!qn&&De.children.length===1&&De.children[0]===Ye[0])){let me=Ye[0].attrs,Te=(Rt=be(ae,me.src||me.href||me["xlink:href"]||""))==null?void 0:Rt.href,Ft=Te&&W(Te);if(Ft){let Ht=({attrs:vt})=>vt.alt||vt["aria-label"]||vt.title;yield{start:_,end:he,content:{kind:"fixed-page",width:Nt,height:jt,hasText:!1,image:{...Ft,alt:Ht(Ye[0])||De&&Ht(De)}},text:{blocks:[]}};return}}ue={width:Nt,height:jt,styles:Lt},pe=(async function*(){yield Et})()}yield*dt({unit:I,base:ae,resource:W,input:pe,fixed:ue,epubChapters:ue?void 0:q,lang:S.language,signal:E})}}}async function jn(s,t,n,e){var W,fe,oe,B;let r=(k,U)=>s.record(k,4*ce,U);function i(k){let U=ie(k);if(C(te.decode(k.subarray(16,20))==="MOBI","MOBI 头无效"),U.getUint16(12)!==0)throw new Y("drm","MOBI 正文已加密");let v=U.getUint32(20),A=j=>j+4<=16+v?U.getUint32(j):4294967295,P=A(28)===65001?"utf-8":"windows-1252",D=j=>new TextDecoder(P).decode(j),L=new Map,H=16+v;if(H+12<=k.length&&te.decode(k.subarray(H,H+4))==="EXTH"){let j=H+12;for(let V=0;V<U.getUint32(H+8);V++){C(j+8<=k.length,"EXTH 字段缺失");let G=U.getUint32(j),I=U.getUint32(j+4);C(I>=8&&j+I<=k.length,"EXTH 长度无效");let E=L.get(G)||[];E.push(k.subarray(j+8,j+I)),L.set(G,E),j+=I}}let Q=j=>(L.get(j)||[]).map(D);return{get:A,encoding:P,text:Q,number:j=>{var G;let V=(G=L.get(j))==null?void 0:G[0];return V&&V.length>=4?ie(V).getUint32(0):void 0},title:Q(503)[0]||D(k.subarray(A(84),A(84)+A(88))),version:A(36),compression:U.getUint16(0),count:U.getUint16(8),size:U.getUint32(4),recordSize:U.getUint16(10)||4096,trailing:v>=228?U.getUint16(242):0}}let o=0,a=i(await r(0,e)),u=a.get(108),l=a.number(121);a.version<8&&l!==void 0&&l!==4294967295&&(o=l,a=i(await r(o,e)));let h=(k,U)=>r(k+o,U),c=a.version>=8;C(a.count>0&&a.recordSize<=65535,"MOBI 文本记录无效");let f=a.compression===17480?await(async()=>{let k=a.get(116);K(k>1&&k<128,"HUFF 码表数无效");let U=await h(a.get(112),e),v=[];for(let A=1;A<k;A++)v.push(await h(a.get(112)+A,e));return t.createHuffCdicDecoder({huff:U,cdic:v})})():void 0;if(![1,2,17480].includes(a.compression))throw new Y("unsupported","MOBI 压缩方式未知");let p=new Map,d=[0];function w(k,U){for(p.set(k,U);p.has(d.length-1);)d.push(d[d.length-1]+p.get(d.length-1))}let m=k=>({kind:"entry",href:"filepos/"+k});function T(k){if(c||k.kind!=="entry"||!/^filepos\\/\\d+$/.test(k.href))return;let U=Number(k.href.slice(8)),v=d.length-1,A,P;if(U>=d[v]){let D=U-d[v];A=v+Math.floor(D/a.recordSize),P=D%a.recordSize,A>=a.count&&(A=a.count-1,P=p.get(A)||0)}else{let D=0,L=v;for(;D+1<L;){let H=D+L>>>1;d[H]<=U?D=H:L=H}A=D,P=U-d[D]}return{kind:"text",offset:(A+1)*4096+P}}let y=new Pe(256*1024),g=-1;async function S(k,U){let v=y.get(String(k));if(v)return v;let A=o+k+1,P=await s.record(A,4*ce,U,k===g?o+a.count:void 0);g=k+1;for(let L=a.trailing>>>1;L;L>>>=1)if(L&1){let H=0;for(let Q=Math.max(0,P.length-4);Q<P.length;Q++)P[Q]&128&&(H=0),H=H*128+(P[Q]&127);C(H>0&&H<=P.length,"MOBI 尾部数据无效"),P=P.subarray(0,P.length-H)}a.trailing&1&&(P=P.subarray(0,P.length-((P[P.length-1]&3)+1)));let D=f?f.decode(P,a.recordSize):a.compression===2?t.decompressPalmDoc(P,a.recordSize):P.slice();return c||w(k,D.length),y.put(String(k),D,D.length),D}let x=[],b=[],z=new Map;if(c&&a.get(252)!==4294967295&&a.get(252)>0){let k=(await ht(A=>h(A,e),a.get(252))).rows,U=a.get(248)!==4294967295?(await ht(A=>h(A,e),a.get(248))).rows:[],v=0;for(let A of k){let[P,D]=A.tags[6],L=A.tags[1][0],H=b.length,Q=U.slice(v,v+L).map(M=>{let j={at:Number(M.name)-P,offset:M.tags[6][0],length:M.tags[6][1],id:M.tags[4][0]};return z.has(j.id)||z.set(j.id,{sectionIndex:H,at:j.at,length:j.length}),j});v+=L,b.push({offset:P,length:D,frags:Q}),x.push({id:"k"+x.length+"@0",start:{kind:"entry",href:"section-"+x.length,offset:0},size:D+Q.reduce((M,j)=>M+j.length,0)})}}else for(let k=0;k<a.count;k++)x.push({id:"m@"+(k+1)*4096,start:{kind:"text",offset:(k+1)*4096},size:a.recordSize});let F=k=>/^resource-\\d+$/.test(k)?{id:k,mediaType:"image/jpeg"}:void 0,N=a.number(201),$=N===void 0?void 0:"resource-"+(N+1);async function O(k,U,v){let A=U.length,P=k;for(;P<k+A;){let D=Math.floor(P/a.recordSize),L=await S(D,v),H=P%a.recordSize,Q=Math.min(L.length-H,k+A-P);C(Q>0,"KF8 正文范围无效"),U.set(L.subarray(H,H+Q),P-k),P+=Q}}let R=[],X=[],Z=new TextDecoder(a.encoding);function q(k,U){let v=z.get(k);if(v)return{kind:"entry",href:"section-"+v.sectionIndex,fragment:"pos-"+k+"-"+U}}function J(k,U){let v=/^pos-(\\d+)-(\\d+)$/.exec(U);if(!v)return;let A=Number(k.slice(8)),P=Number(v[1]),D=z.get(P);if(D&&D.sectionIndex===A)return D.at+Math.min(D.length,Number(v[2]));let L=b[A],H=L==null?void 0:L.frags.find(Q=>Q.id===P);if(H)return H.at+Math.min(H.length,Number(v[2]))}if(a.get(244)>0&&a.get(244)<4294967295){let{rows:k,labels:U}=await ht(A=>h(A,e),a.get(244)),v=new Map;for(let[A,{tags:P}]of k.entries()){let D=c&&P[6]?q(P[6][0],P[6][1]||0):m(((W=P[1])==null?void 0:W[0])||0);if(!D)continue;let L=U.get((fe=P[3])==null?void 0:fe[0])||String(A+1),H=(((oe=P[4])==null?void 0:oe[0])||0)+1,Q={id:"toc-"+A,label:L,target:D,children:[]};v.set(A,Q);let M=v.get((B=P[21])==null?void 0:B[0]);M&&M!==Q?M.children.push(Q):R.push(Q),X.push({title:L,depth:H,start:D})}}return{format:c?"azw3":"mobi",metadata:{...Oe(a.title||n),authors:a.text(100),publisher:a.text(101)[0],description:a.text(103)[0],subjects:a.text(105),language:a.text(524)[0],identifiers:a.text(104).map(k=>({scheme:"ISBN",value:k})),cover:$},rendition:ze,toc:R,chapters:X,units:x,fragmentOffset:J,hrefPoint:T,restoreUnit(k,U){var A;let v=(A=U[0])==null?void 0:A.sourceBytes;!c&&v!==void 0&&w(k,v)},async*parts(k,U){let v=k.start,A=v.kind==="entry"?v.href:"",P,D=ne(v),L=[],H=v.kind==="text"?v.offset/4096-1:-1;if(H>=0){let j=await S(H,U);P={start:D,end:D+j.length};for(let V=H-1;V>=Math.max(0,H-64)&&P.start-D<256*1024;V--){let G=await S(V,U);if(L.unshift(G),D-=G.length,G.includes(60)&&/<(?:body|p|h[1-6]|mbp:pagebreak)\\b/i.test(Z.decode(G)))break}if(L.length&&a.encoding==="utf-8"){let V=L[0],G=0;for(;G<V.length&&(V[G]&192)===128;)G++;D+=G,L[0]=V.subarray(G)}}async function*Q(){if(v.kind!=="entry"){yield*L;for(let E=H;E<a.count;E++)yield await S(E,U);return}let j=b[Number(v.href.slice(8))];K(k.size<32*ce,"KF8 章节过大");let V=new Uint8Array(k.size),G=k.size-j.length,I=0;await O(j.offset,V.subarray(G),U);for(let{at:E,offset:_,length:ae}of j.frags)C(E>=0&&E<=V.length-G,"KF8 片段位置错误"),E>I?V.copyWithin(I,I+G,E+G):E<I&&V.copyWithin(E+G,E,I),I=E+ae,await O(j.offset+j.length+_,V.subarray(E,I),U),G-=ae;yield V}let M=dt({unit:k,input:Q(),start:D,textWindow:P,resource:F,base:A,link:j=>{if(!c&&/^filepos:\\d+$/.test(j))return{kind:"entry",href:"filepos/"+Number(j.slice(8))};let V=/^kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)/i.exec(j);if(V){let G=q(parseInt(V[1],32),parseInt(V[2],32));if((G==null?void 0:G.kind)==="entry")return G}},encoding:a.encoding,byteLength:a.encoding==="windows-1252"?j=>j.length:void 0,signal:U});for await(let j of M)c||(j.sourceBytes=p.get(ne(v)/4096-1)),yield j},async resource(k,U){C(F(k),"MOBI 资源引用无效");let v=await s.record(u+Number(k.slice(9))-1,s.reader.budgets.resourceMaxBytes,U);return pt(v,"image/jpeg",s.reader.budgets.resourceMaxPixels)},close:()=>{var k;return(k=f==null?void 0:f.dispose)==null?void 0:k.call(f)}}}function Mr(s,t){if(t)try{return new TextDecoder(t).encoding}catch{throw new Y("unsupported","未知文本编码 "+t)}if(s[0]===255&&s[1]===254)return"utf-16le";if(s[0]===254&&s[1]===255)return"utf-16be";try{return new TextDecoder("utf-8",{fatal:!0}).decode(s,{stream:!0}),"utf-8"}catch{}return["gb18030","big5","shift_jis"].map(e=>{let r=new TextDecoder(e).decode(s,{stream:!0}),i=0;for(let o of r)o==="�"||/[\\u0080-\\u009f\\ue000-\\uf8ff]/.test(o)?i-=12:/[的一是在了有人这中大为上个国們這個來說書與後會麼時為國]/.test(o)?i+=3:/[ぁ-んァ-ヶ]/.test(o)?i+=2:/[｡-ﾟ]/.test(o)&&i--;return{encoding:e,score:i}}).sort((e,r)=>r.score-e.score)[0].encoding}var Tr=["^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+[章回节節篇部]","^(?:chapter|part)\\\\s+(?:\\\\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\\\\b"],Pr=["^第[零〇一二三四五六七八九十百千万两兩0-9０-９]+卷","^(?:volume|book)\\\\s+(?:\\\\d+|[ivxlcdm]+)\\\\b"];function Cr(s){try{return[(s==null?void 0:s.volumePatterns)||Pr,(s==null?void 0:s.chapterPatterns)||Tr].map(t=>t.map(n=>new RegExp(n,"iu")))}catch{throw new Y("unsupported","章节正则无效")}}async function Ln(s,t,n){var d,w;let e=Mr(await s.read(0,Math.min(s.size,8192),n),(d=t.txt)==null?void 0:d.encoding),r=e.startsWith("utf-16"),i=r?2:1,o=e==="utf-16be",a=32*ye,u=Cr(t.txt),l=m=>({kind:"text",offset:m}),h=Array.from({length:Math.ceil(s.size/a)},(m,T)=>({id:"t@"+T*a,start:l(T*a),size:Math.min(a,s.size-T*a)})),c=(m,T)=>r?o?m[T]*256+m[T+1]:m[T]+256*m[T+1]:m[T];async function f(m,T,y){if(!m||m>=s.size)return Math.min(s.size,m);for(let x=0;x+i<=T.length;x+=i){let b=c(T,x);if(b===10)return m+x+i;if(b===13)return m+x+i+(c(T,x+i)===10?i:0)}if(r){let x=c(T,0);return m+(x>=56320&&x<=57343?2:0)}if(e==="utf-8"){let x=0;for(;x<T.length&&(T[x]&192)===128;)x++;return m+x}let g=m;for(;g>0;){let x=Math.max(0,g-4096),b=await s.read(x,g-x,y),z=b.length-1;for(;z>=0&&b[z]>=64;)z--;if(z>=0){g=x+z+1;break}g=x}let S=g;for(;S<m;){let x=await s.read(S,Math.min(8192,s.size-S),y),b=0;for(;b<x.length-3&&S+b<m;){let z=x[b];b+=e==="shift_jis"?z>=129&&z<=159||z>=224&&z<=252?2:1:z<128?1:e==="gb18030"&&x[b+1]>=48&&x[b+1]<=57?4:2}if(!b)return m;S+=b}return S}let p=-1;return{format:"txt",metadata:Oe(((w=t.fileName)==null?void 0:w.replace(/\\.[^.]+$/,""))||"TXT"),rendition:ze,toc:[],chapters:[],units:h,async*parts(m,T){var fe,oe;let y=ne(m.start),g=4*ye,S=await s.read(y,Math.min(m.size+g,s.size-y),T,y===p?3*a+g:0),x=y+m.size;p=x;let b=await f(y,S.subarray(0,g),T),z=await f(x,S.subarray(m.size),T),F=S.subarray(b-y,z-y),N=new TextDecoder(e),$=b?b>y?c(S,b-y-i):c(await s.read(b-i,i,T),0):10,O=$!==10&&$!==13,R=[],X=b,Z=0,q=B=>{var D;let k={start:l(X),end:l(B)},U=R.map(({offset:L,text:H,depth:Q})=>({offset:L,text:H,headingLevel:Q||void 0})),v=O&&((D=U[0])==null?void 0:D.offset)===b,A=R.map(L=>"<"+L.tag+(v&&L.offset===b?' data-hb-continued=""':"")+' data-hb-o="'+L.offset+'">'+Ie(L.text)+"</"+L.tag+">").join(""),P=R.filter(L=>L.depth).map(({offset:L,text:H,depth:Q})=>({offset:L,title:H,depth:Q}));return R=[],Z=0,X=B,{...k,content:{kind:"flow",span:k,html:A,resources:[],diagnostics:[]},text:{blocks:U,...v&&{continued:!0}},headings:P}},J=0,W=!1;for(let B=0;B<F.length;){ee(T);let k=B;for(;B+i<=F.length&&![10,13].includes(c(F,B));)B+=i;let U=N.decode(F.subarray(k,B)),v=c(F,B);B=Math.min(F.length,B+i+(v===13&&c(F,B+i)===10?i:0));let A=U.trim(),P=A.length<=100?u.findIndex(D=>D.some(L=>L.test(A)))+1:0;if((P||Z>1e4)&&R.length&&(yield q(b+k)),A){let D=R[R.length-1];!P&&(D==null?void 0:D.tag)==="p"&&((fe=t.txt)==null?void 0:fe.unwrapHardLines)!==!1&&(W||((oe=t.txt)==null?void 0:oe.unwrapHardLines)===!0)&&J>20&&!/^[\\s　]/.test(U)?D.text+=(/[\\w,]$/.test(D.text)&&/^\\w/.test(U)?" ":"")+U:R.push({offset:b+k,text:U,tag:P?"h"+P:"p",depth:P}),W=J>=28&&Math.abs(A.length-J)<=4,Z+=U.length}else W=!1;J=A.length}yield q(z)}}}async function Fn(s,t={},n={}){let e={...et,...n.budgets};for(let c of Object.values(e))K(Number.isFinite(c)&&c>=0,"无效的内存预算");let r=new Qe(s,e),i=t.signal,o=await r.read(0,Math.min(1024,r.size),i),a=t.fileName||"",u=te.decode(o),l={...xn,...n.codecs},h;if(u.includes("%PDF-")){if(!n.pdf)throw new Y("unsupported","PDF 需要 PDFium Worker");h=await n.pdf(r,a||"PDF",i)}else if(o[0]===80&&o[1]===75){let c=await new ft(r,l).init(i);if(!c.entries.has("META-INF/container.xml"))throw Array.from(c.entries.keys()).some(f=>/\\.fb2$/i.test(f))||/\\.cbz$/i.test(a)||Array.from(c.entries.keys()).some(f=>/\\.(png|jpe?g|webp)$/i.test(f))?new Y("unsupported","当前版本未启用 FB2 / CBZ"):new Y("corrupted","ZIP 中缺少 EPUB 包描述");h=await Nn(c,a,i)}else if(te.decode(o.subarray(60,68))==="BOOKMOBI")h=await jn(await new lt(r).init(i),l,a,i);else{if(/<FictionBook[\\s>]/i.test(u)||/\\.fb2$/i.test(a))throw new Y("unsupported","当前版本未启用 FB2");if(/\\.(epub|pdf|mobi|azw3)$/i.test(a))throw new Y("corrupted","文件头与书籍格式不符");if(o[0]===255&&o[1]===254||o[0]===254&&o[1]===255||!o.some(c=>c<9||c>13&&c<32))h=await Ln(r,t,i);else throw new Y("unknown-format","无法识别电子书格式")}return new at(r,h,new it(n.cache,Jt(t,r.size)))}function gt(s,t){let n=new Uint8Array(s);return t.push(n.buffer),n}function Hn(s,t){return{...s,bytes:gt(s.bytes,t)}}var mt=class{constructor(t,n,e){this.port=t;this.handler=n;this.event=e;this.seq=0;this.pending=new Map;this.controllers=new Map;this.ended=!1;this.receive=t=>{var l,h;let{type:n,id:e,name:r,args:i,result:o,error:a}=t.data;if(n==="event"){(l=this.event)==null||l.call(this,r,i);return}if(n==="cancel"){(h=this.controllers.get(e))==null||h.abort();return}if(n==="reply"){let c=this.pending.get(e);this.pending.delete(e),a?c==null||c.reject(new Y(a.code,a.message)):c?c.resolve(o):typeof ImageBitmap<"u"&&o instanceof ImageBitmap&&o.close();return}if(n!=="call")return;let u=new AbortController;this.controllers.set(e,u),this.handler(r,i,u.signal).then(c=>{if(this.ended)return;let f=[];typeof ImageBitmap<"u"&&c instanceof ImageBitmap&&f.push(c),c instanceof Uint8Array?c=gt(c,f):r==="resource"&&c?c=Hn(c,f):r==="inspect"&&typeof c=="object"&&c&&"cover"in c&&c.cover&&(c={...c,cover:Hn(c.cover,f)}),this.port.postMessage({type:"reply",id:e,result:c},f)}).catch(c=>{this.ended||this.port.postMessage({type:"reply",id:e,error:{code:c instanceof Y?c.code:"corrupted",message:c instanceof Error?c.message:String(c)}})}).finally(()=>this.controllers.delete(e))};t.addEventListener("message",this.receive)}call(t,n=[],e){if(e!=null&&e.aborted)return Promise.reject(new Y("aborted","请求已取消"));if(this.ended)return Promise.reject(this.closeError??new Y("aborted","请求已取消"));let r=++this.seq,i=()=>{var o;this.port.postMessage({type:"cancel",id:r}),(o=this.pending.get(r))==null||o.reject(new Y("aborted","请求已取消")),this.pending.delete(r)};return new Promise((o,a)=>{this.pending.set(r,{resolve:o,reject:a}),e==null||e.addEventListener("abort",i,{once:!0});try{let u=[],l=n;t==="cacheSet"&&n[1]instanceof Uint8Array&&(l=[n[0],gt(n[1],u)]),t==="cacheSetMany"&&Array.isArray(n[0])&&(l=[n[0].map(h=>({key:h.key,value:gt(h.value,u)}))]),this.port.postMessage({type:"call",id:r,name:t,args:l},u)}catch(u){this.pending.delete(r),a(u)}}).finally(()=>e==null?void 0:e.removeEventListener("abort",i))}emit(t,...n){this.ended||this.port.postMessage({type:"event",name:t,args:n})}dispose(t=new Y("aborted","工作线程已关闭")){this.ended||(this.closeError=t),this.ended=!0,this.port.removeEventListener("message",this.receive);for(let n of this.controllers.values())n.abort();this.controllers.clear();for(let n of this.pending.values())n.reject(t);this.pending.clear()}};function Zn(s,t,n){let e,r,i,o=new Map;function a(){if(!e||!r||e.index.revision===r.revision)return;let l=e.index,{shards:h,...c}=l,f=r.shards,p=0,d=0;for(;p<f.length&&p<h.length&&f[p]===h[p];)p++;for(;d<f.length-p&&d<h.length-p&&f[f.length-d-1]===h[h.length-d-1];)d++;u.emit("index",c,p,f.length-p-d,h.slice(p,h.length-d)),r=l}let u=new mt(s,async(l,h,c)=>{var w,m,T,y;let[f,p]=h;if(l==="open"||l==="inspect"){let g=f.blob?Vt(f.blob):{size:f.size,read:(b,z,F)=>u.call("read",[f.handle,b,z],F)},S={...p,signal:c},x=await Fn(g,S,{budgets:f.budgets,codecs:n,pdf:t,cache:f.cache?{get:b=>u.call("cacheGet",[b]),set:(b,z)=>u.call("cacheSet",[b,z]),setMany:b=>u.call("cacheSetMany",[b])}:void 0});try{if(l==="inspect"){let{metadata:b,format:z}=x.adapter,F=b.cover?await x.resource(b.cover,c).catch(()=>{}):void 0;return{format:z,metadata:b,cover:F,layout:x.adapter.rendition.layout}}if(await x.restore(),!S.headless){let b=S.at||x.adapter.units[0].start,{shardId:z}=await x.resolve("v"in b?b:{v:1,source:b},c),F=await x.part(z,c);if(F.content.kind==="flow"&&!F.content.html&&F.content.diagnostics.length){let N=!1;for(let $ of x.adapter.units){if($.id===z)continue;let O=await x.part($.id,c);if(O.content.kind!=="flow"||O.content.html){N=!0;break}}if(!N)throw new Y("corrupted",F.content.diagnostics[0].message)}}return ee(c),e=x,r=S.headless?void 0:e.index,{format:e.adapter.format,index:e.index}}finally{e!==x&&x.close()}}C(e,"没有打开的电子书");let d=e;try{switch(l){case"chinese":i=on(f);return;case"convertChinese":return f.map(g=>i.display(g,p));case"contentPage":return await en(d,f,c);case"contentCount":return await _t(d,c);case"around":return await tn(d,f,p,h[2],h[3],c);case"resolve":return await d.resolve(f,c);case"shard":return(await d.part(f,c)).content;case"at":{let g=await d.resolve(f,c);return{shardId:g.shardId,content:(await d.part(g.shardId,c)).content}}case"text":return await d.text(f,c);case"resource":return await d.resource(f,c);case"layer":return await d.textLayer(f,c);case"renderBlob":case"render":{if(C(d.adapter.raster&&/^p@\\d+$/.test(f),"该分片不是 PDF 页面"),l==="renderBlob"&&d.adapter.rasterBlob)return await d.adapter.rasterBlob(Number(f.slice(2)),p,c);let g=await d.adapter.raster(Number(f.slice(2)),p,c);return l==="renderBlob"?an(g):await createImageBitmap(new ImageData(g.rgba,g.width,g.height))}case"build":await d.build(c,a);return;case"search":{let g=new AbortController;o.set(f,{controller:g,it:nn(d,p.query,{...p,signal:g.signal},p.ignoreChineseScript?i.fold:void 0)[Symbol.asyncIterator]()});return}case"next":{let g=o.get(f);C(g,"搜索已结束");let S=()=>g.controller.abort();c.addEventListener("abort",S,{once:!0});try{let x=await g.it.next();return x.done&&o.delete(f),x}finally{c.removeEventListener("abort",S)}}case"stop":{let g=o.get(f);o.delete(f),g==null||g.controller.abort(),await((m=g==null?void 0:(w=g.it).return)==null?void 0:m.call(w));return}case"metrics":return d.metrics();case"close":for(let g of o.values())g.controller.abort(),await((y=(T=g.it).return)==null?void 0:y.call(T));o.clear(),await d.flushCache(),d.close(),i=void 0,e=r=void 0;return;default:throw new Y("unsupported","未知 SDK 操作")}}finally{a()}});return u}function Vn(s){Zn(self,void 0,s==null?void 0:s.codecs)}Vn();})();
`], {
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
        ((_c = options.worker) == null ? void 0 : _c.assetsBaseUrl) || ".",
        ((_d = options.worker) == null ? void 0 : _d.pdfScriptUrl) ? new URL(
          options.worker.pdfScriptUrl,
          ((_e = globalThis.document) == null ? void 0 : _e.baseURI) ?? import.meta.url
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
      (_, args) => update == null ? void 0 : update(args)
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
        if (s == null ? void 0 : s.aborted) abort();
        lifetime.signal.addEventListener("abort", abort, { once: true });
        s == null ? void 0 : s.addEventListener("abort", abort, { once: true });
        const work = rpc.call(m, args, signal2.signal);
        const finished = () => {
          pending.delete(work);
          lifetime.signal.removeEventListener("abort", abort);
          s == null ? void 0 : s.removeEventListener("abort", abort);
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
              dedicated == null ? void 0 : dedicated.stop();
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
        dedicated == null ? void 0 : dedicated.stop();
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
        await (book == null ? void 0 : book.close());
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
  var _a;
  requireData(
    source.id && source.fileName && Number.isSafeInteger(source.size) && source.size > 0,
    "无效的电子书来源"
  );
  const base = assetsBaseUrl ? new URL(
    assetsBaseUrl.replace(/\/?$/, "/"),
    ((_a = globalThis.document) == null ? void 0 : _a.baseURI) ?? import.meta.url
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
  var _a;
  check(signal);
  const { client, store } = session(input);
  try {
    if (store.enabled) {
      const rawSaved = await store.getRaw(
        "metadata/v2"
      );
      check(signal);
      if (validBookInfo((_a = rawSaved == null ? void 0 : rawSaved.meta) == null ? void 0 : _a.info)) {
        const cover3 = rawSaved.binary ? new Blob([new Uint8Array(rawSaved.binary)], {
          type: rawSaved.meta.type
        }) : void 0;
        return { ...rawSaved.meta.info, cover: cover3 };
      }
      const saved = await store.get("metadata");
      check(signal);
      if (validBookInfo(saved == null ? void 0 : saved.info)) {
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
        { info, type: resource == null ? void 0 : resource.mediaType },
        resource == null ? void 0 : resource.bytes
      );
    }
    check(signal);
    return { ...info, cover: cover2 };
  } finally {
    await client.dispose();
  }
}
async function read2(input, signal, fn, key, valid) {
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
var getPageCount = (input, signal) => read2(
  input,
  signal,
  (b) => b.contentCount(signal),
  "content/count/v2",
  (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 1
);
async function getPage(input, page, signal) {
  requireData(Number.isSafeInteger(page) && page >= 1, "页码无效");
  return read2(
    input,
    signal,
    (b) => b.contentPage(page, signal),
    "content/page/v2/" + page,
    (v) => {
      var _a;
      return !!v && typeof v === "object" && v.page === page && Array.isArray(v.blocks) && v.blocks.every(
        (b) => {
          var _a2;
          return !!b && typeof b === "object" && typeof b.text === "string" && ((_a2 = b.location) == null ? void 0 : _a2.v) === 1 && !!b.location.source;
        }
      ) && ((_a = v.location) == null ? void 0 : _a.v) === 1 && !!v.location.source;
    }
  );
}
async function readAround(input, location, { before = 200, after = 500, maxPages = 5, signal } = {}) {
  requireData(
    [before, after].every((n) => Number.isSafeInteger(n) && n >= 0),
    "上下文长度无效"
  );
  requireData(Number.isSafeInteger(maxPages) && maxPages > 0, "上下文页数无效");
  return read2(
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
  var _a;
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
      if (pageTurnButtons == null ? void 0 : pageTurnButtons.onError) pageTurnButtons.onError(error);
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
    var _a2;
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
    if ((target == null ? void 0 : target.isContentEditable) || ((_a2 = target == null ? void 0 : target.closest) == null ? void 0 : _a2.call(
      target,
      'input, textarea, select, [role="separator"], [role="tablist"]'
    )))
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
  const doc = frame == null ? void 0 : frame.contentDocument;
  if (!doc) return;
  if (supportsFrameEvents(doc)) {
    doc.addEventListener("keydown", keyDown, { signal });
    doc.addEventListener("keyup", keyUp, { signal, capture: true });
    (_a = doc.defaultView) == null ? void 0 : _a.addEventListener("blur", stopKey, { signal });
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
  const pdf = (book == null ? void 0 : book.format) === "pdf";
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
    chineseScript: (book == null ? void 0 : book.index.rendition.layout) === "fixed" || s.chineseScript === "original" ? void 0 : s.chineseScript,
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
  function convert(nodes) {
    return nodes.map((n) => ({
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
    (c, i) => c.resolved ? [
      {
        id: "c" + i,
        title: c.title,
        target: { v: 1, source: c.resolved }
      }
    ] : []
  );
  if (!toc.length && book.format === "pdf") {
    for (const [i, shard] of index.shards.entries())
      toc.push({
        id: shard.id,
        title: "第 " + (i + 1) + " 页",
        target: { v: 1, source: shard.start }
      });
  }
  return { toc, tocSource: "fallback" };
}
function tocLookup(items, index) {
  const compare2 = sourceOrder(index);
  const flat = orderedToc(items, compare2);
  return (location) => {
    var _a;
    let lo = 0, hi = flat.length;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      if (compare2(flat[mid].target.source, location.source) <= 0) lo = mid + 1;
      else hi = mid;
    }
    return (_a = flat[lo - 1]) == null ? void 0 : _a.id;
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
        current: (page == null ? void 0 : page.current) ?? view.pageNumber(raw.locator),
        total: (page == null ? void 0 : page.total) ?? book.index.shards.length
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
    if (view == null ? void 0 : view.location) relocate({ ...view.location, reason: "layout" });
  }
  async function start() {
    var _a;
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
              current: (view == null ? void 0 : view.pageNumber(locator2)) ?? measuredPage
            }
          });
        }
      },
      onReadingGesture: options.onReadingGesture,
      initialLocator: options.position,
      translations,
      onTurnError: (_a = options.pageTurnButtons) == null ? void 0 : _a.onError,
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
    if ((location == null ? void 0 : location.page.status) !== "calculating") return;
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
      if (options2.scope !== "page" && indexed && (book == null ? void 0 : book.format) !== "pdf") {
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
      view == null ? void 0 : view.refreshTranslations(true);
    },
    setTranslations(items) {
      if (signal.aborted) return;
      translations.states.clear();
      translations.update(items);
      if (translations.mode !== "original")
        view == null ? void 0 : view.refreshTranslations((book == null ? void 0 : book.format) !== "pdf");
    },
    updateTranslations(items) {
      if (signal.aborted || !items.length) return;
      const geometry2 = translations.update(items);
      if (translations.mode !== "original")
        view == null ? void 0 : view.refreshTranslations(
          geometry2 && (book == null ? void 0 : book.format) !== "pdf",
          items.map((item) => item.id)
        );
    },
    clearTranslations(ids) {
      var _a;
      if (signal.aborted || !translations.states.size) return;
      let geometry2 = !ids;
      if (ids) {
        for (const id of ids) {
          geometry2 ||= ((_a = translations.states.get(id)) == null ? void 0 : _a.status) === "translated";
          translations.states.delete(id);
        }
      } else translations.states.clear();
      if (translations.mode !== "original")
        view == null ? void 0 : view.refreshTranslations(geometry2 && (book == null ? void 0 : book.format) !== "pdf", ids);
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
      view == null ? void 0 : view.setAnnotations(value);
    },
    getAnnotationRect(id) {
      if (!signal.aborted) return view == null ? void 0 : view.getAnnotationRect(id);
    },
    clearSelection() {
      if (!signal.aborted) view == null ? void 0 : view.clearSelection();
    },
    setCustomToc(value) {
      if (signal.aborted) return;
      custom = value;
      if (book) refreshToc();
      else
        update({ toc: value ?? [], tocSource: value ? "custom" : "fallback" });
    },
    getPageNumber(at) {
      return view == null ? void 0 : view.pageNumber(at);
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
  var _a;
  const reader = createReader(options);
  const life = new AbortController();
  const progress = events();
  const selected = events();
  let double = ((_a = options.settings) == null ? void 0 : _a.mode) === "double";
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
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      const child = item.children && chapterOf(at, item.children);
      if (child) return child;
      const order = compareLocations(item.target, at);
      if (order !== void 0 && order <= 0) return item;
    }
  }
  function documentOf() {
    var _a2;
    if (!life.signal.aborted)
      return ((_a2 = options.container.querySelector("iframe")) == null ? void 0 : _a2.contentDocument) ?? void 0;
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
      var _a2, _b, _c;
      if (!query.trim() || life.signal.aborted || ((_a2 = searchOptions.signal) == null ? void 0 : _a2.aborted)) return;
      const task = new AbortController();
      const abort = () => task.abort();
      life.signal.addEventListener("abort", abort);
      (_b = searchOptions.signal) == null ? void 0 : _b.addEventListener("abort", abort);
      try {
        yield* searchBook(options, query, { ...searchOptions, signal: task.signal });
      } finally {
        life.signal.removeEventListener("abort", abort);
        (_c = searchOptions.signal) == null ? void 0 : _c.removeEventListener("abort", abort);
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
