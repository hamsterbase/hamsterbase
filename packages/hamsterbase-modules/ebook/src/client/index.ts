import type {
  Book,
  ByteSource,
  EbookClient,
  EbookClientOptions,
  OpenOptions,
  SearchOptions,
  SearchHit,
} from '../types.js';
import {
  blobSource,
  bytesSource,
  check,
  defaults,
  EbookError,
  localBlob,
  RangeReader,
  utf8,
  requireData,
} from '../core/common.js';
import { cachePath, BookCache } from '../core/cache.js';
import type { IndexedBook, IndexedShard } from '../core/adapter.js';
import { atPage, pageOf } from '../core/positions.js';
import { Rpc } from './protocol.js';
import { chineseData } from './chinese-data.js';
import { mountBookView } from '../view/book-view.js';
export * from '../types.js';
export { blobSource, bytesSource, EbookError };
declare const __EBOOK_WORKER__: string, __PDF_WORKER__: string;
const MAX_SHARED_PDF_BASES = 4;
const sharedPdfModules = new Map<string, Map<string, WebAssembly.Module>>();
export function createEbookClient(
  options: EbookClientOptions = {}
): EbookClient {
  const sources = new Map<number, ByteSource>(),
    workers = new Set<ReturnType<typeof connect>>(),
    views = new Set<ReturnType<typeof mountBookView>>();
  const modules = new Map<string, WebAssembly.Module>();
  const inlineScripts = new Map<string, string>();
  let seq = 0,
    disposed = false,
    opening = false,
    book: Book | undefined,
    general: ReturnType<typeof connect> | undefined;
  function connect(pdf: boolean) {
    const kind = pdf ? 'pdf' : 'book';
    let url = pdf ? options.worker?.pdfScriptUrl : options.worker?.scriptUrl;
    if (!url) {
      url = inlineScripts.get(kind);
      if (!url) {
        url = URL.createObjectURL(
          new Blob([pdf ? __PDF_WORKER__ : __EBOOK_WORKER__], {
            type: 'text/javascript',
          })
        );
        inlineScripts.set(kind, url);
      }
    }
    // Share immutable worker code across opens. Each PDF document still gets a fresh heap.
    let w: Worker;
    try {
      w = new Worker(url);
    } catch (error) {
      if (inlineScripts.get(kind) === url) {
        inlineScripts.delete(kind);
        URL.revokeObjectURL(url);
      }
      throw error;
    }
    if (pdf) {
      const base = new URL(
        options.worker?.assetsBaseUrl || '.',
        options.worker?.pdfScriptUrl
          ? new URL(
              options.worker.pdfScriptUrl,
              globalThis.document?.baseURI ?? import.meta.url
            )
          : import.meta.url
      );
      const baseDir = base.href.endsWith('/') ? base.href : base.href + '/';
      if (options.reusePdfModules) {
        const shared = sharedPdfModules.get(baseDir);
        if (shared) {
          for (const [name, module] of shared) {
            if (!modules.has(name)) modules.set(name, module);
          }
        }
      }
      w.addEventListener('message', (e) => {
        if (e.data.type === 'compiled') {
          modules.set(e.data.name, e.data.module);
          if (options.reusePdfModules) {
            let bucket = sharedPdfModules.get(baseDir);
            if (bucket) sharedPdfModules.delete(baseDir);
            else bucket = new Map();
            bucket.set(e.data.name, e.data.module);
            sharedPdfModules.set(baseDir, bucket);
            while (sharedPdfModules.size > MAX_SHARED_PDF_BASES) {
              sharedPdfModules.delete(sharedPdfModules.keys().next().value!);
            }
          }
        }
      });
      w.postMessage({
        type: 'asset',
        modules: Array.from(modules),
        url: new URL('pdfium.wasm', baseDir).href,
      });
    }
    let update: ((args: any[]) => void) | undefined;
    const rpc = new Rpc(
      w,
      async (name, [id, a, b], s) => {
        if (name === 'read') {
          const src = sources.get(id);
          requireData(src, '文件句柄已关闭');
          try {
            return await src.read(a, b, s);
          } catch (e) {
            check(s);
            throw new EbookError('source-failed', String(e), e);
          }
        }
        const store = options.cache!;
        if (name === 'cacheGet') return store.get(id);
        if (name === 'cacheSet') return store.set(id, a);
        if (name === 'cacheSetMany') {
          for (const e of id) await store.set(e.key, e.value);
          return;
        }

        throw new EbookError('unsupported', '未知宿主调用');
      },
      (_, args) => update?.(args)
    );
    const connection = {
      rpc,
      setUpdate(fn?: typeof update) {
        update = fn;
      },
      stop() {
        rpc.dispose();
        w.terminate();
        workers.delete(connection);
      },
    };
    w.onerror = (e) => {
      rpc.dispose(
        new EbookError('unsupported', e.message || 'Worker 加载失败')
      );
      w.terminate();
      workers.delete(connection);
      if (general === connection) general = undefined;
    };
    workers.add(connection);
    return connection;
  }
  async function access(
    source: ByteSource,
    o: OpenOptions,
    inspect: boolean
  ): Promise<any> {
    requireData(!disposed, '客户端已关闭');
    check(o.signal);
    const handle = ++seq,
      blob = localBlob(source);
    sources.set(handle, source);
    const arg = {
      handle,
      size: source.size,
      blob,
      budgets: options.budgets,
      cache: !!options.cache && !!o.cacheKey,
    };
    const { signal, ...settings } = o;
    let dedicated: ReturnType<typeof connect> | undefined,
      keep = false;
    try {
      // 文件名指向 PDF 时提前拉起 Worker，与读取文件头并行；若实际非 PDF 再关闭。
      if (/\.pdf$/i.test(o.fileName || '')) dedicated = connect(true);
      // Keep the probe cancellable even if the host ignores AbortSignal.
      const probe = new RangeReader(source, {
        ...defaults,
        sourceInFlightBytes: 1024,
      });
      const head = await probe.read(0, Math.min(1024, source.size), signal);
      const pdf = utf8.decode(head).includes('%PDF-');
      check(signal);
      requireData(!disposed, '客户端已关闭');
      if (!pdf && dedicated) {
        dedicated.stop();
        dedicated = undefined;
      }
      const connection = pdf
        ? (dedicated ??= connect(true))
        : (general ??= connect(false));
      const { rpc } = connection;
      if (inspect) return await rpc.call('inspect', [arg, settings], signal);
      const opened = await rpc.call('open', [arg, settings], signal);
      let index: IndexedBook = opened.index,
        alive = true;
      const lifetime = new AbortController();
      const listeners = new Set<(index: IndexedBook) => void>(),
        pending = new Set<Promise<unknown>>();
      const call = <T = any>(
        m: string,
        args: unknown[],
        s?: AbortSignal
      ): Promise<T> => {
        if (!alive)
          return Promise.reject(new EbookError('aborted', '书籍已关闭'));
        const signal = new AbortController(),
          abort = () => signal.abort();
        if (s?.aborted) abort();
        lifetime.signal.addEventListener('abort', abort, { once: true });
        s?.addEventListener('abort', abort, { once: true });
        const work = rpc.call<T>(m, args, signal.signal);
        const finished = () => {
          pending.delete(work);
          lifetime.signal.removeEventListener('abort', abort);
          s?.removeEventListener('abort', abort);
        };
        pending.add(work);
        work.then(finished, finished);
        return work;
      };
      connection.setUpdate(
        ([fields, start, count, insert]:
          | [any, number, number, IndexedShard[]]
          | any[]) => {
          index = {
            ...fields,
            shards: [
              ...index.shards.slice(0, start),
              ...insert,
              ...index.shards.slice(start + count),
            ],
          };
          for (const listener of listeners) listener(index);
        }
      );
      let closing: Promise<void> | undefined;
      // The browser entry embeds both workers. Ship one table and initialize
      // only the worker that actually needs it, once per book.
      let chinese: Promise<void> | undefined;
      const ensureChinese = () =>
        (chinese ??= call<void>('chinese', [chineseData]).catch((error) => {
          chinese = undefined;
          throw error;
        }));
      const result: Book = {
        format: opened.format,
        get index() {
          return index;
        },
        onDidChangeIndex(fn) {
          listeners.add(fn);
          return { dispose: () => listeners.delete(fn) };
        },
        resolve: (t, s) => call('resolve', [t], s),
        readShard: (id, s) => call('shard', [id], s),
        readShardAt: (l, s) => call('at', [l], s),
        extractText: (id, s) => call('text', [id], s),
        readResource: (id, s) => call('resource', [id], s),
        renderPage: (id, o, s) => call('render', [id, o], s),
        renderPageBlob: (id, o, s) => call('renderBlob', [id, o], s),
        readTextLayer: (id, s) => call('layer', [id], s),
        contentPage: (page, s) => call('contentPage', [page], s),
        contentCount: (s) => call('contentCount', [], s),
        around: (loc, before, after, maxPages, s) =>
          call('around', [loc, before, after, maxPages], s),
        getMetrics: () => call('metrics', []),
        buildIndex: (s) => call('build', [], s),
        pageToLocator: (p) => atPage(index, p),
        locatorToPage: (l) => pageOf(index, l),
        async convertChinese(texts, script, signal) {
          await ensureChinese();
          return call('convertChinese', [texts, script], signal);
        },
        async *search(
          query: string,
          opts: SearchOptions = {}
        ): AsyncGenerator<SearchHit> {
          const id = ++seq,
            { signal, ...rest } = opts;
          if (opts.ignoreChineseScript) await ensureChinese();
          await call('search', [id, { query, ...rest }], signal);
          try {
            while (alive) {
              const next = await call<IteratorResult<SearchHit>>(
                'next',
                [id],
                signal
              );
              if (next.done) break;
              yield next.value;
            }
          } finally {
            if (alive) await call('stop', [id]).catch(() => {});
          }
        },
        close() {
          if (closing) return closing;
          alive = false;
          lifetime.abort();
          closing = (async () => {
            try {
              const snapshot = [...views];
              for (const v of snapshot) await v.dispose();
              await Promise.allSettled(pending);
              await rpc.call('close');
            } finally {
              connection.setUpdate();
              listeners.clear();
              sources.delete(handle);
              dedicated?.stop();
              book = undefined;
            }
          })();
          return closing;
        },
      };
      book = result;
      keep = true;
      return result;
    } finally {
      if (!keep) {
        sources.delete(handle);
        dedicated?.stop();
      }
    }
  }
  let layoutCache: BookCache | undefined;
  return {
    inspect: (source, hint, signal) =>
      access(source, { ...hint, signal }, true),
    async open(source, o = {}) {
      requireData(!book && !opening, '请先关闭当前书籍');
      opening = true;
      try {
        const b = await access(source, o, false);
        // TXT now joins paragraphs cut by the storage window. Old page
        // starts and scroll heights may have an extra paragraph break.
        const prefix = cachePath(o, source.size);
        layoutCache = new BookCache(
          options.cache,
          prefix && b.format === 'txt' ? prefix + 'flow/v2/' : prefix
        );
        return b;
      } finally {
        opening = false;
      }
    },
    createView(o) {
      requireData(!disposed && o.book === book, '书籍不属于此客户端');
      const v = mountBookView(
        o,
        { ...defaults, ...options.budgets },
        layoutCache,
        () => views.delete(v)
      );
      views.add(v);
      return v;
    },

    async dispose() {
      if (disposed) return;
      disposed = true;
      try {
        await book?.close();
      } finally {
        for (const w of workers) w.stop();
        sources.clear();
        modules.clear();
        for (const url of inlineScripts.values()) URL.revokeObjectURL(url);
        inlineScripts.clear();
      }
    },
  };
}
