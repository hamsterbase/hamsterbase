import { registerLibrarySwitchAction } from '@/library/registerLibrarySwitchAction';
import type { MenuService } from '@/library/workbench/actions/menuService';
import type { ServicesAccessor } from '@hamsterbase/foundation/instantiation';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';

export function registerFolderMenu(menu: MenuService, accessor: ServicesAccessor): void {
  const navigation = accessor.get(ILibraryNavigationService);
  registerLibrarySwitchAction(menu, 'folder.manageLibraries', () => navigation.openPicker());
}
