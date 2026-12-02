import { CommandsRegistry, ICommandService } from '@hamsterbase/foundation/commands';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { localize } from '@/base/locales/nls';
import { SMART_VIEW_SCHEMA_VERSION } from '@/core/smartViewModels';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import {
  OPEN_CONFIRM_DIALOG_COMMAND_ID,
  OPEN_SMART_VIEW_COMMAND_ID,
  DELETE_SMART_VIEW_COMMAND_ID,
  type ConfirmDialogOptions,
} from '@/library/services/dialogs/dialogCommands';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { SmartViewDialogController } from './components/SmartViewDialogController';
export function registerDesktopSmartViewDialogContribution() {
  CommandsRegistry.registerCommand(OPEN_SMART_VIEW_COMMAND_ID, (accessor, id?: string) => {
    const service = accessor.get(ISmartViewService);
    const view = service.getState().views.find((entry) => entry.id === id);
    if (id && (!view || view.schemaVersion > SMART_VIEW_SCHEMA_VERSION)) return;
    const instantiation = accessor.get(IInstantiationService);
    accessor
      .get(IDesktopOverlayService)
      .createOverlay('dialog', OPEN_SMART_VIEW_COMMAND_ID, (init) =>
        instantiation.createInstance(SmartViewDialogController, init, view),
      );
  });
  CommandsRegistry.registerCommand(DELETE_SMART_VIEW_COMMAND_ID, (accessor, id: string) => {
    const service = accessor.get(ISmartViewService);
    const view = service.getState().views.find((entry) => entry.id === id);
    if (!view) return;
    return accessor.get(ICommandService).executeCommand(OPEN_CONFIRM_DIALOG_COMMAND_ID, {
      title: localize('view.deleteTitle'),
      description: localize('view.deleteDescription', {
        name: view.name || localize('view.untitled'),
      }),
      confirmLabel: localize('annotation.deleteAction'),
      danger: true,
      onConfirm: () => service.deleteView(id),
    } satisfies ConfirmDialogOptions);
  });
}
