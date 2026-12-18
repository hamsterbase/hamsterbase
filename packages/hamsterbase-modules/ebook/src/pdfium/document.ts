import { PdfRanges } from './ranges.js';
import {
  callbackSlot,
  createPdfiumRuntime,
  type WasmSource,
} from './runtime.js';
import {
  bmpBlob,
  encodeStagedBitmap,
  releaseStagedBitmap,
  stageBitmap,
} from './bitmap.js';
import { createPageReader } from './page.js';
import type { Adapter, Unit } from '../core/adapter.js';
import {
  check,
  EbookError,
  flow,
  KiB,
  limit,
  meta,
  MiB,
  RangeReader,
  requireData,
} from '../core/common.js';
import type { TocNode, Chapter } from '../types.js';

const utf16le = new TextDecoder('utf-16le');
type WasmFns = Record<string, (...args: number[]) => number>;
export async function openPdf(
  reader: RangeReader,
  fileName: string,
  wasm: WasmSource,
  signal?: AbortSignal
): Promise<Adapter> {
  const runtime = await createPdfiumRuntime(
    wasm,
    reader.budgets.pdfEngineBytes
  );
  const { api, heap, view, alloc, free } = runtime;
  const raw = api.pdfium.wasmExports as unknown as WasmFns;
  let filePtr = 0,
    access = 0,
    doc = 0,
    slot = 0,
    scratch = 0,
    closed = false,
    destroyed = false,
    inWasm = 0;
  let stack = 0,
    ranges: PdfRanges | undefined,
    queue = Promise.resolve();
  const maxStagedCanvasBytes = Math.min(
    16 * MiB,
    Math.max(4 * MiB, Math.floor(reader.budgets.pdfEngineBytes / 2))
  );
  let stagedCanvasBytes = 0,
    lastCanvasBytes = 0,
    stagingActive = false;
  const canvasWaiters = new Set<() => void>();
  const activeClosers = new Set<() => void>();
  function registerClose(fn: () => void) {
    activeClosers.add(fn);
    return () => {
      activeClosers.delete(fn);
    };
  }
  function wakeCanvasWaiters() {
    for (const wake of Array.from(canvasWaiters)) wake();
  }
  async function waitForCanvasBudget(s?: AbortSignal) {
    while (
      stagingActive ||
      (stagedCanvasBytes > 0 &&
        stagedCanvasBytes + lastCanvasBytes > maxStagedCanvasBytes)
    ) {
      check(s);
      requireData(!closed, 'PDF 已关闭');
      await new Promise<void>((resolve, reject) => {
        const done = () => {
          canvasWaiters.delete(onWake);
          s?.removeEventListener('abort', onAbort);
          unregister();
        };
        const onWake = () => {
          done();
          resolve();
        };
        const onAbort = () => {
          done();
          reject(new EbookError('aborted', '操作已取消'));
        };
        const onClose = () => {
          done();
          reject(new EbookError('corrupted', 'PDF 已关闭'));
        };
        const unregister = registerClose(onClose);
        canvasWaiters.add(onWake);
        s?.addEventListener('abort', onAbort, { once: true });
      });
    }
  }
  const small = reader.size <= reader.budgets.pdfFullLoadMaxBytes;
  // PDFium keeps parsed objects, including image streams, until the document
  // closes. Rotate the handle between pages, reusing the heap and range cache.
  const windowBytes = Math.min(32 * MiB, reader.budgets.pdfEngineBytes / 8);
  // Avoid rebuilding the page tree for documents that fit in two windows.
  const rotate = !small && reader.size > 2 * windowBytes;
  let windowStart = 0;
  async function loadDocument() {
    doc = await invoke(() =>
      small
        ? api.FPDF_LoadMemDocument(filePtr, reader.size, '')
        : api.FPDF_LoadCustomDocument(access, '')
    );
    if (!doc)
      throw new EbookError(
        api.FPDF_GetLastError() === 4 ? 'drm' : 'corrupted',
        'PDFium 无法打开文档'
      );
    windowStart = reader.readBytes;
  }
  let releasePageScratch: (() => void) | undefined;
  let getScratchBytes = () => 0;
  function assertEngineBudget() {
    if (
      heap().byteLength + getScratchBytes() >
      reader.budgets.pdfEngineBytes
    )
      releasePageScratch?.();
    limit(
      heap().byteLength + getScratchBytes() <= reader.budgets.pdfEngineBytes,
      'PDF 引擎内存超过预算'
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
  const invoke = <T>(call: () => T): Promise<T> =>
    ranges ? ranges.invoke(call) : Promise.resolve(call());
  function operation<T>(
    action: () => T | Promise<T>,
    s?: AbortSignal
  ): Promise<T> {
    const task = queue.then(async () => {
      check(s);
      requireData(!closed, 'PDF 已关闭');
      if (ranges) ranges.signal = s;
      inWasm++;
      try {
        const result = await action();
        requireData(!closed, 'PDF 已关闭');
        assertEngineBudget();
        return result;
      } finally {
        inWasm--;
        if (closed && inWasm === 0) destroy();
      }
    });
    queue = task.then(
      () => {},
      () => {}
    );
    return task;
  }
  const strBufCap = 448;
  async function string16(get: (ptr: number, n: number) => number) {
    const buf = scratch + 64;
    const len = ranges ? await ranges.invoke(() => get(buf, strBufCap)) : get(buf, strBufCap);
    if (len < 2 || len > MiB) return '';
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
  async function withPage<T>(
    idx: number,
    fn: (page: number) => T | Promise<T>
  ) {
    if (rotate && doc && reader.readBytes - windowStart >= windowBytes) {
      api.FPDF_CloseDocument(doc);
      doc = 0;
    }
    if (!doc) await loadDocument();
    const p = ranges
      ? await ranges.invoke(() => raw.FPDF_LoadPage(doc, idx - 1))
      : raw.FPDF_LoadPage(doc, idx - 1);
    requireData(p, '无法读取 PDF 第 ' + idx + ' 页');
    try {
      return await fn(p);
    } finally {
      if (!destroyed) raw.FPDF_ClosePage(p);
    }
  }
  function pageOp<T>(
    idx: number,
    fn: (page: number) => T | Promise<T>,
    s?: AbortSignal
  ) {
    return operation(() => withPage(idx, fn), s);
  }
  try {
    api.FPDF_InitLibrary();
    scratch = alloc(64 + strBufCap);
    if (small) {
      filePtr = alloc(reader.size);
      // Sequentially fill the existing WASM allocation with bounded transfers.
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
      releaseScratch,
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
      requireData(count, 'PDF 没有页面');
      limit(count <= 100000, 'PDF 页数超过上限');
      const get = (key: string) =>
        string16((p, n) => api.FPDF_GetMetaText(doc, key, p, n));
      const seen = new Set<number>();
      async function tree(parent: number, depth: number): Promise<TocNode[]> {
        const out: TocNode[] = [];
        if (depth > 48) return out;
        for (
          let b = await invoke(() =>
            api.FPDFBookmark_GetFirstChild(doc, parent)
          );
          b && !seen.has(b);
          b = await invoke(() => api.FPDFBookmark_GetNextSibling(doc, b))
        ) {
          seen.add(b);
          limit(seen.size <= 20000, 'PDF 书签过多');
          const dest = await invoke(() => api.FPDFBookmark_GetDest(doc, b)),
            children = await tree(b, depth + 1);
          if (dest || children.length)
            out.push({
              id: 'bookmark-' + seen.size + '-' + b,
              label: await string16((p, n) =>
                api.FPDFBookmark_GetTitle(b, p, n)
              ),
              target: dest
                ? {
                    kind: 'page',
                    page:
                      (await invoke(() =>
                        api.FPDFDest_GetDestPageIndex(doc, dest)
                      )) + 1,
                  }
                : children[0].target,
              children,
            });
        }
        return out;
      }
      const toc = await tree(0, 0);
      let seq = 0;
      function stable(nodes: TocNode[]): TocNode[] {
        return nodes.map((n) => ({
          ...n,
          id: 'b' + seq++,
          children: stable([...n.children]),
        }));
      }
      const printedPages = [];
      const rawPageLabel = raw.FPDF_GetPageLabel;
      const strBuf = scratch + 64;
      for (let i = 0; i < count; i++) {
        let label = '';
        const len = ranges
          ? await ranges.invoke(() => rawPageLabel(doc, i, strBuf, strBufCap))
          : rawPageLabel(doc, i, strBuf, strBufCap);
        if (len >= 2 && len <= MiB) {
          if (len <= strBufCap)
            label = utf16le.decode(heap().subarray(strBuf, strBuf + len - 2));
          else {
            const p = alloc(len);
            try {
              if (ranges) await ranges.invoke(() => rawPageLabel(doc, i, p, len));
              else rawPageLabel(doc, i, p, len);
              label = utf16le.decode(heap().subarray(p, p + len - 2));
            } finally {
              free(p);
            }
          }
        }
        if (label)
          printedPages.push({
            label,
            target: { kind: 'page' as const, page: i + 1 },
          });
      }
      return {
        count,
        title: await get('Title'),
        author: await get('Author'),
        description: await get('Subject'),
        toc: stable(toc),
        printedPages,
      };
    }, signal);
    const units: Unit[] = Array.from({ length: header.count }, (_, i) => ({
      id: 'p@' + (i + 1),
      start: { kind: 'page', page: i + 1 },
      size: 1,
      fixed: true,
    }));
    const chapters: Chapter[] = [];
    const flatten = (list: TocNode[], depth: number) => {
      for (const n of list) {
        chapters.push({ title: n.label, depth, start: n.target });
        flatten([...n.children], depth + 1);
      }
    };
    flatten(header.toc, 1);
    return {
      format: 'pdf',
      metadata: {
        ...meta(header.title || fileName),
        authors: header.author ? [header.author] : [],
        description: header.description || undefined,
      },
      rendition: { ...flow, layout: 'fixed' },
      toc: header.toc,
      chapters,
      units,
      printedPages: header.printedPages,
      async *parts(unit, s) {
        const point = unit.start;
        requireData(point.kind === 'page', 'PDF 页码无效');
        yield await pageOp(
          point.page,
          async (p) => {
            const text = await plainText(p);
            return {
              start: point,
              end: point,
              content: {
                kind: 'fixed-page' as const,
                width: raw.FPDF_GetPageWidth(p),
                height: raw.FPDF_GetPageHeight(p),
                hasText: !!text.blocks.length,
                links: await links(p, doc),
              },
              text,
            };
          },
          s
        );
      },
      layer: (idx, s) => pageOp(idx, layer, s),
      raster: (idx, o, s) => pageOp(idx, (p) => render(p, o), s),
      rasterBlob: async (idx, o, s) => {
        await waitForCanvasBudget(s);
        // Release FPDF_ClosePage before stageBitmap and validate engine budget
        // before creating OffscreenCanvas, then release the queue and scratch
        // buffer synchronously right after putImageData.
        stagingActive = true;
        let staged: ReturnType<typeof stageBitmap>;
        try {
          staged = await operation(async () => {
            const rendered = await withPage(idx, (p) => renderScratch(p, o));
            check(s);
            requireData(!closed, 'PDF 已关闭');
            assertEngineBudget();
            const out = stageBitmap(rendered.raster, rendered.exclusive);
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
          requireData(!closed, 'PDF 已关闭');
        }
        try {
          return await encodeStagedBitmap(staged, s, registerClose);
        } catch (e) {
          releaseBudget();
          if (s?.aborted || closed) throw e;
          // Both PNG encoding and canvas readback failed; re-render directly
          // into an exclusive raster and return BMP without OffscreenCanvas.
          const raster = await pageOp(idx, (p) => render(p, o), s);
          check(s);
          requireData(!closed, 'PDF 已关闭');
          return bmpBlob(raster);
        } finally {
          releaseBudget();
        }
      },
      heapBytes: () => heap().byteLength + getScratchBytes(),
      close,
    };
  } catch (e) {
    close();
    throw e;
  }
}
