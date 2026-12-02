import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { FolderLibraryInfo, FolderSyncState } from '@/core/folderLibrary';
import type { LibraryConnectionQr } from '@/core/libraryConnectionQr';
import type { ExternalLibrarySync } from '@/library/services/webpage-sync/WebpageSyncTriggersContribution';

export interface FolderStorageService extends ExternalLibrarySync {
  readonly info: Pick<FolderLibraryInfo, 'scope' | 'folder' | 'syncTarget' | 'backgroundDownload'>;
  readonly syncState: FolderSyncState;
  readonly onDidChange: Event<void>;
  setBackgroundDownload(enabled: boolean): Promise<void>;
  connectionQr(): Promise<LibraryConnectionQr>;
}
export const IFolderStorageService = createDecorator<FolderStorageService>(
  'hamsterbase.folderStorage',
);
