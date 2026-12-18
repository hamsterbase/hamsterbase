/** Paint the mounted window once per frame. When input pauses, let the SDK
 * measure or load its neighbours. A navigation always takes priority over I/O. */
export class LayoutUpdates {
  private frame?: number;
  private timer?: ReturnType<typeof setTimeout>;
  private background?: AbortController;
  private dirty = false;
  private holds = 0;
  private stopped = false;
  private delay = 100;
  private running = new Set<Promise<void>>();
  private pending?: { resolve(): void; reject(error: unknown): void };
  private settled = Promise.resolve();

  constructor(
    private preview: () => void,
    private finish: (signal: AbortSignal) => Promise<void>
  ) {}

  request(preview = true, delay = 100) {
    if (this.stopped) return;
    if (!this.pending) {
      this.settled = new Promise<void>((resolve, reject) => {
        this.pending = { resolve, reject };
      });
      // Setters are fire-and-forget. Errors remain observable via whenReady().
      this.settled.catch(() => {});
    }
    this.dirty ||= preview;
    this.delay = delay;
    this.restart();
  }

  restart() {
    this.cancelBackground();
    this.queue();
  }

  private cancelBackground() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.background?.abort();
    this.background = undefined;
  }

  hold() {
    this.holds++;
    this.cancelBackground();
  }

  release() {
    this.holds--;
    this.queue();
  }

  flushPreview() {
    if (!this.dirty || this.stopped) return;
    this.dirty = false;
    this.preview();
  }

  private queue() {
    if (this.holds || !this.pending || this.stopped) return;
    if (this.dirty && !document.hidden) {
      if (this.frame === undefined)
        this.frame = requestAnimationFrame(() => {
          this.frame = undefined;
          if (!this.holds) {
            try {
              this.flushPreview();
            } catch (error) {
              this.cancelBackground();
              this.pending?.reject(error);
              this.pending = undefined;
            }
            this.queue();
          }
        });
    }
    // The timer also allows whenReady() to settle in a hidden document where
    // the browser may suspend animation frames after a request was scheduled.
    if (this.timer === undefined && !this.background)
      this.timer = setTimeout(() => {
        const work = this.run();
        this.running.add(work);
        void work.then(() => this.running.delete(work));
      }, this.delay);
  }

  private async run() {
    this.timer = undefined;
    const controller = new AbortController();
    this.background = controller;
    try {
      this.flushPreview();
      await this.finish(controller.signal);
      if (!controller.signal.aborted) this.pending?.resolve();
    } catch (error) {
      if (!controller.signal.aborted) this.pending?.reject(error);
    } finally {
      if (this.background === controller) {
        this.background = undefined;
        this.pending = undefined;
      }
    }
  }

  whenSettled() {
    return this.settled;
  }
  get isPending() {
    return !!this.pending;
  }

  dispose() {
    this.stopped = true;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.cancelBackground();
    this.pending?.resolve();
    this.pending = undefined;
    return Promise.all(this.running);
  }
}
