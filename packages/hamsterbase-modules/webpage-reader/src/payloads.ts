export interface SnapshotInlinePayloads {
  readonly prefix: string;
  readonly payloads: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}

const trustedPayloads = new WeakSet<SnapshotInlinePayloads>();

export function collectReferencedPayloads(
  html: string,
  prefix: string,
  entries: readonly [string, Uint8Array<ArrayBuffer>][],
): SnapshotInlinePayloads | undefined {
  if (entries.length === 0 || !html.includes(prefix)) return undefined;
  const source = new Map(entries);
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  let searchFrom = html.indexOf(prefix);
  while (searchFrom !== -1) {
    const end = html.indexOf('__', searchFrom + prefix.length);
    if (end === -1) break;
    const token = html.slice(searchFrom, end + 2);
    const payload = source.get(token);
    if (payload && !kept.has(token)) {
      kept.set(token, payload);
    }
    searchFrom = html.indexOf(prefix, end + 2);
  }
  if (kept.size === 0) return undefined;
  const result: SnapshotInlinePayloads = { prefix, payloads: kept };
  trustedPayloads.add(result);
  return result;
}

/** 解析并清洗网页快照；大文件与复合快照放入后台 Worker 拆出超大内联资源，避免阻塞主线程。 */
export function expandSnapshotBlobParts(
  html: string,
  inlinePayloads?: SnapshotInlinePayloads,
): BlobPart[] {
  if (!inlinePayloads) return [html];
  if (!trustedPayloads.has(inlinePayloads)) throw new Error('Unrecognized snapshot payloads');
  const { prefix, payloads } = inlinePayloads;
  let searchFrom = html.indexOf(prefix);
  if (searchFrom === -1) return [html];

  const parts: BlobPart[] = [];
  let cursor = 0;
  while (searchFrom !== -1) {
    const end = html.indexOf('__', searchFrom + prefix.length);
    if (end === -1) break;
    const tokenEnd = end + 2;
    const token = html.slice(searchFrom, tokenEnd);
    const payload = payloads.get(token);
    if (payload) {
      if (searchFrom > cursor) parts.push(html.slice(cursor, searchFrom));
      parts.push(payload);
      cursor = tokenEnd;
      searchFrom = html.indexOf(prefix, cursor);
    } else {
      searchFrom = html.indexOf(prefix, searchFrom + prefix.length);
    }
  }
  if (cursor < html.length) parts.push(html.slice(cursor));
  return parts;
}
