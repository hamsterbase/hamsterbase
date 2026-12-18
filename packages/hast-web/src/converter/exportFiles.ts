import { strToU8, zipSync, type Zippable } from 'fflate';
import { formatMarkdownWithFrontmatter } from './astToMarkdown';
import type { ConversionResult } from './parseSnapshotInput';
import {
  buildReaderDocumentHtml,
  getCombinedReaderCss,
  resolveRootTheme,
  type PaperTheme,
} from './readerDocumentHtml';

function sanitizeFileName(title: string, extension: string): string {
  const cleaned = title
    .replace(/[\u200b-\u200d\ufeff]+/g, '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return `${cleaned || 'webpage-snapshot'}.${extension}`;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadMarkdownFile(markdown: string, title: string): void {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, sanitizeFileName(title, 'md'));
}

interface ExtractedAsset {
  readonly bytes: Uint8Array;
  readonly extension: string;
}

const MIME_TO_EXTENSION: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/apng': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/tiff': 'tiff',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

const COMPRESSIBLE_EXTENSIONS = new Set(['svg', 'bmp', 'ico', 'tiff']);

function mimeToExtension(mime: string): string | undefined {
  const normalized = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!normalized) return undefined;
  const known = MIME_TO_EXTENSION[normalized];
  if (known) return known;
  if (normalized.startsWith('image/')) {
    const subtype = normalized.slice('image/'.length).replace(/\+.*$/, '');
    if (/^[a-z0-9]{2,8}$/.test(subtype)) return subtype;
  }
  return undefined;
}

function sniffImageExtension(bytes: Uint8Array): string | undefined {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpg';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return 'gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'bmp';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x01 &&
    bytes[3] === 0x00
  ) {
    return 'ico';
  }
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx') {
      return 'heic';
    }
    if (brand === 'mif1' || brand === 'msf1') return 'heif';
  }
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, 256))
    .trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return 'svg';
  }
  return undefined;
}

function decodeBase64ToBytes(encoded: string): Uint8Array | null {
  const cleaned = encoded.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned) return null;
  const remainder = cleaned.length % 4;
  if (remainder === 1) return null;
  const padded = remainder === 0 ? cleaned : `${cleaned}${'='.repeat(4 - remainder)}`;
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeDataUrlAsset(url: string): ExtractedAsset | null {
  if (!/^data:/i.test(url)) return null;
  const commaIndex = url.indexOf(',');
  if (commaIndex < 0) return null;

  const header = url.slice(5, commaIndex);
  const payload = url.slice(commaIndex + 1);
  const parts = header
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);

  const firstPart = parts[0] ?? '';
  const mime = firstPart && !firstPart.includes('=') && firstPart.includes('/') ? firstPart : '';
  const isBase64 = parts.some((part) => part.toLowerCase() === 'base64');

  let bytes: Uint8Array | null;
  if (isBase64) {
    bytes = decodeBase64ToBytes(payload);
  } else {
    let decodedText = payload;
    try {
      decodedText = decodeURIComponent(payload);
    } catch {
      // 未百分号编码的原始 SVG 等文本 data URL 直接按原文写入。
    }
    bytes = strToU8(decodedText);
  }

  if (!bytes || bytes.length === 0) return null;
  const extension = mimeToExtension(mime) ?? sniffImageExtension(bytes);
  if (!extension) return null;
  return { bytes, extension };
}

async function fetchExternalImageAsset(url: string): Promise<ExtractedAsset | null> {
  if (!/^(?:https?|blob):/i.test(url)) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, { mode: 'cors', signal: controller.signal });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0) return null;
    const contentType = response.headers.get('content-type') ?? '';
    const extension = mimeToExtension(contentType) ?? sniffImageExtension(bytes);
    if (!extension) return null;
    return { bytes, extension };
  } catch {
    // 跨域或离线无法拉取的外链图片保留原链接，不阻断压缩包导出。
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveImageAsset(url: string): Promise<ExtractedAsset | null> {
  if (/^data:/i.test(url)) {
    return decodeDataUrlAsset(url);
  }
  return fetchExternalImageAsset(url);
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = Array.from<R>({ length: items.length });
  let cursor = 0;
  const workerCount = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await worker(items[index]!, index);
      }
    }),
  );
  return results;
}

export interface ExportMarkdownZipOptions {
  readonly result: ConversionResult;
  readonly includeFrontmatter: boolean;
}

export interface ExportMarkdownZipResult {
  readonly fileName: string;
  readonly imageCount: number;
}

export async function buildMarkdownZipArchive(
  options: ExportMarkdownZipOptions,
): Promise<ExportMarkdownZipResult & { readonly zipBytes: Uint8Array<ArrayBuffer> }> {
  const { result, includeFrontmatter } = options;

  const uniqueUrls: string[] = [];
  const seen = new Set<string>();
  result.renderMarkdown((url) => {
    const trimmed = url.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      uniqueUrls.push(trimmed);
    }
    return url;
  });

  const resolvedAssets = await mapWithConcurrency(uniqueUrls, 6, resolveImageAsset);
  const extractedCount = resolvedAssets.filter(Boolean).length;
  const padWidth = Math.max(2, String(extractedCount).length);

  const urlToRelativePath = new Map<string, string>();
  const zipEntries: Zippable = {};
  let imageIndex = 0;

  const zipEntryMeta = {
    // Info-ZIP（macOS/Linux unzip）在 os=0（MS-DOS）下会按 CP437 解析非 ASCII 文件名；声明 Unix（os=3）并写入 0644 权限可同时兼容 UTF-8 文件名与正常读权限。
    os: 3,
    attrs: (0o100644 << 16) >>> 0,
  };

  for (let i = 0; i < uniqueUrls.length; i += 1) {
    const asset = resolvedAssets[i];
    if (!asset) continue;
    imageIndex += 1;
    const relativePath = `assets/image-${String(imageIndex).padStart(padWidth, '0')}.${asset.extension}`;
    urlToRelativePath.set(uniqueUrls[i]!, relativePath);
    // 已压缩位图采用存储模式避免重复压缩开销，SVG 等可压缩格式使用默认 deflate。
    const level = COMPRESSIBLE_EXTENSIONS.has(asset.extension) ? 6 : 0;
    zipEntries[relativePath] = [asset.bytes, { ...zipEntryMeta, level }];
  }

  const rewrittenBody = result.renderMarkdown((url) => {
    const trimmed = url.trim();
    return urlToRelativePath.get(trimmed) ?? url;
  });
  const finalMarkdown = formatMarkdownWithFrontmatter(
    rewrittenBody,
    {
      title: result.title,
      author: result.author,
      publishedAt: result.publishedAt,
      sourceUrl: result.sourceUrl,
      tags: result.tags,
    },
    includeFrontmatter,
  );

  const markdownFileName = sanitizeFileName(result.title, 'md');
  const zipFileName = sanitizeFileName(result.title, 'zip');
  zipEntries[markdownFileName] = [strToU8(finalMarkdown), { ...zipEntryMeta, level: 6 }];

  const zipBytes = zipSync(zipEntries, zipEntryMeta);
  return {
    zipBytes,
    fileName: zipFileName,
    imageCount: imageIndex,
  };
}

export async function exportMarkdownZip(
  options: ExportMarkdownZipOptions,
): Promise<ExportMarkdownZipResult> {
  const { zipBytes, fileName, imageCount } = await buildMarkdownZipArchive(options);
  const blob = new Blob([zipBytes], { type: 'application/zip' });
  triggerBlobDownload(blob, fileName);
  return { fileName, imageCount };
}

async function waitForImages(doc: Document): Promise<void> {
  const images = [...doc.querySelectorAll('img')];
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          window.setTimeout(done, 4000);
        }),
    ),
  );
}

async function inlineExternalImagesForSvg(doc: Document): Promise<void> {
  const images = [...doc.querySelectorAll('img')];
  await Promise.all(
    images.map(async (img) => {
      const src = img.getAttribute('src')?.trim();
      if (!src || src.startsWith('data:')) return;
      try {
        const response = await fetch(src, { mode: 'cors' });
        if (!response.ok) throw new Error('Image fetch failed');
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => resolve(String(reader.result)), { once: true });
          reader.addEventListener('error', () => reject(new Error('FileReader failed')), {
            once: true,
          });
          reader.readAsDataURL(blob);
        });
        img.setAttribute('src', dataUrl);
      } catch {
        // 外链图片禁止跨域读取时移除引用，避免 SVG foreignObject 污染 Canvas 导致整张 PNG 导出失败。
        img.removeAttribute('src');
      }
    }),
  );
}

export interface ExportPngOptions {
  readonly bodyHtml: string;
  readonly title: string;
  readonly lang?: string;
  readonly paperTheme: PaperTheme;
  readonly widthPx: number;
  readonly creditText?: string;
}

export interface ExportPngResult {
  readonly clamped: boolean;
  readonly width: number;
  readonly height: number;
}

export async function exportReaderPng(options: ExportPngOptions): Promise<ExportPngResult> {
  const frameWidth = options.widthPx;
  const maxWidthPx = Math.max(480, frameWidth - 64);
  const html = buildReaderDocumentHtml({
    bodyHtml: options.bodyHtml,
    lang: options.lang,
    paperTheme: options.paperTheme,
    maxWidthPx,
    creditText: options.creditText,
  });

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${frameWidth}px;height:1200px;border:0;visibility:hidden;pointer-events:none;`;
  document.body.append(iframe);

  try {
    await new Promise<void>((resolve) => {
      iframe.addEventListener('load', () => resolve(), { once: true });
      iframe.srcdoc = html;
    });
    const frameDoc = iframe.contentDocument;
    if (!frameDoc) throw new Error('Preview document unavailable');

    await waitForImages(frameDoc);
    await inlineExternalImagesForSvg(frameDoc);
    if (frameDoc.fonts?.ready) {
      await frameDoc.fonts.ready;
    }

    const totalHeight = Math.max(
      240,
      Math.ceil(Math.max(frameDoc.body.scrollHeight, frameDoc.documentElement.scrollHeight)),
    );
    const theme = resolveRootTheme(options.paperTheme);
    const rootStyle = frameDoc.defaultView?.getComputedStyle(frameDoc.documentElement);
    const canvasBg = rootStyle?.getPropertyValue('--hb-canvas').trim() || '#ffffff';

    const serializer = new XMLSerializer();
    const clonedBody = frameDoc.body.cloneNode(true) as HTMLBodyElement;
    clonedBody.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    const serializedBody = serializer.serializeToString(clonedBody);

    const safeCss = getCombinedReaderCss().replace(/]]>/g, ']]]]><![CDATA[>');
    const inlineVars = [
      '--hb-reader-font-size:16px',
      '--hb-reader-line-height:1.75',
      `--hb-reader-max-width:${maxWidthPx}px`,
      '--hb-reader-padding-inline:32px',
    ].join(';');

    // SVG 中 :root 指向 <svg> 元素，因此在 <svg> 同步写入 data-theme 与 data-reader-theme，确保所有纸张主题变量生效。
    const svgMarkup = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${frameWidth}" height="${totalHeight}" viewBox="0 0 ${frameWidth} ${totalHeight}" data-theme="${theme}" data-reader-theme="${options.paperTheme}" style="${inlineVars}">`,
      `<style><![CDATA[${safeCss}]]></style>`,
      `<rect width="100%" height="100%" fill="${canvasBg}" />`,
      `<foreignObject x="0" y="0" width="${frameWidth}" height="${totalHeight}">`,
      `<div xmlns="http://www.w3.org/1999/xhtml" data-theme="${theme}" data-reader-theme="${options.paperTheme}" data-hb-translate-mode="off" style="${inlineVars};background:${canvasBg};min-height:${totalHeight}px;">`,
      serializedBody,
      '</div>',
      '</foreignObject>',
      '</svg>',
    ].join('');

    // Chromium 中经 blob: 加载的含 <foreignObject> SVG 会污染 Canvas，使用 data: URL 可正常导出 PNG。
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;

    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.addEventListener('load', () => resolve(img), { once: true });
      img.addEventListener('error', () => reject(new Error('SVG rasterization failed')), {
        once: true,
      });
      img.src = svgDataUrl;
    });

    const maxCanvasPixels = 16000;
    const desiredScale = Math.min(window.devicePixelRatio || 2, 2);
    const scale =
      totalHeight * desiredScale > maxCanvasPixels ? maxCanvasPixels / totalHeight : desiredScale;
    const clamped = scale < desiredScale;

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(frameWidth * scale));
    canvas.height = Math.max(1, Math.round(totalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = canvasBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(image, 0, 0, frameWidth, totalHeight);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG encoding failed'));
      }, 'image/png');
    });
    triggerBlobDownload(pngBlob, sanitizeFileName(options.title, 'png'));
    return { clamped, width: canvas.width, height: canvas.height };
  } finally {
    iframe.remove();
  }
}

export async function exportReaderPdf(options: {
  readonly bodyHtml: string;
  readonly lang?: string;
  readonly paperTheme: PaperTheme;
  readonly maxWidthPx: number;
  readonly creditText?: string;
}): Promise<void> {
  const html = buildReaderDocumentHtml({
    bodyHtml: options.bodyHtml,
    lang: options.lang,
    paperTheme: options.paperTheme,
    maxWidthPx: options.maxWidthPx,
    creditText: options.creditText,
  });

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.append(iframe);

  await new Promise<void>((resolve) => {
    iframe.addEventListener('load', () => resolve(), { once: true });
    iframe.srcdoc = html;
  });

  const frameWin = iframe.contentWindow;
  const frameDoc = iframe.contentDocument;
  if (!frameWin || !frameDoc) {
    iframe.remove();
    throw new Error('PRINT_UNAVAILABLE');
  }

  await waitForImages(frameDoc);
  if (frameDoc.fonts?.ready) {
    await frameDoc.fonts.ready;
  }

  const cleanup = () => iframe.remove();
  frameWin.addEventListener('afterprint', cleanup, { once: true });
  frameWin.focus();
  frameWin.print();
  window.setTimeout(cleanup, 60_000);
}
