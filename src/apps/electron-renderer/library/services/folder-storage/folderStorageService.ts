import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { FolderLibraryInfo, FolderSyncState } from '@/core/folderLibrary';
import type { LibraryConnection, LibraryConnectionQr } from '@/core/libraryConnectionQr';
import type { ExternalLibrarySync } from '@/library/services/webpage-sync/WebpageSyncTriggersContribution';

export interface FolderStorageService extends ExternalLibrarySync {
  readonly info: Pick<
    FolderLibraryInfo,
    'scope' | 'folder' | 'name' | 'syncTarget' | 'googleDriveTarget' | 'backgroundDownload'
  >;
  readonly syncState: FolderSyncState;
  readonly onDidChange: Event<void>;
  setBackgroundDownload(enabled: boolean): Promise<void>;
  rename(name: string): Promise<void>;
  reauthorizeGoogleDrive(): Promise<string | undefined>;
  connection(): Promise<LibraryConnection>;
  connectionQr(): Promise<LibraryConnectionQr>;
}
export const IFolderStorageService = createDecorator<FolderStorageService>(
  'hamsterbase.folderStorage',
);
