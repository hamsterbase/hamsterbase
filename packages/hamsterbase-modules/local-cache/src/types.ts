/** 缓存项所属的空间。`scope` 通常是资料库，`namespace` 区分用途，例如翻译。 */
export interface CacheNamespace {
  readonly scope: string;
  readonly namespace: string;
  /** 数据格式版本。读取到其他版本的项时直接丢弃。 */
  readonly schemaVersion: number;
  /** 写入后多久过期。不设置时只按容量淘汰。 */
  readonly ttlMs?: number;
  /** 同一空间的容量上限，不超过整体容量。 */
  readonly maxBytes?: number;
}

/** 可丢弃的本地 JSON 数据。读取失效、过期或不可用的项时返回 undefined。 */
export interface LocalCache {
  get<T>(space: CacheNamespace, key: string): Promise<T | undefined>;
  set<T>(space: CacheNamespace, key: string, value: T): Promise<void>;
  /** 在同一个读写事务中合并增量，避免多窗口丢失已完成的写入。 */
  update<T>(
    space: CacheNamespace,
    key: string,
    merge: (current: T | undefined) => T,
  ): Promise<void>;
  delete(space: CacheNamespace, key: string): Promise<void>;
  deleteByPrefix(space: CacheNamespace, prefix: string): Promise<void>;
  clearNamespace(space: CacheNamespace): Promise<void>;
  clearScope(scope: string): Promise<void>;
  estimateBytes(scope: string, namespace?: string): Promise<number>;
}

export interface CacheMetadata {
  id: string;
  scope: string;
  namespace: string;
  key: string;
  version: number;
  bytes: number;
  accessed: number;
  expires?: number;
}

/** 元数据与正文分开存储，统计和淘汰不读取其他项的内容。 */
export interface CacheTransaction {
  metadata(id: string): Promise<CacheMetadata | undefined>;
  list(): Promise<CacheMetadata[]>;
  read(id: string): Promise<string | undefined>;
  touch(item: CacheMetadata): void;
  write(id: string, json: string): void;
  remove(id: string): void;
}
