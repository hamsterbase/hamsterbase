import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import {
  check,
  EbookError,
  KiB,
  limit,
  Lru,
  MiB,
  RangeReader,
} from '../core/common.js';
interface Asyncify {
  asyncify_start_unwind(stack: number): void;
  asyncify_stop_unwind(): void;
  asyncify_start_rewind(stack: number): void;
  asyncify_stop_rewind(): void;
}
export class PdfRanges {
  private waiting?: Promise<void>;
  private rewinding = false;
  private failure?: unknown;
  private answer = 0;
  private closed = false;
  private readAbort?: AbortController;
  private blocks: Lru<Uint8Array>;
  private smallReads?: Lru<Uint8Array>;
  private wasm: Asyncify;
  constructor(
    private reader: RangeReader,
    private memory: () => Uint8Array,
    private stack: number,
    pdf: WrappedPdfiumModule,
    reopen: boolean
  ) {
    const cache = Math.min(
      4 * MiB,
      Math.floor(reader.budgets.pdfEngineBytes / 16)
    );
    this.blocks = new Lru(reopen ? cache / 2 : cache);
    if (reopen) this.smallReads = new Lru(cache / 2);
    this.wasm = pdf.pdfium.wasmExports as unknown as Asyncify;
    limit(
      typeof this.wasm.asyncify_start_unwind === 'function',
      '需要带有 Asyncify 的 PDFium 构建产物'
    );
    const v = new DataView(memory().buffer);
    v.setUint32(stack, stack + 8, true);
    v.setUint32(stack + 4, stack + 256 * KiB, true);
  }
  signal?: AbortSignal;
  close() {
    this.closed = true;
    this.readAbort?.abort();
  }
  // Called from wasm. Only copy to the current heap after the async read has completed.
  read = (_ctx: number, pos: number, ptr: number, length: number): number => {
    if (this.rewinding) {
      this.wasm.asyncify_stop_rewind();
      this.rewinding = false;
      return this.answer;
    }
    if (this.closed || this.failure || pos + length > this.reader.size) return 0;
    // The page tree is read again on reopening. Keep its small, scattered
    // reads separately so image streams cannot evict them or pin whole blocks.
    const key = this.smallReads && length <= 4096 ? pos + ':' + length : '';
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
    const block = 64 * KiB,
      end = pos + length;
    let cursor = pos;
    function copy(heap: Uint8Array, data: Uint8Array, base: number) {
      const n = Math.min(end - cursor, data.length - (cursor - base));
      heap.set(
        data.subarray(cursor - base, cursor - base + n),
        ptr + cursor - pos
      );
      cursor += n;
    }
    while (cursor < end) {
      const base = Math.floor(cursor / block) * block,
        cached = this.blocks.get(String(base));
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
      else ext?.addEventListener('abort', onExtAbort, { once: true });
      try {
        limit(length <= this.reader.budgets.pdfEngineBytes, 'PDF 单次读取过大');
        while (cursor < end) {
          if (this.closed) throw new EbookError('aborted', 'PDF 已关闭');
          const base = Math.floor(cursor / block) * block;
          let data = this.blocks.get(String(base));
          if (!data) {
            // Combine adjacent misses within this request, up to 512 KiB.
            let stop = base + block;
            while (
              stop < end &&
              stop < base + 8 * block &&
              !this.blocks.get(String(stop))
            )
              stop += block;
            data = await this.reader.read(
              base,
              Math.min(stop, this.reader.size) - base,
              ac.signal
            );
            if (this.closed) throw new EbookError('aborted', 'PDF 已关闭');
            // Cache independent blocks so evicting one releases its storage.
            for (let i = 0; i < data.length; i += block) {
              const part = data.length <= block ? data : data.slice(i, i + block);
              this.blocks.put(String(base + i), part, part.length);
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
        ext?.removeEventListener('abort', onExtAbort);
        if (this.readAbort === ac) this.readAbort = undefined;
      }
    })();
    return 0;
  };
  async invoke<T>(call: () => T): Promise<T> {
    check(this.signal);
    this.failure = undefined;
    for (;;) {
      const result = call();
      if (!this.waiting) {
        if (this.failure) throw this.failure;
        return result;
      }
      this.wasm.asyncify_stop_unwind();
      await this.waiting;
      this.waiting = undefined;
      this.rewinding = true;
      this.wasm.asyncify_start_rewind(this.stack);
    }
  }
}
