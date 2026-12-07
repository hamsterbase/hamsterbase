import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { FolderCreation } from '@/core/folderLibrary';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';
import type { S3ConnectionConfig } from '@/core/storageConnection';

export interface FolderCreationService {
  locationNote(folder: string): string | undefined;
  chooseFolder(): Promise<string | undefined>;
  validateFolder(name: string): Promise<string>;
  prepareS3(connection: S3ConnectionConfig): Promise<string>;
  authorizeGoogleDrive(signal?: AbortSignal): Promise<GoogleDriveTokens>;
  listGoogleDriveLibraries(
    tokens: GoogleDriveTokens,
  ): Promise<readonly GoogleDriveRemoteLibrarySummary[]>;
  exportRecoveryFile(phrase: string): Promise<void>;
  create(options: FolderCreation): Promise<void>;
}
export const IFolderCreationService = createDecorator<FolderCreationService>(
  'hamsterbase.folderCreation',
);
