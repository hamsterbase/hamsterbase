import type { SnapshotInlinePayloads } from './payloads.js';
import { createReaderFrameUrl } from './readerFrame.js';
import {
  ReadingProgressController,
  type ReadingProgressHost,
} from './readingProgressController.js';

export interface ReaderSnapshot {
  readonly webpageId: string;
  readonly assetId: string;
  readonly safePreviewHtml: string;
  readonly inlinePayloads?: SnapshotInlinePayloads;
}

export type ReaderDocumentStatus = 'idle' | 'parsing' | 'ready' | 'unavailable';

export interface WebpageReaderHost<S extends ReaderSnapshot> extends ReadingProgressHost {
  readonly render: (snapshot: S, url: string) => Promise<string | undefined>;
  readonly onStatus: (status: ReaderDocumentStatus) => void;
}

export interface WebpageReader<S extends ReaderSnapshot = ReaderSnapshot> {
  readonly progress: ReadingProgressController;
  readonly snapshot?: S;
  readonly originalUrl: string;
  readonly snapshotUrl?: string;
  readonly readerUrl?: string;
  /** 仅在原文模式下延迟提取正文，让首帧先显示快照。 */
  setSnapshot(snapshot: S | undefined, url?: string, defer?: boolean): void;
  dispose(): void;
}

export function openWebpageReader<S extends ReaderSnapshot>(
  host: WebpageReaderHost<S>,
): WebpageReader<S> {
  const progress = new ReadingProgressController(host);
  let snapshot: S | undefined;
  let originalUrl = '';
  let snapshotUrl: string | undefined;
  let readerUrl: string | undefined;
  let readerHtml: string | undefined;
  let revision = 0;
  let disposed = false;

  function release() {
    if (snapshotUrl) URL.revokeObjectURL(snapshotUrl);
    if (readerUrl) URL.revokeObjectURL(readerUrl);
    snapshotUrl = readerUrl = readerHtml = undefined;
  }

  async function parse(value: S, url: string, version: number) {
    if (version !== revision) return;
    let html: string | undefined;
    try {
      html = await host.render(value, url);
    } catch {
      html = undefined;
    }
    if (version !== revision) return;
    if (html !== readerHtml) {
      const next = html ? createReaderFrameUrl(html, value.inlinePayloads) : undefined;
      if (readerUrl) URL.revokeObjectURL(readerUrl);
      readerHtml = html;
      readerUrl = next;
    }
    host.onStatus(readerUrl ? 'ready' : 'unavailable');
  }

  return {
    progress,
    get snapshot() {
      return snapshot;
    },
    get originalUrl() {
      return originalUrl;
    },
    get readerUrl() {
      return readerUrl;
    },
    get snapshotUrl() {
      if (!snapshotUrl && snapshot)
        snapshotUrl = createReaderFrameUrl(snapshot.safePreviewHtml, snapshot.inlinePayloads);
      return snapshotUrl;
    },
    setSnapshot(value, url, defer = false) {
      if (disposed) return;
      const changed =
        value?.webpageId !== snapshot?.webpageId ||
        value?.assetId !== snapshot?.assetId ||
        value?.safePreviewHtml !== snapshot?.safePreviewHtml ||
        value?.inlinePayloads !== snapshot?.inlinePayloads;
      const resolved = url ?? (changed ? '' : originalUrl);
      if (!changed && resolved === originalUrl) return;
      const version = ++revision;
      if (changed) {
        progress.flush();
        release();
      }
      snapshot = value;
      originalUrl = resolved;
      if (changed) host.onStatus(snapshot ? 'parsing' : 'idle');
      if (!value) return;
      const run = () => void parse(value, resolved, version);
      if (!defer) run();
      else if (typeof requestAnimationFrame === 'function')
        requestAnimationFrame(() => {
          if (version === revision) setTimeout(run, 0);
        });
      else setTimeout(run, 0);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      revision++;
      progress.dispose();
      release();
      snapshot = undefined;
    },
  };
}
