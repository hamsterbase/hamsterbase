/** 让同一视图的编辑和刷新按调用顺序完成。连续的刷新请求只合并尚未开始的部分。 */
export class OperationQueue {
  private tail = Promise.resolve();
  private queuedRefresh?: Promise<void>;

  enqueue<T>(operation: () => Promise<T>): Promise<T> {
    this.queuedRefresh = undefined;
    const result = this.tail.then(operation);
    // 失败由本次调用者处理，后续保存和关闭仍可继续。
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  refresh(operation: () => Promise<void>) {
    if (this.queuedRefresh) return this.queuedRefresh;
    const result = this.enqueue(() => {
      if (this.queuedRefresh === result) this.queuedRefresh = undefined;
      return operation();
    });
    this.queuedRefresh = result;
    return result;
  }

  flush() {
    return this.tail;
  }
}

/** 同一连接共享核对。切换连接后先等旧任务的本地写入结束，再重新核对。 */
export class ConnectionCheck {
  private active?: { signal: AbortSignal; promise: Promise<void> };

  get current() {
    return this.active?.promise;
  }

  run(signal: AbortSignal, check: () => Promise<void>) {
    if (signal.aborted) return Promise.reject(signal.reason);
    const previous = this.active;
    if (previous?.signal === signal) return previous.promise;
    const promise = (async () => {
      if (previous) await previous.promise.catch(() => {});
      if (signal.aborted) throw signal.reason;
      await check();
      if (signal.aborted) throw signal.reason;
    })().finally(() => {
      if (this.active?.promise === promise) this.active = undefined;
    });
    this.active = { signal, promise };
    return promise;
  }
}

/** 串行化同键的本地读改写，不让网络发布阻塞后续保存。 */
export class Operations {
  private readonly writes = new Map<string, Promise<unknown>>();
  private readonly pending = new Set<Promise<unknown>>();
  private closed = false;

  track<T>(run: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('Library closed'));
    const result = run().finally(() => this.pending.delete(result));
    this.pending.add(result);
    return result;
  }

  write<T>(key: string, run: () => Promise<T>) {
    return this.track(() => {
      const task = Promise.resolve(this.writes.get(key))
        .catch(() => {})
        .then(run)
        .finally(() => {
          if (this.writes.get(key) === task) this.writes.delete(key);
        });
      this.writes.set(key, task);
      return task;
    });
  }

  get writing() {
    return this.writes.size > 0;
  }

  async flush() {
    const results = await Promise.allSettled(this.writes.values());
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }

  async close() {
    this.closed = true;
    await Promise.allSettled(this.pending);
  }
}

export function share<T>(map: Map<string, Promise<T>>, key: string, run: () => Promise<T>) {
  const existing = map.get(key);
  if (existing) return existing;
  const task = run().finally(() => map.delete(key));
  map.set(key, task);
  return task;
}

/** 多个命名空间和显式下载共用配额，修改上限不取消已开始的传输。 */
export class DownloadQueue {
  private running = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private concurrency: number) {}

  get limit() {
    return this.concurrency;
  }

  configure(concurrency: number) {
    this.concurrency = concurrency;
    this.drain();
  }

  private drain() {
    while (this.running < this.concurrency && this.waiting.length) {
      this.running++;
      this.waiting.shift()!();
    }
  }

  async run<T>(task: () => Promise<T>) {
    await new Promise<void>((resolve) => {
      this.waiting.push(resolve);
      this.drain();
    });
    try {
      return await task();
    } finally {
      this.running--;
      this.drain();
    }
  }
}
