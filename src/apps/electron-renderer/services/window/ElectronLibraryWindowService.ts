import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { LibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import type { FolderWindowService } from './folderWindowService';

export class ElectronLibraryWindowService implements LibraryNavigationService, FolderWindowService {
  constructor(private readonly bridge: ElectronBridge) {}

  resolveTarget() {
    return this.bridge.folders.target();
  }
  onTargetChanged(listener: () => void) {
    return this.bridge.onChange((change) => {
      if (change === 'target') listener();
    });
  }
  open(folder: string) {
    return this.bridge.folders.open(folder);
  }
  openPicker() {
    return this.bridge.folders.picker();
  }
  openNewLibrary() {
    return this.bridge.folders.picker('new');
  }
  close() {
    return this.bridge.folders.close();
  }
}
