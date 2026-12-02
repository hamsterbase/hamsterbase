import { CommandsRegistry } from '@hamsterbase/foundation/commands';
import {
  SHOW_TOAST_COMMAND_ID,
  type ShowToastOptions,
} from '@/library/services/toast/showToastCommand';
import { openDesktopToast } from './openDesktopToast';

/** 注册显示提示的命令，供 service 与其他 overlay 调用。 */
export function registerDesktopToastContribution(): void {
  CommandsRegistry.registerCommand(SHOW_TOAST_COMMAND_ID, (accessor, options: ShowToastOptions) =>
    openDesktopToast(accessor, options),
  );
}
