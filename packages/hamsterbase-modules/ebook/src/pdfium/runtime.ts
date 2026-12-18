import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium';
import { EbookError, limit } from '../core/common.js';

type Pdf = WrappedPdfiumModule;
export type WasmSource = string | Uint8Array<ArrayBuffer> | WebAssembly.Module;
export async function callbackSlot(pdf: Pdf, args: number, callback: Function) {
  // A typed wasm re-export fits PDFium's indirect function table without synchronous compilation.
  const type = [1, 96, args, ...Array<number>(args).fill(127), 1, 127];
  const binary = new Uint8Array([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    1,
    type.length,
    ...type,
    2,
    7,
    1,
    1,
    101,
    1,
    102,
    0,
    0,
    7,
    5,
    1,
    1,
    102,
    0,
    0,
  ]);
  const result = await WebAssembly.instantiate(binary, { e: { f: callback } });
  return pdf.pdfium.addFunction(result.instance.exports.f as Function);
}
export async function createPdfiumRuntime(
  wasm: WasmSource,
  heapBudget: number
) {
  if (typeof WebAssembly === 'undefined')
    throw new EbookError('unsupported', '当前环境无法加载 PDFium WebAssembly');
  let api: Pdf;
  try {
    if (wasm instanceof WebAssembly.Module) {
      api = await new Promise<Pdf>((resolve, reject) => {
        init({
          instantiateWasm(
            imports: WebAssembly.Imports,
            receive: (
              instance: WebAssembly.Instance,
              module: WebAssembly.Module
            ) => void
          ) {
            WebAssembly.instantiate(wasm, imports)
              .then((instance) => receive(instance, wasm))
              .catch(reject);
            return {};
          },
        }).then(resolve, reject);
      });
    } else
      api = await init(
        typeof wasm === 'string'
          ? { locateFile: () => wasm }
          : {
              wasmBinary:
                wasm.byteOffset === 0 &&
                wasm.byteLength === wasm.buffer.byteLength
                  ? wasm.buffer
                  : wasm.slice().buffer,
            }
      );
  } catch (e) {
    throw new EbookError('unsupported', 'PDFium 加载失败：' + String(e), e);
  }
  const m = api.pdfium,
    heap = () => (m as typeof m & { HEAPU8: Uint8Array<ArrayBuffer> }).HEAPU8,
    view = () => new DataView(heap().buffer);
  const alloc = (n: number) => {
    limit(n > 0 && n <= heapBudget, 'PDF 引擎内存超过预算');
    const p = m.wasmExports.malloc(n);
    if (p && heap().byteLength > heapBudget) {
      m.wasmExports.free(p);
      throw new EbookError('budget-exceeded', 'PDFium 内存不足');
    }
    limit(p > 0, 'PDFium 内存不足');
    return p;
  };
  const free = (p: number) => {
    if (p) m.wasmExports.free(p);
  };
  return { api, heap, view, alloc, free };
}
export type PdfiumRuntime = Awaited<ReturnType<typeof createPdfiumRuntime>>;
