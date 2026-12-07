import { localize } from '@/base/locales/nls';
import type { FolderCreation } from '@/core/folderLibrary';
import type { GoogleDriveTokens } from '@/core/googleDrive';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import { authorizeGoogleDrive } from '@/services/synapse/common/googleDriveOAuth';
import type { FolderCreationService } from './folderCreationService';

export class ElectronFolderCreationService implements FolderCreationService {
  constructor(private readonly bridge: ElectronBridge) {}
  locationNote(folder: string) {
    return folder.includes('Mobile Documents') ? localize('folder.iCloud') : undefined;
  }
  chooseFolder() {
    return this.bridge.folders.chooseFolder();
  }
  validateFolder(name: string) {
    return this.bridge.folders.validateFolder(name);
  }
  prepareS3(connection: S3ConnectionConfig) {
    return this.bridge.folders.prepareS3(connection);
  }
  authorizeGoogleDrive(signal?: AbortSignal) {
    return authorizeGoogleDrive({ openMode: 'tab', signal });
  }
  listGoogleDriveLibraries(tokens: GoogleDriveTokens) {
    return this.bridge.folders.listGoogleDriveLibraries(tokens);
  }
  exportRecoveryFile(phrase: string) {
    return this.bridge.folders.exportPreparedRecoveryFile(phrase);
  }
  create(options: FolderCreation) {
    return this.bridge.folders.create(options);
  }
}
