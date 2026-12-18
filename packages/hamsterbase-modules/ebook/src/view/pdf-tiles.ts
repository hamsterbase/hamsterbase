import type { Book, MemoryBudgets, PageCrop } from '../types.js';
import type { pdfGeometry } from './pdf-layout.js';
import { limit } from '../core/common.js';

interface Tile {
  image: HTMLImageElement;
  url: string;
  bytes: number;
}

/** The page and its children use original PDF coordinates. CSS scales the
 * existing tiles immediately. Swap in a complete visible set after decoding. */
export function pdfTiles(
  book: Book,
  id: string,
  el: HTMLElement,
  port: HTMLElement,
  size: { width: number; height: number },
  budgets: Required<MemoryBudgets>,
  account: (bytes: number) => void
) {
  const shown = new Map<string, Tile>();
  let disposed = false,
    decoding = 0;
  function release(tile: Tile) {
    tile.image.remove();
    URL.revokeObjectURL(tile.url);
    account(-tile.bytes);
  }
  const available =
    budgets.viewDecodedImageBytes /
    Math.max(1, Math.min(5, budgets.viewMountedShards));
  // Use the same crop and tile grid before and after mounting. Measuring the
  // scaled DOM would introduce rounding differences between the two passes.
  let page: ReturnType<typeof pdfGeometry>;
  function fit(geometry: typeof page) {
    page = geometry;
    Object.assign(el.style, {
      left: page.left + 'px',
      top: page.top + 'px',
      transform: 'scale(' + page.scale + ')',
    });
  }
  async function refresh(
    signal: AbortSignal,
    mode: 'visible' | 'retain' | 'prepare' = 'visible'
  ) {
    const prepare = mode === 'prepare';
    if (disposed || signal.aborted || (!prepare && !el.isConnected)) return;
    const viewport = port.getBoundingClientRect();
    const actual = el.isConnected
      ? el.parentElement!.getBoundingClientRect()
      : undefined;
    const visible =
      actual &&
      Math.min(actual.bottom, viewport.bottom) -
        Math.max(actual.top, viewport.top) >=
        0.5 &&
      Math.min(actual.right, viewport.right) -
        Math.max(actual.left, viewport.left) >=
        0.5;
    if (mode === 'retain' && !visible) return;
    // A turn starts at the crop origin. Scroll offsets can round by half
    // a CSS pixel, which should not pull in another whole row of tiles.
    const snap = (n: number) => (Math.abs(n) < 0.5 ? 0 : n);
    const dx = prepare ? 0 : snap(viewport.left - actual!.left);
    const dy = prepare ? 0 : snap(viewport.top - actual!.top);
    const { scale } = page;
    const screenArea = Math.max(
      1,
      Math.min(page.width, viewport.width) *
        Math.min(page.height, viewport.height)
    );
    // Reserve room for two generations and the partially visible edge tiles.
    const density = Math.min(
      2,
      window.devicePixelRatio || 1,
      Math.sqrt(available / (screenArea * 32))
    );
    const pixels = scale * density;
    const edge = Math.min(
      1024,
      Math.floor(Math.sqrt(Math.min(budgets.pdfRenderPixels, available / 8))) -
        1
    );
    limit(edge >= 1 && pixels > 0, 'PDF 显示预算不足');
    const extent = (pageLength: number, viewportLength: number) =>
      pageLength <= viewportLength + 0.01
        ? edge
        : Math.min(
            edge,
            Math.max(1, Math.ceil((viewportLength * density) / 2))
          );
    const fullW = Math.ceil(size.width * pixels);
    const fullH = Math.ceil(size.height * pixels);
    // 整页落在视口内且总像素不超过单瓦片预算时一次渲染，避免竖屏页面尾部多切出一张薄瓦片。
    const singleTile =
      page.width <= viewport.width + 0.01 &&
      page.height <= viewport.height + 0.01 &&
      fullW > 0 &&
      fullH > 0 &&
      fullW <= 2048 &&
      fullH <= 2048 &&
      fullW * fullH <= edge * edge;
    const tileW = singleTile
        ? Math.max(edge, fullW)
        : extent(page.width, viewport.width),
      tileH = singleTile
        ? Math.max(edge, fullH)
        : extent(page.height, viewport.height);
    const left = Math.max(dx, 0) - page.left;
    const top = Math.max(dy, 0) - page.top;
    const right = Math.min(dx + viewport.width, page.clipWidth) - page.left;
    const bottom = Math.min(dy + viewport.height, page.clipHeight) - page.top;
    const wanted = new Map<string, PageCrop>();
    if ((prepare || visible) && right > left && bottom > top) {
      for (
        let y = Math.floor((top * density) / tileH);
        y < Math.ceil((bottom * density) / tileH);
        y++
      ) {
        for (
          let x = Math.floor((left * density) / tileW);
          x < Math.ceil((right * density) / tileW);
          x++
        ) {
          const a = Math.max((x * tileW) / pixels, -page.left / scale, 0);
          const b = Math.max((y * tileH) / pixels, -page.top / scale, 0);
          const w =
            Math.min(
              ((x + 1) * tileW) / pixels,
              (page.clipWidth - page.left) / scale,
              size.width
            ) - a;
          const h =
            Math.min(
              ((y + 1) * tileH) / pixels,
              (page.clipHeight - page.top) / scale,
              size.height
            ) - b;
          if (w > 0 && h > 0)
            wanted.set([pixels, a, b, w, h].join(','), {
              x: a,
              y: b,
              width: w,
              height: h,
            });
        }
      }
    }
    const staged = new Map<string, Tile>();
    try {
      for (const [key, clip] of wanted) {
        if (shown.has(key)) continue;
        const blob = await book.renderPageBlob(
          id,
          { scale: pixels, clip },
          signal
        );
        if (disposed || signal.aborted) return;
        const image = el.ownerDocument.createElement('img');
        const tile = { image, url: URL.createObjectURL(blob), bytes: 0 };
        decoding++;
        staged.set(key, tile);
        image.dataset.pdfTile = key;
        image.alt = '';
        image.draggable = false;
        image.src = tile.url;
        await image.decode();
        tile.bytes = image.naturalWidth * image.naturalHeight * 4;
        account(tile.bytes);
        if (disposed || signal.aborted) return;
        Object.assign(image.style, {
          left: clip.x + 'px',
          top: clip.y + 'px',
          width: clip.width + 'px',
          height: clip.height + 'px',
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
    },
  };
}
