import {
  collectReferencedPayloads,
  type SnapshotInlinePayloads,
} from '@hamsterbase-modules/webpage-reader';
import { localize } from '@/base/locales/nls';
import {
  SnapshotDocument,
  type ParsedSnapshot,
  type SnapshotFormat,
} from '@hamsterbase-modules/snapshot-parser';
import { transformSnapshot } from '@hamsterbase-modules/snapshot-parser/transform';

const DIRECT_HTML_BYTE_LIMIT = 256 * 1024;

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
