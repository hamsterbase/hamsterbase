import type { MessageKey } from '@/base/locales/common/messages';
import { desktopTestIds } from './view/shared/desktopTestIds';
import { localize } from '@/base/locales/nls';
import type { MenuService } from '@hamsterbase/workbench';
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
