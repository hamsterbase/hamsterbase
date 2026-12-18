import type { ToastAction, ToastVariant } from './Toast';

export interface ToastOptions {
  readonly message: string;
  readonly description?: string;
  readonly variant?: ToastVariant;
  readonly duration?: number;
  readonly action?: ToastAction;
  readonly onClose?: () => void;
}

export interface ToastItem {
  readonly id: string;
  readonly options: ToastOptions;
  /** 相同内容再次出现时递增，Toast 据此重新计时并强调。 */
  readonly revision: number;
}

export interface ToastStoreOptions {
  /** 同时展示的最大条数，超出时移除最早的一条。 */
  readonly max?: number;
}

const isRepeat = (a: ToastOptions, b: ToastOptions) =>
  a.message === b.message &&
  a.description === b.description &&
  (a.variant ?? 'info') === (b.variant ?? 'info') &&
  !a.action &&
  !b.action;

/** Toast 的状态容器，不依赖 React；由应用创建并交给 Toaster 渲染。 */
export class ToastStore {
  private items: readonly ToastItem[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly max: number;
  private nextId = 0;

  constructor(options: ToastStoreOptions = {}) {
    this.max = Math.max(1, options.max ?? 1);
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = () => this.items;

  show(options: ToastOptions): string {
    const repeated = this.items.find((item) => isRepeat(item.options, options));
    if (repeated) {
      this.commit(
        this.items.map((item) =>
          item === repeated ? { ...item, options, revision: item.revision + 1 } : item,
        ),
      );
      return repeated.id;
    }
    const id = `toast-${++this.nextId}`;
    this.commit([...this.items, { id, options, revision: 0 }].slice(-this.max));
    return id;
  }

  /** 不传 id 时关闭全部。 */
  dismiss(id?: string): void {
    const next = id === undefined ? [] : this.items.filter((item) => item.id !== id);
    if (next.length !== this.items.length) this.commit(next);
  }

  private commit(next: readonly ToastItem[]) {
    const removed = this.items.filter((item) => !next.some(({ id }) => id === item.id));
    this.items = next;
    const snapshot = [...this.listeners];
    for (const listener of snapshot) listener();
    for (const item of removed) item.options.onClose?.();
  }
}
