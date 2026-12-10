import { localize } from '@/base/locales/nls';
import {
  SnapshotDocument,
  type ParsedSnapshot,
  type SnapshotFormat,
} from '@hamsterbase-vendor/snapshot-to-html';
import { transformSnapshot } from '@hamsterbase-vendor/snapshot-to-html/transform';

const DIRECT_HTML_BYTE_LIMIT = 256 * 1024;

export interface SnapshotInlinePayloads {
  readonly prefix: string;
  readonly payloads: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
}

export interface SnapshotPreviewResult {
  readonly safePreviewHtml: string;
  readonly inlinePayloads?: SnapshotInlinePayloads;
}

interface WorkerResponse {
  readonly id: number;
  readonly snapshot?: ParsedSnapshot;
  readonly prefix?: string;
  readonly entries?: [string, Uint8Array<ArrayBuffer>][];
  readonly error?: string;
}

let parseWorker: Worker | undefined;
let workerUnavailable = false;
let nextRequestId = 0;
const pendingRequests = new Map<
  number,
  {
    resolve: (response: WorkerResponse) => void;
    reject: (error: Error) => void;
  }
>();

function resetWorker(worker: Worker, error: Error): void {
  if (parseWorker !== worker) return;
  parseWorker = undefined;
  worker.terminate();
  for (const pending of pendingRequests.values()) pending.reject(error);
  pendingRequests.clear();
}

async function ensureWorker(): Promise<Worker | undefined> {
  if (workerUnavailable || typeof Worker === 'undefined') return undefined;
  if (parseWorker) return parseWorker;
  try {
    // 使用 Blob worker，支持 iOS 与 Electron 的应用自定义协议。
    const { default: SnapshotParseWorker } = await import('./snapshotParse.worker?worker&inline');
    if (parseWorker) return parseWorker;
    const worker = new SnapshotParseWorker();
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      const pending = pendingRequests.get(data.id);
      if (!pending) return;
      pendingRequests.delete(data.id);
      if (data.error) pending.reject(new Error(localize('error.unknown', { reason: data.error })));
      else pending.resolve(data);
    };
    worker.onerror = (event) => {
      const error = event.message
        ? new Error(localize('error.unknown', { reason: event.message }))
        : new Error(localize('library.webpageLoadFailed'));
      resetWorker(worker, error);
    };
    worker.onmessageerror = () => {
      resetWorker(worker, new Error(localize('library.webpageLoadFailed')));
    };
    parseWorker = worker;
    return worker;
  } catch {
    workerUnavailable = true;
    return undefined;
  }
}

function serializeDocument(document: Document): string {
  const doctype = document.doctype
    ? new XMLSerializer().serializeToString(document.doctype)
    : '<!DOCTYPE html>';
  return `${doctype}\n${document.documentElement.outerHTML}`;
}

function toStandaloneBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength &&
    bytes.buffer instanceof ArrayBuffer
  ) {
    return bytes.buffer;
  }
  return bytes.slice().buffer;
}

const trustedPayloads = new WeakSet<SnapshotInlinePayloads>();

function collectReferencedPayloads(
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
export async function renderSnapshotPreview(
  bytes: Uint8Array,
  format: SnapshotFormat,
  isCurrent?: () => boolean,
): Promise<SnapshotPreviewResult | undefined> {
  if (format === 'html' && bytes.byteLength < DIRECT_HTML_BYTE_LIMIT) {
    const parsed = SnapshotDocument.from(toStandaloneBuffer(bytes), { format });
    return { safePreviewHtml: parsed.toHtml() };
  }

  const worker = await ensureWorker();
  if (isCurrent && !isCurrent()) return undefined;
  if (!worker) {
    const parsed = SnapshotDocument.from(toStandaloneBuffer(bytes), { format });
    return { safePreviewHtml: parsed.toHtml() };
  }

  const buffer = toStandaloneBuffer(bytes);
  const id = ++nextRequestId;
  const response = await new Promise<WorkerResponse>((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject });
    try {
      worker.postMessage({ id, bytes: buffer, format }, [buffer]);
    } catch (error) {
      pendingRequests.delete(id);
      reject(error instanceof Error ? error : new Error(localize('library.webpageLoadFailed')));
    }
  });
  if (isCurrent && !isCurrent()) return undefined;
  if (!response.snapshot) throw new Error(localize('library.webpageLoadFailed'));
  const document = transformSnapshot(response.snapshot);
  const safePreviewHtml = serializeDocument(document);
  const inlinePayloads =
    response.prefix && response.entries
      ? collectReferencedPayloads(safePreviewHtml, response.prefix, response.entries)
      : undefined;
  return { safePreviewHtml, inlinePayloads };
}

/** 将模板 HTML 中的内联资源占位符按原始字节切片展开为 BlobPart，避免拼接超大字符串。 */
export function expandSnapshotBlobParts(
  html: string,
  inlinePayloads?: SnapshotInlinePayloads,
): BlobPart[] {
  if (!inlinePayloads) return [html];
  if (!trustedPayloads.has(inlinePayloads)) throw new Error(localize('library.webpageLoadFailed'));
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
