import type { BookFormat, EbookSource, Reader } from '@hamsterbase-modules/ebook';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { ebookAssetsBaseUrl, loadEbookSdk } from './ebookSource';

const MEDIA_TYPES = {
  epub: 'application/epub+zip',
  pdf: 'application/pdf',
  mobi: 'application/x-mobipocket-ebook',
  azw3: 'application/vnd.amazon.ebook',
  txt: 'text/plain',
} as const;
export const EBOOK_FILE_ACCEPT = [
  ...Object.keys(MEDIA_TYPES).map((ext) => '.' + ext),
  ...Object.values(MEDIA_TYPES),
].join(',');
const COVER_MAX_WIDTH = 480;
const COVER_MAX_HEIGHT = 720;

export function ebookMediaType(file: Pick<File, 'name'>): string | undefined {
  const extension = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase();
  return extension && Object.prototype.hasOwnProperty.call(MEDIA_TYPES, extension)
    ? MEDIA_TYPES[extension as keyof typeof MEDIA_TYPES]
    : undefined;
}

export function ebookErrorMessage(error: unknown): string {
  if (error instanceof Error && 'code' in error) {
    switch (error.code) {
      case 'drm':
        return localize('ebook.error.drm');
      case 'corrupted':
        return localize('ebook.error.corrupted');
      case 'unknown-format':
      case 'unsupported':
        return localize('ebook.error.unsupported');
    }
  }
  return errorMessage(error);
}

export interface ParsedEbookMetadata {
  readonly title: string;
  readonly authors: readonly string[];
  readonly fileType: BookFormat;
  readonly layout: 'fixed' | 'reflowable';
  readonly language?: string;
  readonly publisher?: string;
  readonly description?: string;
  readonly publishedAt?: string;
}

export interface ParsedEbookFile {
  readonly metadata: ParsedEbookMetadata;
  readonly cover?: { readonly bytes: Uint8Array; readonly mediaType: string };
}

function fallbackTitle(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || fileName;
}

async function shrinkCover(blob: Blob): Promise<Blob | undefined> {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, COVER_MAX_WIDTH / bitmap.width, COVER_MAX_HEIGHT / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    }
    bitmap.close();
    return await new Promise<Blob | undefined>((resolve) =>
      canvas.toBlob((result) => resolve(result ?? undefined), 'image/jpeg', 0.86),
    );
  } catch {
    return blob.size < 2 * 1024 * 1024 ? blob : undefined;
  }
}

/** PDF 没有独立封面，用隐藏的阅读器渲染首页预览作为封面。 */
async function renderPdfCover(source: EbookSource): Promise<Blob | undefined> {
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText =
    'position:fixed;left:-10000px;top:0;width:600px;height:800px;visibility:hidden;pointer-events:none';
  document.body.append(container);
  let reader: Reader | undefined;
  try {
    const { createReader } = await loadEbookSdk();
    reader = createReader({
      source,
      container,
      assetsBaseUrl: ebookAssetsBaseUrl(),
      settings: { mode: 'single', pdf: { prerenderPages: 0 } },
    });
    await reader.whenReady();
    return await reader.getPagePreview(1, {
      maxWidth: COVER_MAX_WIDTH,
      maxHeight: COVER_MAX_HEIGHT,
    });
  } catch {
    return undefined;
  } finally {
    await reader?.dispose().catch(() => undefined);
    container.remove();
  }
}

function trimmed(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

export async function parseEbookFile(source: EbookSource): Promise<ParsedEbookFile> {
  const { getBookInfo } = await loadEbookSdk();
  const info = await getBookInfo({ source, assetsBaseUrl: ebookAssetsBaseUrl() });
  const rawCover = info.cover ?? (info.format === 'pdf' ? await renderPdfCover(source) : undefined);
  const cover = rawCover && (await shrinkCover(rawCover));
  return {
    metadata: {
      title: info.title.trim() || fallbackTitle(source.fileName),
      authors: info.authors.map((author) => author.trim()).filter(Boolean),
      fileType: info.format,
      layout: info.layout,
      language: trimmed(info.language),
      publisher: trimmed(info.publisher),
      description: trimmed(info.description),
      publishedAt: trimmed(info.publishedAt),
    },
    cover: cover && {
      bytes: new Uint8Array(await cover.arrayBuffer()),
      mediaType: cover.type || 'image/jpeg',
    },
  };
}
