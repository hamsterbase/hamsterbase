import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import {
  KeybindingsRegistry,
  KeybindingWeight,
  KeyCode,
  KeyMod,
} from '@hamsterbase/foundation/keybinding';
import { TOGGLE_SEARCH_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { DesktopSearchController } from './components/DesktopSearchController';

/** 注册 ⌘K / Ctrl+K：打开或关闭网页搜索，输入时同样生效。 */
export function registerDesktopSearchDialogContribution(): void {
  KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: TOGGLE_SEARCH_COMMAND_ID,
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyMod.CtrlCmd | KeyCode.KeyK,
    handler: (accessor) => DesktopSearchController.toggle(accessor.get(IInstantiationService)),
  });
}
