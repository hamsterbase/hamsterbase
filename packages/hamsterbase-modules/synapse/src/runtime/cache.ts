import type { LocalRecordStore } from '../index.js';
import { itemIdSchema } from '../internal/schemas.js';

export class CacheLimitError extends Error {
  constructor() {
    super('Download exceeds the local cache limit');
  }
}

/** 只接受 Web 附件副本或同步进度。原件和 Head 存储始终独立。 */
export class CacheBudget {
  private readonly stores = new Set<{
    records: LocalRecordStore;
    sizes: Map<string, number>;
    root: string;
    indexed: boolean;
  }>();
  private total = 0;
  private tail = Promise.resolve();

  constructor(private limit: number) {}

  private serialize(run: () => Promise<void>) {
    const task = this.tail.then(run);
    this.tail = task.catch(() => {});
    return task;
  }

  /** 第一次需要分配空间时再盘点，打开资料库及按需阅读不扫描附件。 */
  private async index() {
    for (const store of this.stores) {
      if (store.indexed) continue;
      const { records, sizes, root } = store;
      const visit = async (dir: string) => {
        for (const key of await records.readdir(dir)) {
          if (key.endsWith('/')) {
            if (root) await visit(key);
          } else if (root || itemIdSchema.safeParse(key).success) {
            if (sizes.has(key)) continue;
            const bytes = await records.get(key);
            if (bytes && !sizes.has(key)) {
              sizes.set(key, bytes.length);
              this.total += bytes.length;
            }
          }
        }
      };
      await visit(root);
      store.indexed = true;
    }
  }

  private async trim(max: number) {
    for (const { records, sizes } of this.stores) {
      for (const [key, bytes] of sizes) {
        if (this.total <= max) return;
        await records.delete(key);
        sizes.delete(key);
        this.total -= bytes;
      }
    }
  }

  resize(limit: number) {
    return this.serialize(async () => {
      if (limit < this.limit) {
        await this.index();
        await this.trim(limit);
      }
      this.limit = limit;
    });
  }

  wrap(
    records: LocalRecordStore,
    assetRoot = '',
  ): LocalRecordStore & {
    checkSpace(minimum: ReadonlyMap<string, number>): Promise<void>;
    hasSpace(): boolean;
  } {
    const sizes = new Map<string, number>();
    let deletions = 0;
    const store = { records, sizes, root: assetRoot, indexed: false };
    this.stores.add(store);
    return {
      hasSpace: () => this.total < this.limit,
      checkSpace: (minimum) =>
        this.serialize(async () => {
          if (this.limit === Infinity) return;
          await this.index();
          await this.trim(this.limit);
          let remaining = this.limit - this.total;
          for (const [key, bytes] of minimum) {
            if (sizes.has(key)) continue;
            remaining -= bytes;
            if (remaining < 0) throw new CacheLimitError();
          }
        }),
      get: async (key) => {
        // 此前失败的下载可能刚排入分块回滚，后来的读取不能把待删除分块当成已缓存。
        if (assetRoot) await this.tail;
        const before = deletions;
        const bytes = await records.get(key);
        // 文件夹对账时已经读过大部分进度，首次写入无须再逐条读取。
        if (
          !assetRoot &&
          before === deletions &&
          this.limit !== Infinity &&
          !store.indexed &&
          bytes &&
          !sizes.has(key) &&
          itemIdSchema.safeParse(key).success
        ) {
          sizes.set(key, bytes.length);
          this.total += bytes.length;
        }
        return bytes;
      },
      readdir: (dir, prefix) => records.readdir(dir, prefix),
      delete: (key) =>
        this.serialize(async () => {
          await records.delete(key);
          deletions++;
          this.total -= sizes.get(key) ?? 0;
          sizes.delete(key);
        }),
      put: (key, bytes) =>
        this.serialize(async () => {
          if (this.limit !== Infinity) {
            await this.index();
            await this.trim(this.limit);
            if (this.total - (sizes.get(key) ?? 0) + bytes.length > this.limit) {
              // 进度缺失时下一轮会重新核对，不能让下载在没有落盘时报告成功。
              if (assetRoot) throw new CacheLimitError();
              return;
            }
          }
          await records.put(key, bytes);
          this.total += bytes.length - (sizes.get(key) ?? 0);
          sizes.set(key, bytes.length);
        }),
    };
  }
}
