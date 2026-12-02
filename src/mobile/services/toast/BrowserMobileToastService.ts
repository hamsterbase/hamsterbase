import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { errorMessage } from '@/base/utils/error';
import type { MobileToastItem, MobileToastOptions, MobileToastService } from './mobileToastService';

const DEFAULT_DURATION_MS = 3200;
const ACTION_DURATION_MS = 5500;

export class BrowserMobileToastService extends Disposable implements MobileToastService {
  declare readonly _serviceBrand: undefined;
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  private nextId = 1;
  private currentToast: MobileToastItem | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this._register(toDisposable(() => this.clearTimer()));
  }

  get current(): MobileToastItem | undefined {
    return this.currentToast;
  }

  show(options: MobileToastOptions): void {
    this.clearTimer();
    const id = this.nextId++;
    const variant = options.variant ?? 'info';
    this.currentToast = {
      id,
      message: options.message,
      variant,
      action: options.action,
      busy: false,
    };
    this.changeEmitter.fire();
    const duration =
      options.durationMs ?? (options.action ? ACTION_DURATION_MS : DEFAULT_DURATION_MS);
    this.timer = setTimeout(() => {
      if (this.currentToast?.id === id && !this.currentToast.busy) {
        this.currentToast = undefined;
        this.timer = undefined;
        this.changeEmitter.fire();
      }
    }, duration);
  }

  dismiss(id?: number): void {
    if (!this.currentToast) return;
    if (id !== undefined && this.currentToast.id !== id) return;
    this.clearTimer();
    this.currentToast = undefined;
    this.changeEmitter.fire();
  }

  async runAction(id: number): Promise<void> {
    const toast = this.currentToast;
    if (!toast || toast.id !== id || !toast.action || toast.busy) return;
    this.clearTimer();
    this.currentToast = { ...toast, busy: true };
    this.changeEmitter.fire();
    try {
      await toast.action.run();
      if (this.currentToast?.id === id) {
        this.currentToast = undefined;
        this.changeEmitter.fire();
      }
    } catch (cause) {
      this.show({ message: errorMessage(cause), variant: 'error' });
    }
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}
