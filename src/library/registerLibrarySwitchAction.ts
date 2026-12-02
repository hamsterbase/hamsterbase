import { desktopTestIds } from './view/shared/desktopTestIds';
import { localize, type MessageKey } from '@/base/locales/nls';
import type { MenuService } from '@/library/workbench/actions/menuService';
import { desktopMenus } from './services/desktop-menus/desktopMenus';

export function registerLibrarySwitchAction(
  menu: MenuService,
  label: MessageKey,
  open: () => void | Promise<void>,
  separatorBefore = false,
): void {
  menu.registerAction({
    id: 'exit',
    menu: desktopMenus.library,
    order: 20,
    separatorBefore,
    label: () => localize(label),
    testId: desktopTestIds.librarySwitch,
    run: open,
  });
}
