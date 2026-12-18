import { localize } from '@/base/locales/nls';
import type { EbookSource, KV } from '@hamsterbase-modules/ebook';
import type { CacheNamespace, LocalCache } from '@hamsterbase-modules/local-cache';

/** iPad 与 PC 共用工作台，只有包含阅读器资源的构建才打包 SDK。 */
export async function loadEbookSdk() {
  if (!import.meta.env.HB_EBOOKS) throw new Error(localize('ebook.error.unsupported'));
  return import('@hamsterbase-modules/ebook');
}

export function ebookAssetsBaseUrl(): string {
  return new URL(`${import.meta.env.BASE_URL}assets/ebook/`, document.baseURI).href;
}

const MAX_CACHED_CHUNKS = 4;

/** 按 Synapse 分块读取原文件，在内存中保留最近使用的若干块，避免翻页时反复下载同一块。 */
export function createChunkedEbookSource(options: {
  readonly id: string;
  readonly fileName: string;
  readonly chunkSizes: readonly number[];
  readonly readChunk: (index: number) => Promise<Uint8Array>;
  readonly prefetchChunks?: readonly number[];
}): EbookSource {
  const offsets: number[] = [];
  let size = 0;
  for (const chunkSize of options.chunkSizes) {
    offsets.push(size);
    size += chunkSize;
  }
  const cache = new Map<number, Promise<Uint8Array>>();
  const chunk = (index: number) => {
    let pending = cache.get(index);
    if (pending) {
      cache.delete(index);
    } else {
      pending = options.readChunk(index);
      pending.catch(() => cache.delete(index));
    }
    cache.set(index, pending);
    while (cache.size > MAX_CACHED_CHUNKS) cache.delete(cache.keys().next().value!);
    return pending;
  };
  if (options.prefetchChunks?.length) {
    const warmed = new Set<number>();
    for (const index of options.prefetchChunks) {
      if (index < 0 || index >= options.chunkSizes.length || warmed.has(index)) continue;
      if (warmed.size >= MAX_CACHED_CHUNKS) break;
      warmed.add(index);
      void chunk(index).catch(() => undefined);
    }
  }
  return {
    id: options.id,
    fileName: options.fileName,
    size,
    async read(offset, length, signal) {
      const end = Math.min(size, offset + length);
      const out = new Uint8Array(Math.max(0, end - offset));
      let index = 0;
      while (index + 1 < offsets.length && offsets[index + 1]! <= offset) index += 1;
      let position = offset;
      while (position < end && index < offsets.length) {
        if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
        const start = offsets[index]!;
        const bytes = await chunk(index);
        if (bytes.byteLength !== options.chunkSizes[index])
          throw new Error(localize('ebook.error.corrupted'));
        const from = position - start;
        const to = Math.min(bytes.byteLength, end - start);
        out.set(bytes.subarray(from, to), position - offset);
        position = start + to;
        index += 1;
      }
      return out;
    },
  };
}

export function createBytesEbookSource(
  id: string,
  fileName: string,
  bytes: Uint8Array,
): EbookSource {
  return {
    id,
    fileName,
    size: bytes.byteLength,
    read: async (offset, length) => bytes.slice(offset, offset + length),
  };
}

export function encodeEbookBytes(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let index = 0; index < bytes.length; index += 12288)
    parts.push(String.fromCharCode(...bytes.subarray(index, index + 12288)));
  return btoa(parts.join(''));
}

export function decodeEbookBytes(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function createEbookCache(cache: LocalCache, scope: string): KV {
  const space: CacheNamespace = {
    scope,
    namespace: 'ebook-sdk',
    schemaVersion: 1,
    maxBytes: 128 * 1024 * 1024,
  };

  return {
    async get(key) {
      try {
        const value = await cache.get<string>(space, key);
        return value === undefined ? undefined : decodeEbookBytes(value);
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      await cache.set(space, key, encodeEbookBytes(value)).catch(() => undefined);
    },
  };
}
