import type { CacheMetadata, CacheNamespace, CacheTransaction, LocalCache } from './types';

/** 所有空间共用的容量上限，超过时按最近使用时间淘汰。 */
const CAPACITY = 32 * 1024 * 1024;

function sameSpace(item: CacheMetadata, space: CacheNamespace) {
  return item.scope === space.scope && item.namespace === space.namespace;
}

function expired(item: CacheMetadata) {
  return item.expires !== undefined && item.expires <= Date.now();
}

function cacheId(space: CacheNamespace, key: string) {
  return JSON.stringify([space.scope, space.namespace, key]);
}

/** 缓存规则与存储引擎分开：子类只负责在一个事务中执行读写。 */
export abstract class LocalCacheStorage implements LocalCache {
  private lastAccess = 0;
  private accessTime() {
    // 连续的内存命中可能发生在同一毫秒，仍应严格按使用顺序淘汰。
    this.lastAccess = Math.max(performance.timeOrigin + performance.now(), this.lastAccess + 0.001);
    return this.lastAccess;
  }
  protected abstract run<T>(work: (tx: CacheTransaction) => Promise<T>, fallback: T): Promise<T>;

  async get<T>(space: CacheNamespace, key: string) {
    const id = cacheId(space, key);
    return this.run(async (tx) => {
      const meta = await tx.metadata(id);
      if (!meta) return undefined;
      if (meta.version !== space.schemaVersion || expired(meta)) {
        tx.remove(id);
        return undefined;
      }
      const json = await tx.read(id);
      if (json === undefined) return undefined;
      tx.touch({ ...meta, accessed: this.accessTime() });
      return JSON.parse(json) as T;
    }, undefined);
  }

  set<T>(space: CacheNamespace, key: string, value: T) {
    return this.store(space, key, () => value, false);
  }

  update<T>(space: CacheNamespace, key: string, merge: (current: T | undefined) => T) {
    return this.store(space, key, merge, true);
  }

  private store<T>(
    space: CacheNamespace,
    key: string,
    merge: (current: T | undefined) => T,
    read: boolean,
  ) {
    return this.run(async (tx) => {
      const id = cacheId(space, key);
      const items = await tx.list();
      const valid = items.filter((item) => {
        if (!expired(item) && (!sameSpace(item, space) || item.version === space.schemaVersion))
          return true;
        tx.remove(item.id);
        return false;
      });
      const previous = read && valid.some((item) => item.id === id) ? await tx.read(id) : undefined;
      const json = JSON.stringify(merge(previous === undefined ? undefined : JSON.parse(previous)));
      const bytes = new Blob([json]).size;
      const limit = Math.min(space.maxBytes ?? CAPACITY, CAPACITY);
      if (bytes > limit) {
        tx.remove(id);
        return;
      }
      const others = valid.filter((item) => item.id !== id).sort((a, b) => a.accessed - b.accessed);
      let total = bytes + others.reduce((sum, item) => sum + item.bytes, 0);
      let scoped =
        bytes + others.reduce((sum, item) => sum + (sameSpace(item, space) ? item.bytes : 0), 0);
      for (const item of others) {
        const matches = sameSpace(item, space);
        if (total <= CAPACITY && (!matches || scoped <= limit)) continue;
        tx.remove(item.id);
        total -= item.bytes;
        if (matches) scoped -= item.bytes;
      }
      const now = Date.now();
      tx.touch({
        id,
        key,
        scope: space.scope,
        namespace: space.namespace,
        version: space.schemaVersion,
        bytes,
        accessed: this.accessTime(),
        expires: space.ttlMs === undefined ? undefined : now + space.ttlMs,
      });
      tx.write(id, json);
    }, undefined);
  }

  delete(space: CacheNamespace, key: string) {
    return this.run(async (tx) => tx.remove(cacheId(space, key)), undefined);
  }
  deleteByPrefix(space: CacheNamespace, prefix: string) {
    return this.removeWhere((item) => sameSpace(item, space) && item.key.startsWith(prefix));
  }
  clearNamespace(space: CacheNamespace) {
    return this.deleteByPrefix(space, '');
  }
  clearScope(scope: string) {
    return this.removeWhere((item) => item.scope === scope);
  }
  private removeWhere(matches: (item: CacheMetadata) => boolean) {
    return this.run(async (tx) => {
      for (const item of await tx.list()) if (matches(item)) tx.remove(item.id);
    }, undefined);
  }
  estimateBytes(scope: string, namespace?: string) {
    return this.run(async (tx) => {
      let bytes = 0;
      for (const item of await tx.list()) {
        if (expired(item)) tx.remove(item.id);
        else if (item.scope === scope && (namespace === undefined || item.namespace === namespace))
          bytes += item.bytes;
      }
      return bytes;
    }, 0);
  }
}
