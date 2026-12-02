import { localize } from '@/base/locales/nls';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { registerLibrarySwitchAction } from '@/library/registerLibrarySwitchAction';
import type { MenuService } from '@/library/workbench/actions/menuService';
import { DisposableStore } from '@hamsterbase/foundation/lifecycle';
import type { ServicesAccessor } from '@hamsterbase/foundation/instantiation';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import {
  IFolderSelectionService,
  IRecentFolderActions,
} from '../services/folder-selection/folderSelectionService';
import { IFolderWindowService } from '../services/window/folderWindowService';
import { IFolderStorageService } from './services/folder-storage/folderStorageService';

export function registerFolderMenu(menu: MenuService, accessor: ServicesAccessor): void {
  const navigation = accessor.get(ILibraryNavigationService);
  const windows = accessor.get(IFolderWindowService);
  const actions = accessor.get(IRecentFolderActions);
  const selection = accessor.get(IFolderSelectionService);
  const { folder } = accessor.get(IFolderStorageService).info;
  // 分组：设置 | 最近资料库 | 选择、新建资料库 | 在访达中显示、关闭资料库。
  registerLibrarySwitchAction(menu, 'libraryManagement.title', () => navigation.openPicker(), true);
  const library = desktopMenus.library;
  menu.registerAction({
    menu: library,
    order: 30,
    id: 'new-folder',
    label: () => localize('folder.new'),
    run: () => windows.openNewLibrary(),
  });
  menu.registerAction({
    menu: library,
    order: 40,
    id: 'reveal',
    separatorBefore: true,
    label: () => localize('folder.reveal'),
    run: () => actions.reveal(folder),
  });
  menu.registerAction({
    menu: library,
    order: 50,
    id: 'close-library',
    label: () => localize('folder.close'),
    run: () => windows.close(),
  });
  const recentActions = new DisposableStore();
  let previous: typeof selection.recent = [];
  const updateRecent = () => {
    const recent = selection.recent.filter((entry) => entry.folder !== folder);
    if (
      recent.length === previous.length &&
      recent.every(
        (entry, i) => entry.folder === previous[i]?.folder && entry.name === previous[i]?.name,
      )
    )
      return;
    previous = recent;
    recentActions.clear();
    for (const [index, entry] of recent.entries()) {
      recentActions.add(
        menu.registerAction({
          menu: library,
          order: 15,
          id: entry.folder,
          separatorBefore: index === 0,
          label: () => entry.name,
          run: () => actions.open(entry.folder),
        }),
      );
    }
  };
  updateRecent();
  selection.onDidChange(updateRecent);
}
