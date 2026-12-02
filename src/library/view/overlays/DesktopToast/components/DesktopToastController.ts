import { ToastStore, type ToastOptions } from '@hamsterbase/ui';
import { DesktopOverlayController } from '@/library/workbench/overlay/DesktopOverlayController';
import type {
  DesktopOverlayInitOptions,
  DesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';

export const DESKTOP_TOAST_ID = 'desktop-toast';
export type DesktopToastOptions = ToastOptions;

// 提示的状态、去重与停留时间由组件库的 ToastStore 负责；controller 只把它接入 overlay 层级。
export class DesktopToastController extends DesktopOverlayController {
  static create(options: DesktopToastOptions, service: DesktopOverlayService): void {
    if (!service.getOverlay(DESKTOP_TOAST_ID)) {
      service.createOverlay(
        'toast',
        DESKTOP_TOAST_ID,
        (init) => new DesktopToastController(init, service),
      );
    }
    service.getOverlay<DesktopToastController>(DESKTOP_TOAST_ID)!.store.show(options);
  }

  readonly store = new ToastStore();

  constructor(init: DesktopOverlayInitOptions, service: DesktopOverlayService) {
    super(init, service);
    // 最后一条提示消失后释放 overlay。
    const unsubscribe = this.store.subscribe(() => {
      if (this.store.getSnapshot().length === 0) this.dispose();
    });
    this._register({ dispose: unsubscribe });
  }
}
