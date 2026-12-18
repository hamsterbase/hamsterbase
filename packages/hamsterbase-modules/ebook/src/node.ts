// Injected only into the Node build. Run the same RPC service in a worker
// thread so the five stateless functions also work without a browser.
import { readFile } from 'node:fs/promises';
import { Worker as Thread, parentPort, workerData } from 'node:worker_threads';
import { workerService } from './worker-service.js';
import { openPdf } from './pdfium/document.js';
import type { Port } from './client/protocol.js';

const marker = '@hamsterbase/ebook:worker';
if (parentPort && workerData === marker) {
  workerService(
    parentPort as unknown as Port,
    async (reader, title, signal) => {
      const name =
        reader.size > reader.budgets.pdfFullLoadMaxBytes
          ? 'pdfium-range.wasm'
          : 'pdfium.wasm';
      const bytes = await readFile(new URL(name, import.meta.url), { signal });
      return openPdf(
        reader,
        title,
        await WebAssembly.compile(new Uint8Array(bytes)),
        signal
      );
    }
  );
  parentPort.start();
}

export class Worker extends EventTarget {
  private thread = new Thread(new URL(import.meta.url), {
    workerData: marker,
    execArgv: [],
  });
  onerror?: (error: Error) => void;
  constructor() {
    super();
    this.thread.on('message', (data) =>
      this.dispatchEvent(new MessageEvent('message', { data }))
    );
    this.thread.on('error', (e) => this.onerror?.(e as Error));
  }
  postMessage(data: unknown, transfer: ArrayBuffer[] = []) {
    this.thread.postMessage(data, transfer);
  }
  terminate() {
    void this.thread.terminate();
  }
}
