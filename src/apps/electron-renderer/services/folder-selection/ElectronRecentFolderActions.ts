import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import type { RecentFolderActions } from './folderSelectionService';

export class ElectronRecentFolderActions implements RecentFolderActions {
  constructor(
    private readonly bridge: ElectronBridge,
    private readonly navigation: LibraryNavigationService,
  ) {}
  open(folder: string) {
    return this.navigation.open(folder);
  }
  reveal(folder: string) {
    return this.bridge.folders.reveal(folder);
  }
  forget(folder: string) {
    return this.bridge.folders.forget(folder);
  }
}
