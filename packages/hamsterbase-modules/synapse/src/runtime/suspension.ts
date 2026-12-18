/** 协调跨进程的批次边界。恢复时先等宿主提交本地编辑，期间新批次可以继续持有暂停。 */
export class SyncSuspension {
  private count = 0;
  private generation = 0;
  private applied = false;
  private pending = false;
  private tail = Promise.resolve();
  private external = 0;
  private readonly releasing = new Set<Promise<void>>();

  constructor(
    private readonly host: {
      setPaused(paused: boolean, syncOnResume: boolean): Promise<void>;
      flush(): Promise<void>;
      flushParticipants?(): Promise<void>;
    },
  ) {}

  get paused() {
    return this.count > 0;
  }

  async settled() {
    if (this.releasing.size) await Promise.all(this.releasing);
    await this.tail;
  }

  suspend(options?: { readonly syncOnResume?: boolean }) {
    this.pending ||= !!options?.syncOnResume;
    this.external++;
    const release = this.hold();
    let disposed = false;
    return {
      dispose: () => {
        if (disposed) return;
        disposed = true;
        if (--this.external || !this.host.flushParticipants) return release();
        // 等待业务队列时仍持有暂停，但不占用 IPC 队列。队列内的批次可以正常进入并退出。
        const done = this.host.flushParticipants().finally(() => {
          release();
          return this.tail;
        });
        this.releasing.add(done);
        const remove = () => this.releasing.delete(done);
        void done.then(remove, remove);
      },
    };
  }

  async batch<T>(run: () => T | Promise<T>) {
    const release = this.hold();
    try {
      await this.tail;
      return await run();
    } finally {
      release();
      await this.tail;
    }
  }

  private hold() {
    if (++this.count === 1) this.transition(true);
    return () => {
      if (--this.count === 0) this.transition(false);
    };
  }

  private transition(paused: boolean) {
    const generation = ++this.generation;
    this.tail = this.tail
      .catch(() => {})
      .then(async () => {
        if (paused) {
          // 同一轮挂起后立即恢复，宿主也必须先取得暂停句柄，才能合并待发布的任务。
          if (!this.applied) await this.host.setPaused(true, false);
          this.applied = true;
          return;
        }
        if (generation !== this.generation) return;
        try {
          await this.host.flush();
        } finally {
          if (generation === this.generation) {
            const sync = this.pending;
            this.pending = false;
            this.applied = false;
            await this.host.setPaused(false, sync);
          }
        }
      });
    // 宿主也可以通过 settled 等待并处理 IPC 异常。
    void this.tail.catch(() => {});
  }
}
