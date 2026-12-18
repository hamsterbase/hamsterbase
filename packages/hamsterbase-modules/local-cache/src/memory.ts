import { LocalCacheStorage } from './storage';
import type { CacheMetadata, CacheTransaction } from './types';

/** 每个实例有独立的数据和写入队列，内存模式与 IndexedDB 降级共用同一事务行为。 */
export function createMemoryCacheTransaction() {
  const metadata = new Map<string, CacheMetadata>();
  const values = new Map<string, string>();
  let tail = Promise.resolve();
  const transaction: CacheTransaction = {
    metadata: async (id) => metadata.get(id),
    list: async () => [...metadata.values()],
    read: async (id) => values.get(id),
    touch: (item) => {
      metadata.set(item.id, item);
    },
    write: (id, json) => {
      values.set(id, json);
    },
    remove: (id) => {
      metadata.delete(id);
      values.delete(id);
    },
  };
  return <T>(work: (tx: CacheTransaction) => Promise<T>, fallback: T) => {
    const job = tail.then(() => work(transaction)).catch(() => fallback);
    tail = job.then(() => undefined);
    return job;
  };
}

/** 只保存在当前页面内存中的缓存，页面关闭后丢失。 */
export class MemoryLocalCache extends LocalCacheStorage {
  protected readonly run = createMemoryCacheTransaction();
}
