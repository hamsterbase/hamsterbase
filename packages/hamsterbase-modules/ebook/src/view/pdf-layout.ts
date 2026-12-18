import type { PageCrop, PdfLayoutOptions, ReadingMode } from '../types.js';
import { requireData } from '../core/common.js';

const fullPage: PageCrop = { x: 0, y: 0, width: 1, height: 1 };
function fitMode(options: PdfLayoutOptions, mode: ReadingMode) {
  return options.fit ?? (mode === 'paginated' ? 'page' : 'width');
}

// Compare the effective geometry, independent of property order or defaults.
export function pdfLayoutKey(options: PdfLayoutOptions, mode: ReadingMode) {
  const rect = ({ x, y, width, height }: PageCrop) => [x, y, width, height];
  const crop = options.crop ?? fullPage;
  return JSON.stringify([
    fitMode(options, mode),
    options.prerenderPages ?? 2,
    rect(options.oddCrop ?? crop),
    rect(options.evenCrop ?? crop),
  ]);
}

export function validatePdfLayout(options: PdfLayoutOptions) {
  requireData(
    options.fit === undefined ||
      options.fit === 'page' ||
      options.fit === 'width',
    '未知 PDF 页面适配方式'
  );
  const count = options.prerenderPages ?? 2;
  requireData(
    Number.isInteger(count) && count >= 0 && count <= 4,
    'PDF 预渲染页数应为 0 到 4 的整数'
  );
  for (const crop of [options.crop, options.oddCrop, options.evenCrop]) {
    if (!crop) continue;
    requireData(
      [crop.x, crop.y, crop.width, crop.height].every(Number.isFinite) &&
        crop.x >= 0 &&
        crop.y >= 0 &&
        crop.width > 0 &&
        crop.height > 0 &&
        crop.x + crop.width <= 1 + 1e-9 &&
        crop.y + crop.height <= 1 + 1e-9,
      'PDF 裁切框必须位于原页内'
    );
  }
  return options;
}
export function pdfGeometry(
  page: number,
  source: { width: number; height: number },
  viewport: { width: number; height: number },
  options: PdfLayoutOptions,
  mode: ReadingMode,
  zoom: number
) {
  const crop =
    (page % 2 ? options.oddCrop : options.evenCrop) ?? options.crop ?? fullPage;
  const widthFit = viewport.width / (source.width * crop.width);
  const fit = fitMode(options, mode);
  const scale =
    zoom *
    (fit === 'width'
      ? widthFit
      : Math.min(widthFit, viewport.height / (source.height * crop.height)));
  const width = source.width * scale,
    height = source.height * scale;
  return {
    scale,
    width,
    height,
    clipWidth: width * crop.width,
    clipHeight: height * crop.height,
    left: -width * crop.x,
    top: -height * crop.y,
  };
}
