import { parseSnapshot } from '@hamsterbase-vendor/snapshot-to-html/parse';
import type { WebpageFileType } from '@/core/documentModels';

export function snapshotHtml(bytes: Uint8Array, format: WebpageFileType) {
  const { main, createdAt } = parseSnapshot(new Uint8Array(bytes).buffer, format);
  return { html: main.data.value, sourceUrl: main.url, createdAt };
}
