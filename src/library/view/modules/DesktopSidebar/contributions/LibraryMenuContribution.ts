import { localize } from '@/base/locales/nls';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { DESKTOP_SETTINGS_THEME_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { IMenuService, type MenuService } from '@/library/workbench/actions/menuService';

/** 资料库菜单：打开设置。 */
export class LibraryMenuContribution {
  constructor(@IMenuService menuService: MenuService) {
    menuService.registerAction({
      id: 'settings',
      menu: desktopMenus.library,
      order: 10,
      label: () => localize('settings.title'),
      ariaLabel: () => localize('settings.title'),
      testId: desktopTestIds.settingsOpen,
      href: () => DESKTOP_SETTINGS_THEME_PATH,
      run: (_accessor, context, event) => context.openSettings(event),
    });
  }
}
