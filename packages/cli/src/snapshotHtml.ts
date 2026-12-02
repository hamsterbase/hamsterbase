import { parseSnapshot } from '@hamsterbase-vendor/snapshot-to-html/parse';
import type { WebpageSnapshotFormat } from '@/core/documentModels';

export function snapshotHtml(bytes: Uint8Array, format: WebpageSnapshotFormat) {
  const { main, createdAt } = parseSnapshot(new Uint8Array(bytes).buffer, format);
  return { html: main.data.value, sourceUrl: main.url, createdAt };
}
