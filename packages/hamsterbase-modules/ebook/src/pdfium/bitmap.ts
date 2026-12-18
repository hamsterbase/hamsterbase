import type { Raster } from '../core/adapter.js';
import { check, EbookError } from '../core/common.js';

/** A top-down 32-bit BMP. The raster is exclusive to this request. */
export function bmpBlob(raster: Raster): Blob {
  const { width, height, rgba } = raster;
  const header = new Uint8Array(54);
  const view = new DataView(header.buffer);
  header.set([0x42, 0x4d]);
  view.setUint32(2, header.length + rgba.length, true);
  view.setUint32(10, header.length, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, -height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 32, true);
  view.setUint32(34, rgba.length, true);
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    rgba[i] = rgba[i + 2];
    rgba[i + 2] = r;
  }
  return new Blob([header, rgba], { type: 'image/bmp' });
}

export interface StagedBitmap {
  canvas?: OffscreenCanvas;
  context?: OffscreenCanvasRenderingContext2D;
  width: number;
  height: number;
  bytes: number;
  fallback?: Blob;
}

/**
 * Synchronously copy RGBA pixels out of a possibly-shared scratch buffer into
 * an owned OffscreenCanvas (or owned fallback BMP Blob) so the caller can
 * immediately release/reuse the scratch buffer before async PNG encoding runs.
 */
export function stageBitmap(raster: Raster, exclusive = true): StagedBitmap {
  const { width, height, rgba } = raster;
  if (typeof OffscreenCanvas !== 'undefined') {
    let canvas: OffscreenCanvas | undefined;
    try {
      canvas = new OffscreenCanvas(width, height);
      // PDFium renders onto an opaque page and page.ts sets every alpha to 255.
      const context = canvas.getContext('2d', { alpha: false });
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
    ),
  };
}

export function releaseStagedBitmap(staged: StagedBitmap) {
  if (staged.canvas) staged.canvas.width = staged.canvas.height = 0;
}

export function encodeStagedBitmap(
  staged: StagedBitmap,
  signal?: AbortSignal,
  registerClose?: (fn: () => void) => () => void
): Promise<Blob> {
  if (staged.fallback) {
    check(signal);
    return Promise.resolve(staged.fallback);
  }
  const { canvas, context, width, height } = staged;
  if (!canvas || !context)
    return Promise.reject(new Error('Staged bitmap missing canvas'));
  return new Promise<Blob>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
      unregisterClose?.();
      canvas.width = canvas.height = 0;
    };
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const succeed = (blob: Blob) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(blob);
    };
    const onAbort = () => fail(new EbookError('aborted', '操作已取消'));
    const onClose = () => fail(new EbookError('corrupted', 'PDF 已关闭'));
    const unregisterClose = registerClose?.(onClose);
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    let pngPromise: Promise<Blob>;
    try {
      pngPromise = canvas.convertToBlob({ type: 'image/png' });
    } catch (err) {
      pngPromise = Promise.reject(err);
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
        // Some workers expose OffscreenCanvas without a working PNG encoder.
        try {
          const image = context.getImageData(0, 0, width, height);
          succeed(bmpBlob({ width, height, rgba: image.data }));
        } catch (err) {
          fail(err);
        }
      }
    );
  });
}

export async function bitmapBlob(
  raster: Raster,
  exclusive = true
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const { width, height, rgba } = raster;
    let canvas: OffscreenCanvas | undefined;
    try {
      canvas = new OffscreenCanvas(width, height);
      // PDFium renders onto an opaque page and page.ts sets every alpha to 255.
      const context = canvas.getContext('2d', { alpha: false });
      if (context) {
        context.putImageData(new ImageData(rgba, width, height), 0, 0);
        return await canvas.convertToBlob({ type: 'image/png' });
      }
    } catch {
      // Some workers expose OffscreenCanvas without a working PNG encoder.
    } finally {
      // Discard the backing store before the next tile is rendered.
      if (canvas) canvas.width = canvas.height = 0;
    }
  }
  return bmpBlob(
    exclusive
      ? raster
      : { width: raster.width, height: raster.height, rgba: raster.rgba.slice() }
  );
}
