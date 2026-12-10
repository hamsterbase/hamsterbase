import {
  buildReaderDocumentHtml,
  getCombinedReaderCss,
  resolveRootTheme,
  type PaperTheme,
} from './readerDocumentHtml';

function sanitizeFileName(title: string, extension: string): string {
  const cleaned = title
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
