import { Emitter } from '@hamsterbase/foundation/event';
import type { DocumentChangeScope } from '@/services/synapse/common/libraryDocuments';
import type { FolderLibraryInfo, FolderSyncState } from '@/core/folderLibrary';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { FolderStorageService } from './folderStorageService';

export class ElectronFolderStorageService implements FolderStorageService {
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly documentsChanged = new Emitter<DocumentChangeScope>();
  readonly onDocumentsChanged = this.documentsChanged.event;
  syncState: FolderSyncState = { status: 'local' };
  private revision = 0;

  constructor(
    private readonly bridge: ElectronBridge,
    public info: FolderLibraryInfo,
  ) {
    bridge.onChange((change) => {
      if (typeof change === 'object') this.documentsChanged.fire(change.documents);
      if (typeof change === 'object' || change === 'sync')
        void this.refresh().catch(() => undefined);
    });
  }
  async refresh() {
    const revision = ++this.revision;
    const [target, sync] = await Promise.all([
      this.bridge.folders.target(),
      this.bridge.folders.syncState(),
    ]);
    if (revision !== this.revision || target.kind !== 'library') return;
    this.info = target.library;
    this.syncState = sync;
    this.changed.fire();
  }
  sync() {
    return this.bridge.folders.sync();
  }
  setBackgroundDownload(enabled: boolean) {
    return this.bridge.folders.setBackgroundDownload(enabled);
  }
  connectionQr() {
    return this.bridge.folders.connectionQr();
  }
}
