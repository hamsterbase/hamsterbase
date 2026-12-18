import type { WebpageSnapshotFormat } from '@hamsterbase/domain';
import { parseSnapshot } from '@hamsterbase-modules/snapshot-parser/parse';
export function snapshotHtml(bytes: Uint8Array, format: WebpageSnapshotFormat) {
  const { main, createdAt } = parseSnapshot(new Uint8Array(bytes).buffer, format);
  return { html: main.data.value, sourceUrl: main.url, createdAt };
}
