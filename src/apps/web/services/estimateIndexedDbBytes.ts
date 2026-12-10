import { throwIfAborted } from '@/base/utils/abortSignal';

export async function estimateIndexedDbBytes(name: string, signal: AbortSignal): Promise<number> {
  const prefix = `${name}-v`;
  // 兼容不支持枚举数据库的浏览器，使用当前 Synapse 后端的版本后缀。
  const databases =
    typeof indexedDB.databases === 'function'
      ? (await indexedDB.databases())
          .map((database) => database.name)
          .filter((databaseName): databaseName is string => {
            return (
              !!databaseName?.startsWith(prefix) && /^\d+$/.test(databaseName.slice(prefix.length))
            );
          })
      : [`${name}-v3`];
  let bytes = 0;
  for (const database of databases) {
    throwIfAborted(signal);
    const db = await openExistingDatabase(database);
    if (!db) continue;
    try {
      throwIfAborted(signal);
      bytes += await measureRecords(db, signal);
    } finally {
      db.close();
    }
  }
  return bytes;
}

function openExistingDatabase(name: string): Promise<IDBDatabase | undefined> {
  return new Promise((resolve, reject) => {
    let missing = false;
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => {
      // 数据库可能在枚举后消失，估算时不创建空库。
      missing = true;
      request.transaction?.abort();
    };
    request.addEventListener('success', () => resolve(request.result), { once: true });
    request.addEventListener(
      'error',
      () => {
        if (missing) resolve(undefined);
        else reject(request.error);
      },
      { once: true },
    );
  });
}

function measureRecords(db: IDBDatabase, signal: AbortSignal): Promise<number> {
  const stores = [...db.objectStoreNames];
  if (stores.length === 0) return Promise.resolve(0);
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const encoder = new TextEncoder();
    const tx = db.transaction(stores, 'readonly');
    tx.addEventListener('complete', () => resolve(bytes), { once: true });
    tx.addEventListener('abort', () => reject(signal.aborted ? signal.reason : tx.error), {
      once: true,
    });
    for (const store of stores) {
      const request = tx.objectStore(store).openCursor();
      request.onsuccess = () => {
        if (signal.aborted) {
          tx.abort();
          return;
        }
        const cursor = request.result;
        if (!cursor) return;
        bytes += estimateBytes(cursor.key, encoder) + estimateBytes(cursor.value, encoder);
        cursor.continue();
      };
    }
  });
}

// Synapse 以字符串为键，记录值为二进制；估算不包含 IndexedDB 自身的开销。
function estimateBytes(value: unknown, encoder: TextEncoder): number {
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value.byteLength;
  if (typeof value === 'string') return encoder.encode(value).byteLength;
  return 0;
}
