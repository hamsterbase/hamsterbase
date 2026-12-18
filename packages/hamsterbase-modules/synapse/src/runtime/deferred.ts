import { duration } from './config.js';
import { settle } from './scheduler.js';

interface WriteOptions<K, V> {
  saveDelay: number;
  save(key: K, value: V): Promise<unknown>;
  cacheDelay?: number;
  cache?: {
    write(key: K, value: V): void;
    remove(key: K, saved: V): void;
  };
  onCached?(): void;
  onError?(error: unknown): void;
}

/** 按键保留最新值。缓存按最后一次编辑防抖，正式写入从首次编辑起计时。 */
export class DeferredWrites<K, V> {
  private readonly pending = new Map<K, { value: V; attempted?: boolean }>();
  private saving?: Promise<void>;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private cacheTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;

  constructor(private readonly options: WriteOptions<K, V>) {
    duration(options.saveDelay, 'save delay');
    duration(options.cacheDelay ?? 0, 'cache delay');
  }

  get(key: K) {
    return this.pending.get(key)?.value;
  }

  set(key: K, value: V) {
    if (this.disposed) throw new Error('Writes disposed');
    this.pending.set(key, { value });
    clearTimeout(this.cacheTimer);
    if (this.options.cache || this.options.onCached) {
      this.cacheTimer = setTimeout(() => {
        this.cache();
        this.options.onCached?.();
      }, this.options.cacheDelay ?? 0);
    }
    this.saveTimer ??= setTimeout(() => {
      void this.flush().catch((error) => this.options.onError?.(error));
    }, this.options.saveDelay);
  }

  private cache() {
    if (this.cacheTimer === undefined) return;
    clearTimeout(this.cacheTimer);
    this.cacheTimer = undefined;
    for (const [key, entry] of this.pending) {
      try {
        this.options.cache?.write(key, entry.value);
      } catch {
        // 缓存空间不足不能阻塞正式保存。
      }
    }
  }

  flush(): Promise<void> {
    this.cache();
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.saving) {
      // drain 最后一次检查与 finally 释放之间也可能收到新值。
      return this.saving.then(
        () => (this.pending.size ? this.flush() : undefined),
        // 本次 flush 已取消新值的定时器。失败的旧版本留给显式重试，新增写入仍须完成。
        (error: unknown) => settle([Promise.reject(error), this.start(true)]),
      );
    }
    return this.start(false);
  }

  private start(onlyNew: boolean) {
    if (this.saving) return this.saving;
    if (!this.pending.size) return Promise.resolve();
    this.saving = this.drain(onlyNew).finally(() => {
      this.saving = undefined;
    });
    return this.saving;
  }

  private async drain(onlyNew: boolean) {
    while (this.pending.size && !this.disposed) {
      const entries = Array.from(this.pending).filter(([, entry]) => !onlyNew || !entry.attempted);
      if (!entries.length) return;
      await settle(
        entries.map(async ([key, entry]) => {
          entry.attempted = true;
          await this.options.save(key, entry.value);
          if (this.pending.get(key) !== entry) return;
          this.pending.delete(key);
          try {
            this.options.cache?.remove(key, entry.value);
          } catch {
            // 文档已经保存，清理失败时由读取方校验缓存版本。
          }
        }),
      );
    }
  }

  dispose() {
    this.cache();
    clearTimeout(this.saveTimer);
    this.disposed = true;
    this.pending.clear();
  }
}
