import { CommandsRegistry } from '@hamsterbase/foundation/commands';
import {
  OPEN_CONFIRM_DIALOG_COMMAND_ID,
  type ConfirmDialogOptions,
} from '@/library/services/dialogs/dialogCommands';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { DesktopConfirmController } from './components/DesktopConfirmController';
export function registerDesktopConfirmDialogContribution() {
  CommandsRegistry.registerCommand(
    OPEN_CONFIRM_DIALOG_COMMAND_ID,
    (accessor, options: ConfirmDialogOptions) => {
      const overlays = accessor.get(IDesktopOverlayService);
      overlays.createOverlay(
        'dialog',
        OPEN_CONFIRM_DIALOG_COMMAND_ID,
        (init) => new DesktopConfirmController(init, overlays, options),
      );
    },
  );
}
