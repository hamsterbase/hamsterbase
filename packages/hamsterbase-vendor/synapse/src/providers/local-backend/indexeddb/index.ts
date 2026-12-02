import type {
  LocalBackend,
  LocalRecordStore,
} from '../index.js';

export interface IndexedDbBackendOptions {
  /** IndexedDB 逻辑数据库名；实际名称会追加当前 schema 版本。 */
  readonly name: string;
}

const RECORDS = 'records';
const DATABASE_VERSION = 3;

function databaseName(name: string): string {
  return `${name}-v${DATABASE_VERSION}`;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexeddb request failed'));
  });
}

function awaitTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb transaction aborted'));
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb transaction failed'));
  });
}

function prefixRange(prefix: string): IDBKeyRange | undefined {
  return prefix === ''
    ? undefined
    : IDBKeyRange.bound(prefix, `${prefix}￿`);
}

class IdbRecordStore implements LocalRecordStore {
  constructor(private readonly db: () => Promise<IDBDatabase>) {}

  async get(key: string): Promise<Uint8Array | undefined> {
    const db = await this.db();
    const stored = await request<Uint8Array | undefined>(
      db.transaction(RECORDS, 'readonly').objectStore(RECORDS).get(key),
    );
    return stored === undefined ? undefined : new Uint8Array(stored);
  }

  async readdir(
    directory: string,
    namePrefix = '',
  ): Promise<readonly string[]> {
    if (directory !== '' && !directory.endsWith('/')) {
      throw new Error(`invalid local record directory: ${directory}`);
    }
    const db = await this.db();
    const stored = await request<IDBValidKey[]>(
      db.transaction(RECORDS, 'readonly')
        .objectStore(RECORDS)
        .getAllKeys(prefixRange(`${directory}${namePrefix}`)),
    );
    const direct = new Set<string>();
    for (const key of stored) {
      const stringKey = String(key);
      const name = stringKey.slice(directory.length);
      if (name === '') {
        continue;
      }
      const separator = name.indexOf('/');
      const directName = separator === -1
        ? name
        : name.slice(0, separator + 1);
      if (directName.startsWith(namePrefix)) {
        direct.add(`${directory}${directName}`);
      }
    }
    return [...direct].sort();
  }

  async put(key: string, value: Uint8Array): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(RECORDS, 'readwrite');
    tx.objectStore(RECORDS).put(value.slice(), key);
    await awaitTransaction(tx);
  }

  async delete(key: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(RECORDS, 'readwrite');
    tx.objectStore(RECORDS).delete(key);
    await awaitTransaction(tx);
  }
}

class IndexedDbBackend implements LocalBackend {
  readonly records: LocalRecordStore;
  private database:
    | {
        readonly token: object;
        readonly promise: Promise<IDBDatabase>;
      }
    | undefined;

  constructor(private readonly options: IndexedDbBackendOptions) {
    const db = (): Promise<IDBDatabase> => this.open();
    this.records = new IdbRecordStore(db);
  }

  private open(): Promise<IDBDatabase> {
    if (this.database === undefined) {
      const token = {};
      this.database = {
        token,
        promise: this.openDatabase(token),
      };
    }
    return this.database.promise;
  }

  private openDatabase(token: object): Promise<IDBDatabase> {
    const name = databaseName(this.options.name);
    return new Promise((resolve, reject) => {
      let settled = false;
      const openRequest = indexedDB.open(name, DATABASE_VERSION);
      const fail = (error: Error): void => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      };
      openRequest.onupgradeneeded = () => {
        const db = openRequest.result;
        if (!db.objectStoreNames.contains(RECORDS)) {
          db.createObjectStore(RECORDS);
        }
      };
      openRequest.onblocked = () =>
        fail(
          new Error(
            `opening IndexedDB ${name} was blocked; close other tabs using it, dispose this backend, and retry`,
          ),
        );
      openRequest.onsuccess = () => {
        const db = openRequest.result;
        if (settled) {
          db.close();
          return;
        }
        settled = true;
        db.onversionchange = () => {
          db.close();
          if (this.database?.token === token) {
            this.database = undefined;
          }
        };
        resolve(db);
      };
      openRequest.onerror = () =>
        fail(openRequest.error ?? new Error(`failed to open IndexedDB ${name}`));
    });
  }

  async dispose(): Promise<void> {
    const database = this.database;
    if (database === undefined) {
      return;
    }
    this.database = undefined;
    const db = await database.promise.catch(() => undefined);
    db?.close();
  }
}

export function createIndexedDbBackend(
  options: IndexedDbBackendOptions,
): LocalBackend {
  return new IndexedDbBackend(options);
}
