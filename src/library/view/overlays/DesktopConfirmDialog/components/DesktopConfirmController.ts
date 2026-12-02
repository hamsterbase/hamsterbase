import { DesktopOverlayController } from '@/library/workbench/overlay/DesktopOverlayController';
import type {
  DesktopOverlayInitOptions,
  DesktopOverlayService,
} from '@/library/workbench/overlay/desktopOverlayService';
import type { ConfirmDialogOptions } from '@/library/services/dialogs/dialogCommands';
import { errorMessage } from '@/base/utils/error';

export class DesktopConfirmController extends DesktopOverlayController {
  busy = false;
  error?: string;
  constructor(
    init: DesktopOverlayInitOptions,
    service: DesktopOverlayService,
    readonly options: ConfirmDialogOptions,
  ) {
    super(init, service);
  }
  cancel() {
    if (!this.busy) this.dispose();
  }
  async confirm() {
    if (this.busy) return;
    this.busy = true;
    this.error = undefined;
    this.emit();
    try {
      await this.options.onConfirm();
      this.dispose();
    } catch (error) {
      this.error = errorMessage(error);
      this.busy = false;
      this.emit();
    }
  }
}
