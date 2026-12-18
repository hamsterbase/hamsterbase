import type {
  ByteSource,
  Codecs,
  KeyValueStore,
  MemoryBudgets,
  OpenOptions,
} from '../types.js';
import { Engine } from './engine.js';
import type { Adapter } from './adapter.js';
import { defaults, EbookError, limit, RangeReader, utf8 } from './common.js';
import { BookCache, cachePath } from './cache.js';
import { defaultCodecs } from '../codecs/index.js';
import { Zip } from '../container/zip.js';
import { Pdb } from '../container/pdb.js';
import { openEpub } from '../formats/epub.js';
import { openMobi } from '../formats/mobi.js';
import { openTxt } from '../formats/txt.js';

export interface Runtime {
  codecs?: Partial<Codecs>;
  budgets?: MemoryBudgets;
  cache?: KeyValueStore;
  pdf?: (
    reader: RangeReader,
    name: string,
    signal?: AbortSignal
  ) => Promise<Adapter>;
}
export async function openEngine(
  source: ByteSource,
  options: OpenOptions = {},
  runtime: Runtime = {}
) {
  const budgets = { ...defaults, ...runtime.budgets };
  for (const v of Object.values(budgets))
    limit(Number.isFinite(v) && v >= 0, '无效的内存预算');
  const r = new RangeReader(source, budgets),
    s = options.signal,
    head = await r.read(0, Math.min(1024, r.size), s),
    hint = options.fileName || '',
    magic = utf8.decode(head),
    codecs = { ...defaultCodecs, ...runtime.codecs };
  let adapter: Adapter;
  if (magic.includes('%PDF-')) {
    if (!runtime.pdf)
      throw new EbookError('unsupported', 'PDF 需要 PDFium Worker');
    adapter = await runtime.pdf(r, hint || 'PDF', s);
  } else if (head[0] === 80 && head[1] === 75) {
    const zip = await new Zip(r, codecs).init(s);
    if (!zip.entries.has('META-INF/container.xml')) {
      if (
        Array.from(zip.entries.keys()).some((p) => /\.fb2$/i.test(p)) ||
        /\.cbz$/i.test(hint) ||
        Array.from(zip.entries.keys()).some((p) =>
          /\.(png|jpe?g|webp)$/i.test(p)
        )
      )
        throw new EbookError('unsupported', '当前版本未启用 FB2 / CBZ');
      throw new EbookError('corrupted', 'ZIP 中缺少 EPUB 包描述');
    }
    adapter = await openEpub(zip, hint, s);
  } else if (utf8.decode(head.subarray(60, 68)) === 'BOOKMOBI')
    adapter = await openMobi(await new Pdb(r).init(s), codecs, hint, s);
  else if (/<FictionBook[\s>]/i.test(magic) || /\.fb2$/i.test(hint))
    throw new EbookError('unsupported', '当前版本未启用 FB2');
  else if (/\.(epub|pdf|mobi|azw3)$/i.test(hint))
    throw new EbookError('corrupted', '文件头与书籍格式不符');
  else if (
    (head[0] === 255 && head[1] === 254) ||
    (head[0] === 254 && head[1] === 255) ||
    !head.some((b) => b < 9 || (b > 13 && b < 32))
  )
    adapter = await openTxt(r, options, s);
  else throw new EbookError('unknown-format', '无法识别电子书格式');
  return new Engine(
    r,
    adapter,
    new BookCache(runtime.cache, cachePath(options, r.size))
  );
}
