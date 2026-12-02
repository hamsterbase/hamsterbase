import { localize } from '@/base/locales/nls';

export interface PendingClipRecord {
  readonly id: string;
  readonly url: string;
  readonly normalizedUrl?: string;
  readonly title: string;
  readonly tabId?: number;
  readonly capturedAt: number;
  /** 以原始字节落库，避免 Chromium pageCapture 返回的临时文件 Blob 跨进程读取失效。 */
  readonly mhtml: ArrayBuffer | Blob;
}

const DB_NAME = 'hamsterbase-extension-clips';
const DB_VERSION = 1;
const STORE_NAME = 'clips';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

function openClipDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error(localize('extension.clipUnavailable')));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(localize('extension.clipUnavailable')));
    tx.onabort = () => reject(tx.error ?? new Error(localize('extension.clipUnavailable')));
  });
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error(localize('extension.clipUnavailable')));
  });
}

/** 暂存后台捕获的 MHTML 快照；扩展 Service Worker 与扩展页共用同一 IndexedDB。 */
export async function savePendingClip(record: PendingClipRecord): Promise<void> {
  const db = await openClipDatabase();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function readPendingClip(id: string): Promise<PendingClipRecord | undefined> {
  const db = await openClipDatabase();
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const value = await requestValue<PendingClipRecord | undefined>(
      tx.objectStore(STORE_NAME).get(id),
    );
    return value;
  } finally {
    db.close();
  }
}

export async function deletePendingClip(id: string): Promise<void> {
  const db = await openClipDatabase();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function pruneExpiredClips(maxAgeMs = DEFAULT_TTL_MS): Promise<void> {
  const cutoff = Date.now() - maxAgeMs;
  const db = await openClipDatabase();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const records = await requestValue<PendingClipRecord[]>(store.getAll());
    for (const record of records) {
      if (record.capturedAt < cutoff) store.delete(record.id);
    }
    await transactionDone(tx);
  } finally {
    db.close();
  }
}
