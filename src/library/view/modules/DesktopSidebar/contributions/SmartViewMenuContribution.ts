import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { createElement } from 'react';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { localize } from '@/base/locales/nls';
import { SMART_VIEW_SCHEMA_VERSION } from '@/core/smartViewModels';
import {
  DELETE_SMART_VIEW_COMMAND_ID,
  OPEN_SMART_VIEW_COMMAND_ID,
} from '@/library/services/dialogs/dialogCommands';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { IMenuService, type MenuService } from '@/library/workbench/actions/menuService';
export class SmartViewMenuContribution {
  constructor(@IMenuService menus: MenuService) {
    const menu = desktopMenus.smartView;
    const icon = (component: typeof Copy) =>
      createElement(component, { size: 14, strokeWidth: 1.5 });
    menus.registerAction({
      menu,
      id: 'edit',
      order: 1,
      label: () => localize('view.editTitle'),
      icon: icon(Pencil),
      enabled: (view) => view.schemaVersion <= SMART_VIEW_SCHEMA_VERSION,
      run: async (a, view) => {
        await a.get(ICommandService).executeCommand(OPEN_SMART_VIEW_COMMAND_ID, view.id);
      },
    });
    menus.registerAction({
      menu,
      id: 'copy',
      order: 2,
      label: () => localize('view.copyRule'),
      icon: icon(Copy),
      enabled: (view) => Boolean(view.rule.trim()),
      run: async (a, view) => {
        const commands = a.get(ICommandService);
        await a.get(IClipboardService).writeText(view.rule);
        await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
          message: localize('common.copied'),
        });
      },
    });
    menus.registerAction({
      menu,
      id: 'delete',
      order: 3,
      separatorBefore: true,
      danger: true,
      label: () => localize('view.delete'),
      icon: icon(Trash2),
      run: async (a, view) => {
        await a.get(ICommandService).executeCommand(DELETE_SMART_VIEW_COMMAND_ID, view.id);
      },
    });
  }
}
