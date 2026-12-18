import type {
  ErrorCode,
  BookMetadata,
  ByteSource,
  MemoryBudgets,
  Rendition,
  SourcePoint,
} from '../types.js';

export class EbookError extends Error {
  readonly retryable: boolean;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly cause?: unknown
  ) {
    super(message);
    this.name = 'EbookError';
    this.retryable = code === 'source-failed' || code === 'aborted';
  }
}
export function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new EbookError('aborted', '操作已取消');
}
export function requireData(valid: unknown, message: string): asserts valid {
  if (!valid) throw new EbookError('corrupted', message);
}
export function limit(valid: unknown, message: string): asserts valid {
  if (!valid) throw new EbookError('budget-exceeded', message);
}
export const KiB = 1024,
  MiB = KiB * KiB;
export const ENGINE_VERSION = '3';
export const defaults: Required<MemoryBudgets> = {
  totalTargetBytes: 500 * MiB,
  sourceInFlightBytes: 16 * MiB,
  inflateWindowBytes: 4 * MiB,
  shardCacheBytes: 32 * MiB,
  resourceCacheBytes: 64 * MiB,
  resourceMaxBytes: 32 * MiB,
  resourceMaxPixels: 48 * 1000 * 1000,
  indexBuildBytes: 32 * MiB,
  pdfEngineBytes: 256 * MiB,
  pdfFullLoadMaxBytes: 16 * MiB,
  pdfRenderPixels: 16 * 1000 * 1000,
  viewMountedShards: 5,
  viewDecodedImageBytes: 128 * MiB,
};
export const flow: Rendition = {
  layout: 'reflowable',
  pageProgression: 'ltr',
  writingMode: 'horizontal-tb',
  spread: 'auto',
};
export const meta = (title: string): BookMetadata => ({
  title,
  authors: [],
  identifiers: [],
  subjects: [],
});
export const bytes = new TextEncoder();
export const utf8 = new TextDecoder();
export const dataView = (v: Uint8Array) =>
  new DataView(v.buffer, v.byteOffset, v.byteLength);
export const offsetOf = (point: SourcePoint) =>
  point.kind === 'page' ? point.page : point.offset;
const escapeRe = /[&<>"]/;
export function escaped(s: string): string {
  if (!escapeRe.test(s)) return s;
  let out = '',
    last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    let rep: string;
    if (c === 38) rep = '&amp;';
    else if (c === 60) rep = '&lt;';
    else if (c === 62) rep = '&gt;';
    else if (c === 34) rep = '&quot;';
    else continue;
    if (i > last) out += s.slice(last, i);
    out += rep;
    last = i + 1;
  }
  return last < s.length ? out + s.slice(last) : out;
}
export function isCjk(c: number): boolean {
  return (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af);
}
export function isWs(c: number): boolean {
  if (c < 128) return c === 32 || (c >= 9 && c <= 13);
  return (
    c === 0x00a0 ||
    c === 0x1680 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  );
}
export function countTokens(text: string): number {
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
        if (ch >= 0xd800 && ch <= 0xdbff && i + 1 < len) {
          const lo = text.charCodeAt(i + 1);
          if (lo >= 0xdc00 && lo <= 0xdfff) i += 2;
          else i += 1;
        } else i += 1;
        cp++;
      }
      tokens++;
    }
  }
  return tokens;
}
export function concat(
  parts: Uint8Array[],
  length = parts.reduce((n, p) => n + p.length, 0)
) {
  const out = new Uint8Array(length);
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}
export class Lru<T> {
  private entries = new Map<string, { value: T; size: number }>();
  bytes = 0;
  constructor(private max: number) {}
  get(key: string) {
    const item = this.entries.get(key);
    if (item) {
      this.entries.delete(key);
      this.entries.set(key, item);
    }
    return item?.value;
  }
  put(key: string, value: T, size: number) {
    const old = this.entries.get(key);
    if (old) {
      this.entries.delete(key);
      this.bytes -= old.size;
    }
    if (size > this.max) return;
    while (this.bytes + size > this.max) {
      const first = this.entries.keys().next().value!;
      this.bytes -= this.entries.get(first)!.size;
      this.entries.delete(first);
    }
    this.entries.set(key, { value, size });
    this.bytes += size;
  }
}
export function validRange(size: number, start: number, count: number) {
  requireData(
    Number.isSafeInteger(start) &&
      Number.isSafeInteger(count) &&
      start >= 0 &&
      count >= 0 &&
      start + count <= size,
    '读取范围超出文件边界'
  );
}
export function bytesSource(data: Uint8Array): ByteSource {
  return {
    size: data.length,
    async read(start, count, signal) {
      check(signal);
      validRange(data.length, start, count);
      return new Uint8Array(data.subarray(start, start + count));
    },
  };
}
const blobs = new WeakMap<ByteSource, Blob>();
export function blobSource(blob: Blob): ByteSource {
  const source: ByteSource = {
    size: blob.size,
    async read(start, count, signal) {
      check(signal);
      validRange(blob.size, start, count);
      const data = await blob.slice(start, start + count).arrayBuffer();
      check(signal);
      return new Uint8Array(data);
    },
  };
  blobs.set(source, blob);
  return source;
}
export const localBlob = (source: ByteSource) => blobs.get(source);
interface ReadJob {
  start: number;
  end: number;
  windowBytes: number;
  signal?: AbortSignal;
  resolve: (data: Uint8Array) => void;
  reject: (e: unknown) => void;
  cancel: () => void;
}
interface Reading {
  start: number;
  end: number;
  jobs: ReadJob[];
  controller: AbortController;
}
export class RangeReader {
  readonly size: number;
  readonly log: { offset: number; length: number }[] = [];
  reads = 0;
  readBytes = 0;
  merged = 0;
  inFlight = 0;
  peakInFlight = 0;
  private queue: ReadJob[] = [];
  private active: Reading[] = [];
  private scheduled = false;
  private last?: { start: number; bytes: Uint8Array };
  constructor(
    private source: ByteSource,
    readonly budgets: Required<MemoryBudgets>
  ) {
    this.size = source.size;
    limit(
      Number.isSafeInteger(this.size) &&
        this.size <= 0xffffffff &&
        this.size > 0,
      '文件为空或超过 4 GiB'
    );
  }
  async read(
    start: number,
    count: number,
    signal?: AbortSignal,
    windowBytes = Math.min(4096, Math.ceil(this.size / 4))
  ): Promise<Uint8Array> {
    check(signal);
    validRange(this.size, start, count);
    if (!count) return new Uint8Array();
    const cap = this.budgets.sourceInFlightBytes;
    limit(cap >= 1, '区间读取预算不足');
    if (count > cap) {
      const result = new Uint8Array(count);
      for (let i = 0; i < count; i += cap)
        result.set(
          await this.read(start + i, Math.min(count - i, cap), signal),
          i
        );
      return result;
    }
    const last = this.last,
      end = start + count;
    if (last && start >= last.start && end <= last.start + last.bytes.length) {
      this.merged++;
      return last.bytes.subarray(start - last.start, end - last.start);
    }
    return new Promise((resolve, reject) => {
      const job: ReadJob = {
        start,
        end,
        windowBytes,
        signal,
        resolve,
        reject,
        cancel: () => {
          reject(new EbookError('aborted', '读取已取消'));
          const group = this.active.find((g) => g.jobs.includes(job));
          if (group && group.jobs.every((j) => j.signal?.aborted))
            group.controller.abort();
        },
      };
      signal?.addEventListener('abort', job.cancel, { once: true });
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
  private schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.drain();
    });
  }
  private drain() {
    this.queue = this.queue
      .filter((j) => !j.signal?.aborted)
      .sort((a, b) => a.start - b.start);
    const cap = this.budgets.sourceInFlightBytes;
    while (this.queue.length && this.active.length < 8) {
      const first = this.queue[0],
        room = cap - this.inFlight;
      if (first.end - first.start > room) return;
      this.queue.shift();
      const start = first.start,
        jobs = [first];
      let end = first.end;
      while (this.queue.length) {
        const next = this.queue[0],
          union = Math.max(end, next.end);
        if (next.start - end > 128 * KiB || union - start > room) break;
        jobs.push(this.queue.shift()!);
        end = union;
        this.merged++;
      }
      // Expand only a cache miss, after merging required ranges. Speculative
      // bytes must fit both the in-flight budget and the single cached window.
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
  private async fetch(group: Reading) {
    const { start, end, jobs, controller } = group,
      length = end - start;
    this.inFlight += length;
    this.peakInFlight = Math.max(this.peakInFlight, this.inFlight);
    this.readBytes += length;
    this.reads++;
    if (this.log.length === 256) this.log.shift();
    this.log.push({ offset: start, length });
    try {
      const data = await this.source.read(start, length, controller.signal);
      if (data.length !== length) throw Error('文件读取不完整');
      if (length <= 128 * KiB) this.last = { start, bytes: data };
      for (const j of jobs)
        if (!j.signal?.aborted)
          j.resolve(data.subarray(j.start - start, j.end - start));
    } catch (e) {
      const error =
        e instanceof EbookError
          ? e
          : new EbookError('source-failed', String(e), e);
      for (const j of jobs) j.reject(error);
    } finally {
      for (const j of jobs) j.signal?.removeEventListener('abort', j.cancel);
      this.inFlight -= length;
      this.active.splice(this.active.indexOf(group), 1);
      this.schedule();
    }
  }
}
