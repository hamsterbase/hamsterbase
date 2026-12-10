import type { GoogleDriveStorageConnection, S3StorageConnection } from '@/core/storageConnection';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';

export interface S3LibraryConfiguration {
  readonly libraryId: string;
  readonly libraryScope: string;
  readonly name?: string;
  readonly createdAt: number;
  readonly storage: S3StorageConnection;
  readonly recoveryPhrase: string;
}

export interface GoogleDriveLibraryConfiguration {
  readonly libraryId: string;
  readonly libraryScope: string;
  readonly name?: string;
  readonly createdAt: number;
  readonly storage: GoogleDriveStorageConnection;
  readonly recoveryPhrase: string;
}

export type LibraryConfiguration = S3LibraryConfiguration | GoogleDriveLibraryConfiguration;

export interface CreateLibraryRequest {
  readonly storage: S3StorageConnection;
  readonly name?: string;
  readonly createdAt?: number;
  /** prepare() 生成、用户确认已备份的恢复短语。 */
  readonly recoveryPhrase: string;
}

export interface RestoreLibraryRequest {
  readonly storage: S3StorageConnection;
  readonly name?: string;
  readonly recoveryPhrase: string;
  readonly viaPair?: boolean;
}

export interface CreateGoogleDriveLibraryRequest {
  readonly name: string;
  readonly rootId?: string;
  readonly tokens: GoogleDriveTokens;
  readonly createdAt?: number;
}

export interface RestoreGoogleDriveLibraryRequest {
  readonly name: string;
  readonly rootId: string;
  readonly tokens: GoogleDriveTokens;
}

export interface WebLibraryConfigurationStore {
  list(): Promise<readonly LibraryConfiguration[]>;
  prepare(storage: S3StorageConnection): Promise<string>;
  create(request: CreateLibraryRequest): Promise<LibraryConfiguration>;
  restore(request: RestoreLibraryRequest): Promise<LibraryConfiguration>;
  createGoogleDrive(request: CreateGoogleDriveLibraryRequest): Promise<LibraryConfiguration>;
  listGoogleDriveLibraries(
    tokens: GoogleDriveTokens,
  ): Promise<readonly GoogleDriveRemoteLibrarySummary[]>;
  restoreGoogleDrive(request: RestoreGoogleDriveLibraryRequest): Promise<LibraryConfiguration>;
  rename(id: string, name: string): Promise<LibraryConfiguration>;
  reauthorizeGoogleDrive(id: string, tokens: GoogleDriveTokens): Promise<LibraryConfiguration>;
  delete(id: string): Promise<void>;
  current(id?: string): Promise<LibraryConfiguration | undefined>;
}
