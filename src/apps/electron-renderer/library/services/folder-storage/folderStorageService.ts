import type { DocumentChangeScope } from '@hamsterbase/domain';
import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type {
  BackgroundDownloadKind,
  FolderLibraryInfo,
  FolderSyncState,
} from '@hamsterbase/library';
import type { LibraryConnection, LibraryConnectionQr } from '@hamsterbase/pairing';
export interface FolderStorageService {
  readonly onDocumentsChanged: Event<DocumentChangeScope>;
  readonly info: Pick<
    FolderLibraryInfo,
    'scope' | 'folder' | 'name' | 'syncTarget' | 'googleDriveTarget' | 'backgroundDownload'
  >;
  readonly syncState: FolderSyncState;
  readonly onDidChange: Event<void>;
  sync(): Promise<void>;
  setBackgroundDownload(kind: BackgroundDownloadKind, enabled: boolean): Promise<void>;
  rename(name: string): Promise<void>;
  reauthorizeGoogleDrive(): Promise<string | undefined>;
  connection(): Promise<LibraryConnection>;
  connectionQr(): Promise<LibraryConnectionQr>;
}
export const IFolderStorageService = createDecorator<FolderStorageService>(
  'hamsterbase.folderStorage',
);
