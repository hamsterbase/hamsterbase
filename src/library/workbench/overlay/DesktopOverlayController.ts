import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import type {
  DesktopOverlayInitOptions,
  DesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';

// 统一处理状态通知和幂等释放，业务 controller 只负责自己的交互状态。
export abstract class DesktopOverlayController extends Disposable {
  private readonly statusChangeEmitter = new Emitter<void>();
  readonly onStatusChange = this.statusChangeEmitter.event;
  private disposedValue = false;

  constructor(
    private readonly overlayOptions: DesktopOverlayInitOptions,
    private readonly overlayService: DesktopOverlayService,
  ) {
    super();
  }

  get zIndex(): number {
    return this.overlayOptions.index;
  }
  get disposed(): boolean {
    return this.disposedValue;
  }

  protected emit(): void {
    if (!this.disposedValue) this.statusChangeEmitter.fire();
  }

  override dispose(): void {
    if (this.disposedValue) return;
    this.disposedValue = true;
    this.overlayService.removeOverlay(this.overlayOptions.instanceId);
    this.statusChangeEmitter.dispose();
    super.dispose();
  }
}
