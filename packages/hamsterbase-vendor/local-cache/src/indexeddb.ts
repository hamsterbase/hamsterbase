import { createMemoryCacheTransaction } from './memory';
import { LocalCacheStorage } from './storage';
import type { CacheTransaction } from './types';

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * 保存在 IndexedDB 中的缓存。配额不足时先淘汰最久未用的项再重试；
 * 仍然失败或遇到其他 IndexedDB 错误时，本次页面会话改用内存缓存。
 */
export class IndexedDbLocalCache extends LocalCacheStorage {
  private db?: Promise<IDBDatabase>;
  private memory?: ReturnType<typeof createMemoryCacheTransaction>;

  /** @param name IndexedDB 数据库名。已有数据按名称读取，发布后不要更改。 */
  constructor(private readonly name: string) {
    super();
  }

  private open() {
    return (this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('metadata', { keyPath: 'id' });
        request.result.createObjectStore('values');
      };
      request.onblocked = () => reject(new DOMException('IndexedDB blocked', 'InvalidStateError'));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          this.db = undefined;
        };
        if (this.memory) db.close();
        resolve(db);
      };
    }));
  }

  private async transaction<T>(work: (tx: CacheTransaction) => Promise<T>) {
    const db = await this.open();
    const tx = db.transaction(['metadata', 'values'], 'readwrite');
    const completed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB aborted', 'AbortError'));
    });
    const metadata = tx.objectStore('metadata');
    const values = tx.objectStore('values');
    const job = work({
      metadata: (id) => result(metadata.get(id)),
      list: () => result(metadata.getAll()),
      read: (id) => result(values.get(id)),
      touch: (item) => {
        metadata.put(item);
      },
      write: (id, json) => {
        values.put(json, id);
      },
      remove: (id) => {
        metadata.delete(id);
        values.delete(id);
      },
    }).catch((error: unknown) => {
      tx.abort();
      throw error;
    });
    const [value] = await Promise.all([job, completed]);
    return value;
  }

  protected async run<T>(work: (tx: CacheTransaction) => Promise<T>, fallback: T): Promise<T> {
    if (!this.memory) {
      try {
        return await this.transaction(work);
      } catch (error) {
        if ((error as DOMException)?.name === 'QuotaExceededError') {
          try {
            // 释放最久未用的四分之一空间，再重试一次原事务。
            await this.transaction(async (tx) => {
              const items = (await tx.list()).sort((a, b) => a.accessed - b.accessed);
              let remaining = items.reduce((sum, item) => sum + item.bytes, 0) / 4;
              for (const item of items) {
                if (remaining <= 0) break;
                tx.remove(item.id);
                remaining -= item.bytes;
              }
            });
            return await this.transaction(work);
          } catch {
            /* 配额仍不足时使用本次会话的内存缓存。 */
          }
        }
        this.memory ??= createMemoryCacheTransaction();
        void this.db?.then(
          (db) => db.close(),
          () => undefined,
        );
      }
    }
    return this.memory(work, fallback);
  }
}
