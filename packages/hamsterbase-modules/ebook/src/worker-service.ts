import { contentPage, contentCount, around, search } from './core/content.js';
import { chineseConverter } from './core/chinese.js';
import { bitmapBlob } from './pdfium/bitmap.js';
import type { ByteSource, Codecs, OpenOptions, SearchHit } from './types.js';
import { blobSource, check, EbookError, requireData } from './core/common.js';
import { openEngine, type Runtime } from './core/open.js';
import type { Engine } from './core/engine.js';
import type { IndexedBook } from './core/adapter.js';
import { Rpc, type Port } from './client/protocol.js';
export function workerService(
  port: Port,
  pdf?: Runtime['pdf'],
  codecs?: Partial<Codecs>
) {
  let book: Engine | undefined, previous: IndexedBook | undefined;
  let chinese: ReturnType<typeof chineseConverter> | undefined;
  const searches = new Map<
    number,
    { it: AsyncIterator<SearchHit>; controller: AbortController }
  >();
  function sync() {
    if (!book || !previous || book.index.revision === previous.revision) return;
    const next = book.index,
      { shards, ...fields } = next,
      old = previous.shards;
    let start = 0,
      end = 0;
    while (
      start < old.length &&
      start < shards.length &&
      old[start] === shards[start]
    )
      start++;
    while (
      end < old.length - start &&
      end < shards.length - start &&
      old[old.length - end - 1] === shards[shards.length - end - 1]
    )
      end++;
    rpc.emit(
      'index',
      fields,
      start,
      old.length - start - end,
      shards.slice(start, shards.length - end)
    );
    previous = next;
  }
  const rpc: Rpc = new Rpc(port, async (method, args, signal) => {
    const [arg, options] = args;
    if (method === 'open' || method === 'inspect') {
      const source: ByteSource = arg.blob
        ? blobSource(arg.blob)
        : {
            size: arg.size,
            read: (o, n, s) => rpc.call('read', [arg.handle, o, n], s),
          };
      const cfg: OpenOptions = { ...options, signal };
      const engine = await openEngine(source, cfg, {
        budgets: arg.budgets,
        codecs,
        pdf,
        cache: arg.cache
          ? {
              get: (k) => rpc.call('cacheGet', [k]),
              set: (k, v) => rpc.call('cacheSet', [k, v]),
              setMany: (items) => rpc.call('cacheSetMany', [items]),
            }
          : undefined,
      });
      try {
        if (method === 'inspect') {
          const { metadata, format } = engine.adapter;
          const cover = metadata.cover
            ? await engine
                .resource(metadata.cover, signal)
                .catch(() => undefined)
            : undefined;
          return {
            format,
            metadata,
            cover,
            layout: engine.adapter.rendition.layout,
          };
        }
        await engine.restore();
        if (!cfg.headless) {
          const first = cfg.at || engine.adapter.units[0].start;
          const { shardId } = await engine.resolve(
            'v' in first ? first : { v: 1, source: first },
            signal
          );
          const firstPart = await engine.part(shardId, signal);
          if (
            firstPart.content.kind === 'flow' &&
            !firstPart.content.html &&
            firstPart.content.diagnostics.length
          ) {
            let readable = false;
            for (const u of engine.adapter.units) {
              if (u.id === shardId) continue;
              const p = await engine.part(u.id, signal);
              if (p.content.kind !== 'flow' || p.content.html) {
                readable = true;
                break;
              }
            }
            if (!readable)
              throw new EbookError(
                'corrupted',
                firstPart.content.diagnostics[0].message
              );
          }
        }
        check(signal);
        book = engine;
        previous = cfg.headless ? undefined : book.index;
        return { format: book.adapter.format, index: book.index };
      } finally {
        if (book !== engine) engine.close();
      }
    }
    requireData(book, '没有打开的电子书');
    const b = book;
    try {
      switch (method) {
        case 'chinese':
          chinese = chineseConverter(arg);
          return;
        case 'convertChinese':
          return (arg as string[]).map((text) =>
            chinese!.display(text, options)
          );
        case 'contentPage':
          return await contentPage(b, arg, signal);
        case 'contentCount':
          return await contentCount(b, signal);
        case 'around':
          return await around(b, arg, options, args[2], args[3], signal);
        case 'resolve':
          return await b.resolve(arg, signal);
        case 'shard':
          return (await b.part(arg, signal)).content;
        case 'at': {
          const t = await b.resolve(arg, signal);
          return {
            shardId: t.shardId,
            content: (await b.part(t.shardId, signal)).content,
          };
        }
        case 'text':
          return await b.text(arg, signal);
        case 'resource':
          return await b.resource(arg, signal);
        case 'layer':
          return await b.textLayer(arg, signal);
        case 'renderBlob':
        case 'render': {
          requireData(
            b.adapter.raster && /^p@\d+$/.test(arg),
            '该分片不是 PDF 页面'
          );
          if (method === 'renderBlob' && b.adapter.rasterBlob)
            return await b.adapter.rasterBlob(
              Number(arg.slice(2)),
              options,
              signal
            );
          const r = await b.adapter.raster(
            Number(arg.slice(2)),
            options,
            signal
          );
          if (method === 'renderBlob') return bitmapBlob(r);
          return await createImageBitmap(
            new ImageData(r.rgba, r.width, r.height)
          );
        }
        case 'build':
          await b.build(signal, sync);
          return;
        case 'search': {
          const controller = new AbortController();
          searches.set(arg, {
            controller,
            it: search(
              b,
              options.query,
              { ...options, signal: controller.signal },
              options.ignoreChineseScript ? chinese!.fold : undefined
            )[Symbol.asyncIterator](),
          });
          return;
        }
        case 'next': {
          const job = searches.get(arg);
          requireData(job, '搜索已结束');
          const abort = () => job.controller.abort();
          signal.addEventListener('abort', abort, { once: true });
          try {
            const next = await job.it.next();
            if (next.done) searches.delete(arg);
            return next;
          } finally {
            signal.removeEventListener('abort', abort);
          }
        }
        case 'stop': {
          const job = searches.get(arg);
          searches.delete(arg);
          job?.controller.abort();
          await job?.it.return?.();
          return;
        }
        case 'metrics':
          return b.metrics();
        case 'close':
          for (const job of searches.values()) {
            job.controller.abort();
            await job.it.return?.();
          }
          searches.clear();
          await b.flushCache();
          b.close();
          chinese = undefined;
          book = previous = undefined;
          return;
        default:
          throw new EbookError('unsupported', '未知 SDK 操作');
      }
    } finally {
      sync();
    }
  });
  return rpc;
}
