import { workerService } from './worker-service.js';
import { openPdf } from './pdfium/document.js';
import { EbookError } from './core/common.js';
import type { Port } from './client/protocol.js';
let base = '';
let modules = new Map<string, WebAssembly.Module>();
self.addEventListener('message', (event) => {
  if (event.data.type === 'asset') {
    base = event.data.url;
    modules = new Map(event.data.modules);
  }
});
workerService(self as unknown as Port, async (reader, title, signal) => {
  if (typeof WebAssembly === 'undefined')
    throw new EbookError('unsupported', '当前环境无法加载 PDFium WebAssembly');
  const name =
    reader.size > reader.budgets.pdfFullLoadMaxBytes
      ? 'pdfium-range.wasm'
      : 'pdfium.wasm';
  let module = modules.get(name);
  if (!module) {
    try {
      const response = await fetch(new URL(name, base).href, { signal });
      if (!response.ok) throw Error(String(response.status));
      if (
        typeof WebAssembly.compileStreaming === 'function' &&
        response.headers.get('content-type')?.startsWith('application/wasm')
      )
        module = await WebAssembly.compileStreaming(response);
      else module = await WebAssembly.compile(await response.arrayBuffer());
      modules.set(name, module);
      try {
        (self as unknown as Port).postMessage({
          type: 'compiled',
          name,
          module,
        });
      } catch {
        /* Module sharing is optional. */
      }
    } catch (e) {
      if (signal?.aborted) throw new EbookError('aborted', 'PDF 打开已取消');
      throw new EbookError('unsupported', 'PDFium 加载失败：' + String(e), e);
    }
  }
  return openPdf(reader, title, module, signal);
});
