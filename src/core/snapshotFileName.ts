import { localize } from '@/base/locales/nls';
import type { WebpageSnapshotFormat } from './documentModels';
function clean(value: string): string {
  return Array.from(value.replace(/[/\\:*?"<>|\p{Cc}]+/gu, ' ').trim())
    .slice(0, 100)
    .join('')
    .trimEnd();
}
export function snapshotFileName(
  title: string,
  original: string | undefined,
  id: string,
  extension: WebpageSnapshotFormat,
): string {
  const stem = clean(title) || clean((original ?? '').replace(/\.[^.]*$/u, '')) || 'webpage-' + id;
  return stem + '.' + extension;
}

export function mediaTypeForExtension(extension: WebpageSnapshotFormat): string {
  switch (extension) {
    case 'html':
      return 'text/html';
    case 'mhtml':
      return 'multipart/related';
    case 'webarchive':
      return 'application/x-webarchive';
  }
}

export function snapshotFormat(fileName: string): WebpageSnapshotFormat {
  const extension = fileName.toLowerCase().split('.').pop();
  if (extension === 'html' || extension === 'htm') return 'html';
  if (extension === 'mhtml' || extension === 'mht') return 'mhtml';
  if (extension === 'webarchive') return 'webarchive';
  throw new Error(localize('error.unsupportedSnapshotFile', { fileName }));
}

export function fallbackTitle(fileName: string): string {
  return fileName.replace(/\.(?:html?|mht(?:ml)?|webarchive)$/i, '') || fileName;
}
