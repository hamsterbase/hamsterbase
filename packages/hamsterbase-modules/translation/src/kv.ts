import type { TranslationCache } from './interface.js';

export async function read<T>(cache: TranslationCache<T>, block: T) {
  try {
    const text = await cache.kv.get(cache.key(block));
    if (typeof text === 'string' && text.trim()) return text;
  } catch {
    // A cache miss must still allow translation.
  }
}

export async function write<T>(
  cache: TranslationCache<T>,
  block: T,
  text: string
) {
  try {
    await cache.kv.set(cache.key(block), text);
  } catch {
    // Storage failures must not trigger a second paid request.
  }
}
