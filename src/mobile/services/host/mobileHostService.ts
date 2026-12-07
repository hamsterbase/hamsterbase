import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { Event } from '@hamsterbase/foundation/event';
import type { FolderSyncState } from '@/core/folderLibrary';
import type { DocumentChangeScope } from '@/services/synapse/common/libraryDocuments';

export interface MobileLibraryStorage {
  readonly synced: boolean;
  readonly onDocumentsChanged: Event<DocumentChangeScope>;
  readonly onDidChange: Event<void>;
  readonly syncState: FolderSyncState;
  readonly backgroundDownload: boolean;
  setBackgroundDownload(enabled: boolean): Promise<void>;
  sync(): Promise<void>;
  size(): Promise<number>;
  deleteLibrary(): Promise<void>;
}

export interface MobileHostService {
  openExternal(url: string): void;
  /** 原生安装包的发布版本号；网页版和未提供版本号的旧安装包为空。 */
  readonly version?: string;
  readonly storage?: MobileLibraryStorage;
  readonly onActiveChange?: Event<boolean>;
}
export const IMobileHostService = createDecorator<MobileHostService>('hamsterbase.mobile.host');
