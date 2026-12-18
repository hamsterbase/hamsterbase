import type { PageLink, RenderPageOptions, TextLayer } from '../types.js';
import type { Raster } from '../core/adapter.js';
import { limit, utf8 } from '../core/common.js';
import type { PdfiumRuntime } from './runtime.js';

type Rect = { x: number; y: number; width: number; height: number };
type WasmFns = Record<string, (...args: number[]) => number>;
const LITTLE_ENDIAN =
  new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;
export function createPageReader(
  runtime: PdfiumRuntime,
  scratch: number,
  invoke: <T>(call: () => T) => Promise<T>,
  maxPixels: number,
  maxEngineBytes = Infinity
) {
  const { api, heap, view, alloc, free } = runtime;
  const raw = api.pdfium.wasmExports as unknown as WasmFns;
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

  function rectWith(
    page: number,
    dv: DataView,
    left: number,
    bottom: number,
    right: number,
    top: number
  ): Rect {
    const resolution = 100000;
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
      height: Math.abs(y1 - y2),
    };
  }
  async function readText(page: number, geometry: boolean) {
    const blocks: { offset: number; text: string }[] = [];
    const textPage = await invoke(() => rawTextLoadPage(page));
    if (!textPage) return { runs: [], blocks };
    try {
      const n = rawCountChars(textPage);
      limit(n <= 250000, 'PDF 单页文字过多');
      const runs: {
        text: string;
        charBoxes: Rect[];
        x: number;
        y: number;
        width: number;
        height: number;
      }[] = [];
      let boxes: Rect[] = [],
        text = '';
      function flush() {
        if (!text) return;
        if (!geometry) {
          blocks.push({ offset: blocks.length, text });
          text = '';
          return;
        }
        let x = 1,
          y = 1,
          r = 0,
          b = 0;
        for (let k = 0; k < boxes.length; k++) {
          const box = boxes[k];
          if (box.x < x) x = box.x;
          if (box.y < y) y = box.y;
          const bx = box.x + box.width;
          const by = box.y + box.height;
          if (bx > r) r = bx;
          if (by > b) b = by;
        }
        runs.push({
          text,
          charBoxes: boxes,
          x,
          y,
          width: r > x ? r - x : 0,
          height: b > y ? b - y : 0,
        });
        boxes = [];
        text = '';
      }
      if (!geometry) {
        for (let i = 0; i < n; i++) {
          const code = rawGetUnicode(textPage, i);
          if (code === 10 || code === 13) {
            if (text) {
              blocks.push({ offset: blocks.length, text });
              text = '';
            }
            continue;
          }
          if (!code || code > 0x10ffff) continue;
          text +=
            code <= 0xffff
              ? String.fromCharCode(code)
              : String.fromCodePoint(code);
        }
        if (text) blocks.push({ offset: blocks.length, text });
        return { runs, blocks };
      }
      let dv = view();
      for (let i = 0; i < n; i++) {
        const code = rawGetUnicode(textPage, i);
        if (code === 10 || code === 13) {
          flush();
          continue;
        }
        if (!code || code > 0x10ffff) continue;
        if (
          !rawGetCharBox(
            textPage,
            i,
            scratch,
            scratch + 8,
            scratch + 16,
            scratch + 24
          )
        )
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
        if (code <= 0xffff) {
          text += String.fromCharCode(code);
          boxes.push(box);
        } else {
          text += String.fromCodePoint(code);
          boxes.push(box, box);
        }
      }
      flush();
      return { runs, blocks };
    } finally {
      rawTextClosePage(textPage);
    }
  }
  async function links(page: number, doc: number) {
    const out: PageLink[] = [];
    view().setInt32(scratch, 0, true);
    while (
      out.length < 4096 &&
      (await invoke(() => rawLinkEnum(page, scratch, scratch + 4)))
    ) {
      const link = view().getUint32(scratch + 4, true),
        action = await invoke(() => rawLinkAction(link));
      const dest =
        (await invoke(() => rawLinkDest(doc, link))) ||
        (action && (await invoke(() => rawActionDest(doc, action))));
      let target: PageLink['target'] | undefined;
      if (dest)
        target = {
          kind: 'page',
          page: (await invoke(() => rawDestPageIndex(doc, dest))) + 1,
        };
      else if (action && (await invoke(() => rawActionType(action))) === 3) {
        const n = await invoke(() => rawActionUriPath(doc, action, 0, 0));
        if (n > 0 && n < 8192) {
          const p = alloc(n);
          try {
            await invoke(() => rawActionUriPath(doc, action, p, n));
            const url = utf8.decode(heap().subarray(p, p + n - 1));
            if (/^(https?:\/\/|mailto:)/i.test(url))
              target = { kind: 'external', url };
          } finally {
            free(p);
          }
        }
      }
      if (
        target &&
        (await invoke(() => rawLinkAnnotRect(link, scratch + 8)))
      ) {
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
          ),
        });
      }
    }
    return out;
  }
  function fillRgba(
    ptr: number,
    stride: number,
    width: number,
    height: number,
    rgba: Uint8ClampedArray<ArrayBuffer>
  ) {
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
        for (let i = 0; i < total; i++) {
          const px = src32[i];
          dst32[i] =
            ((px & 0xff) << 16) |
            (px & 0xff00) |
            ((px >>> 16) & 0xff) |
            0xff000000;
        }
      } else {
        for (let y = 0; y < height; y++) {
          const sBase = y * row32;
          const dBase = y * width;
          for (let x = 0; x < width; x++) {
            const px = src32[sBase + x];
            dst32[dBase + x] =
              ((px & 0xff) << 16) |
              (px & 0xff00) |
              ((px >>> 16) & 0xff) |
              0xff000000;
          }
        }
      }
    } else {
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const a = ptr + y * stride + x * 4,
            b = (y * width + x) * 4;
          rgba[b] = mem[a + 2];
          rgba[b + 1] = mem[a + 1];
          rgba[b + 2] = mem[a];
          rgba[b + 3] = 255;
        }
    }
  }
  async function render(page: number, o: RenderPageOptions): Promise<Raster> {
    const w = rawGetWidth(page),
      h = rawGetHeight(page),
      clip = o.clip || { x: 0, y: 0, width: w, height: h };
    const width = Math.ceil(clip.width * o.scale),
      height = Math.ceil(clip.height * o.scale);
    limit(
      Number.isSafeInteger(width * height) &&
        width > 0 &&
        height > 0 &&
        width * height <= maxPixels,
      'PDF 渲染像素超过预算'
    );
    const bitmap = rawBitmapCreate(width, height, 0);
    limit(bitmap, 'PDF 位图内存不足');
    try {
      rawBitmapFillRect(bitmap, 0, 0, width, height, 0xffffffff);
      await invoke(() =>
        rawRenderBitmap(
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
      const stride = rawBitmapStride(bitmap),
        ptr = rawBitmapBuffer(bitmap);
      const rgba = new Uint8ClampedArray(width * height * 4);
      fillRgba(ptr, stride, width, height, rgba);
      return { width, height, rgba };
    } finally {
      rawBitmapDestroy(bitmap);
    }
  }
  let scratchRgba: Uint8ClampedArray<ArrayBuffer> | undefined;
  async function renderScratch(
    page: number,
    o: RenderPageOptions
  ): Promise<{ raster: Raster; exclusive: boolean }> {
    const w = rawGetWidth(page),
      h = rawGetHeight(page),
      clip = o.clip || { x: 0, y: 0, width: w, height: h };
    const width = Math.ceil(clip.width * o.scale),
      height = Math.ceil(clip.height * o.scale);
    limit(
      Number.isSafeInteger(width * height) &&
        width > 0 &&
        height > 0 &&
        width * height <= maxPixels,
      'PDF 渲染像素超过预算'
    );
    const bitmap = rawBitmapCreate(width, height, 0);
    limit(bitmap, 'PDF 位图内存不足');
    let rgba: Uint8ClampedArray<ArrayBuffer>;
    let exclusive = false;
    try {
      rawBitmapFillRect(bitmap, 0, 0, width, height, 0xffffffff);
      await invoke(() =>
        rawRenderBitmap(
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
      const stride = rawBitmapStride(bitmap),
        ptr = rawBitmapBuffer(bitmap);
      const need = width * height * 4;
      const scratchBudget = Math.min(
        16 * 1024 * 1024,
        Math.max(0, maxEngineBytes - heap().byteLength)
      );
      if (scratchRgba && scratchRgba.byteLength > scratchBudget)
        scratchRgba = undefined;
      if (need <= scratchBudget) {
        if (
          !scratchRgba ||
          scratchRgba.length < need ||
          scratchRgba.length > Math.max(need * 4, 2 * 1024 * 1024)
        )
          scratchRgba = new Uint8ClampedArray(need);
        rgba =
          scratchRgba.length === need
            ? scratchRgba
            : scratchRgba.subarray(0, need);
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
    scratchRgba = undefined;
  }
  async function layer(page: number): Promise<TextLayer> {
    return { runs: (await readText(page, true)).runs };
  }
  async function plainText(page: number) {
    return { blocks: (await readText(page, false)).blocks };
  }
  return {
    layer,
    plainText,
    links,
    render,
    renderScratch,
    scratchBytes,
    releaseScratch,
  };
}
