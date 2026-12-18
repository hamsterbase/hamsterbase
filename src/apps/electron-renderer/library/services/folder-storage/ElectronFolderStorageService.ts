import type { DocumentChangeScope, SyncLifecycle } from '@hamsterbase/domain';
import { Emitter } from '@hamsterbase/foundation/event';
import {
  type BackgroundDownloadKind,
  type FolderLibraryInfo,
  type FolderSyncState,
  authorizeGoogleDrive,
} from '@hamsterbase/library';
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
    private readonly lifecycle: SyncLifecycle,
  ) {
    bridge.onChange((change) => {
      if (typeof change === 'object' && 'documents' in change)
        this.documentsChanged.fire(change.documents);
      else if (change !== 'sync') return;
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
    return this.lifecycle.sync();
  }
  setBackgroundDownload(kind: BackgroundDownloadKind, enabled: boolean) {
    return this.bridge.folders.setBackgroundDownload(kind, enabled);
  }
  async rename(name: string) {
    await this.bridge.folders.rename(name);
    await this.refresh();
  }
  async reauthorizeGoogleDrive() {
    const tokens = await authorizeGoogleDrive({ openMode: 'tab' });
    await this.bridge.folders.reauthorizeGoogleDrive(tokens);
    await this.refresh();
    return tokens.email;
  }
  connection() {
    return this.bridge.folders.connection();
  }
  connectionQr() {
    return this.bridge.folders.connectionQr();
  }
}
