import { ConfirmDialog } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { useService } from '@/base/react/useService';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { OPEN_CONFIRM_DIALOG_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import type { DesktopConfirmController } from './components/DesktopConfirmController';

export function DesktopConfirmDialog() {
  const service = useService(IDesktopOverlayService);
  useWatchEvent(service.onOverlayChange);
  const controller = service.getOverlay<DesktopConfirmController>(OPEN_CONFIRM_DIALOG_COMMAND_ID);
  useWatchEvent(controller?.onStatusChange);
  if (!controller) return null;
  const { options, busy } = controller;
  return (
    <ConfirmDialog
      title={options.title}
      description={options.description}
      error={controller.error}
      confirmLabel={options.confirmLabel}
      cancelLabel={options.cancelLabel ?? localize('common.cancel')}
      danger={options.danger}
      loading={busy}
      zIndex={controller.zIndex}
      onCancel={() => controller.cancel()}
      onConfirm={() => void controller.confirm()}
    />
  );
}
