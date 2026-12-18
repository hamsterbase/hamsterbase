import type {
  Book,
  BookInfo,
  BookInput,
  BookMetadata,
  ContentPage,
  Locator,
  ReadAroundOptions,
  SearchOptions,
} from './types.js';
import { createEbookClient } from './client/index.js';
import { BookCache, cachePath } from './core/cache.js';
import { check, requireData } from './core/common.js';

export function session(
  { source, cache, assetsBaseUrl }: BookInput,
  reusePdfModules = false
) {
  requireData(
    source.id &&
      source.fileName &&
      Number.isSafeInteger(source.size) &&
      source.size > 0,
    '无效的电子书来源'
  );
  const base = assetsBaseUrl
    ? new URL(
        assetsBaseUrl.replace(/\/?$/, '/'),
        globalThis.document?.baseURI ?? import.meta.url
      ).href
    : undefined;
  const kv = cache && {
    get: (key: string) => cache.get(key),
    set: (key: string, value: Uint8Array) => cache.set(key, value),
  };
  const client = createEbookClient({
    cache: kv,
    reusePdfModules,
    worker: base
      ? {
          scriptUrl: base + 'ebook.worker.js',
          pdfScriptUrl: base + 'pdf.worker.js',
          assetsBaseUrl: base,
        }
      : undefined,
  });
  const options = { fileName: source.fileName, cacheKey: source.id };
  const store = new BookCache(kv, cachePath(options, source.size));
  return {
    client,
    store,
    open: (signal?: AbortSignal, at?: Locator, headless = true) =>
      client.open(source, { ...options, signal, at, headless }),
  };
}

export function infoOf(
  metadata: BookMetadata,
  format: BookInfo['format'],
  layout: BookInfo['layout']
): BookInfo {
  const {
    title,
    authors,
    language,
    publisher,
    description,
    publishedAt,
    identifiers,
  } = metadata;
  return {
    title,
    authors,
    language,
    publisher,
    description,
    publishedAt,
    identifiers,
    layout,
    format,
  };
}

const BOOK_FORMATS = new Set(['epub', 'txt', 'pdf', 'mobi', 'azw3']);
function validBookInfo(v: unknown): v is BookInfo {
  if (!v || typeof v !== 'object') return false;
  const info = v as BookInfo;
  return (
    typeof info.title === 'string' &&
    BOOK_FORMATS.has(info.format) &&
    (info.layout === 'reflowable' || info.layout === 'fixed') &&
    Array.isArray(info.authors) &&
    Array.isArray(info.identifiers)
  );
}

export async function getBookInfo(
  input: BookInput,
  signal?: AbortSignal
): Promise<BookInfo> {
  check(signal);
  const { client, store } = session(input);
  try {
    if (store.enabled) {
      const rawSaved = await store.getRaw<{ info: BookInfo; type?: string }>(
        'metadata/v2'
      );
      check(signal);
      if (validBookInfo(rawSaved?.meta?.info)) {
        const cover = rawSaved.binary
          ? new Blob([new Uint8Array(rawSaved.binary)], {
              type: rawSaved.meta.type,
            })
          : undefined;
        return { ...rawSaved.meta.info, cover };
      }
      const saved = await store.get<{
        info: BookInfo;
        image?: string;
        type?: string;
      }>('metadata');
      check(signal);
      if (validBookInfo(saved?.info)) {
        try {
          const cover = saved.image
            ? new Blob(
                [Uint8Array.from(atob(saved.image), (c) => c.charCodeAt(0))],
                { type: saved.type }
              )
            : undefined;
          return { ...saved.info, cover };
        } catch {
          /* Ignore malformed cached data. */
        }
      }
    }
    const summary = await client.inspect(
      input.source,
      { fileName: input.source.fileName },
      signal
    );
    const info = infoOf(summary.metadata, summary.format, summary.layout);
    const resource = summary.cover;
    const cover = resource
      ? new Blob([new Uint8Array(resource.bytes)], { type: resource.mediaType })
      : undefined;
    if (store.enabled) {
      await store.setRaw(
        'metadata/v2',
        { info, type: resource?.mediaType },
        resource?.bytes
      );
    }
    check(signal);
    return { ...info, cover };
  } finally {
    await client.dispose();
  }
}

async function read<T>(
  input: BookInput,
  signal: AbortSignal | undefined,
  fn: (b: Book) => Promise<T>,
  key?: string,
  valid?: (value: unknown) => value is T
) {
  check(signal);
  const { client, open, store } = session(input);
  try {
    if (key) {
      const saved = await store.get<T>(key);
      check(signal);
      if (saved !== undefined && (!valid || valid(saved))) return saved;
    }
    const value = await fn(await open(signal));
    if (key) await store.set(key, value);
    check(signal);
    return value;
  } finally {
    await client.dispose();
  }
}

export const getPageCount = (input: BookInput, signal?: AbortSignal) =>
  read<number>(
    input,
    signal,
    (b) => b.contentCount(signal),
    'content/count/v2',
    (v): v is number =>
      typeof v === 'number' && Number.isSafeInteger(v) && v >= 1
  );

export async function getPage(
  input: BookInput,
  page: number,
  signal?: AbortSignal
): Promise<ContentPage> {
  requireData(Number.isSafeInteger(page) && page >= 1, '页码无效');
  return read<ContentPage>(
    input,
    signal,
    (b) => b.contentPage(page, signal),
    'content/page/v2/' + page,
    (v): v is ContentPage =>
      !!v &&
      typeof v === 'object' &&
      (v as ContentPage).page === page &&
      Array.isArray((v as ContentPage).blocks) &&
      (v as ContentPage).blocks.every(
        (b) =>
          !!b &&
          typeof b === 'object' &&
          typeof b.text === 'string' &&
          b.location?.v === 1 &&
          !!b.location.source
      ) &&
      (v as ContentPage).location?.v === 1 &&
      !!(v as ContentPage).location.source
  );
}

export async function readAround(
  input: BookInput,
  location: Locator,
  { before = 200, after = 500, maxPages = 5, signal }: ReadAroundOptions = {}
) {
  requireData(
    [before, after].every((n) => Number.isSafeInteger(n) && n >= 0),
    '上下文长度无效'
  );
  requireData(Number.isSafeInteger(maxPages) && maxPages > 0, '上下文页数无效');
  return read(input, signal, (b) =>
    b.around(location, before, after, maxPages, signal)
  );
}

export async function* searchBook(
  input: BookInput,
  query: string,
  options: SearchOptions = {}
) {
  check(options.signal);
  if (!query || options.limit === 0) return;
  const { client, open } = session(input);
  try {
    const book = await open(options.signal);
    yield* book.search(query, options);
  } finally {
    await client.dispose();
  }
}
