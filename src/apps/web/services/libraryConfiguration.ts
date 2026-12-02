import type { S3StorageConnection } from '@/core/storageConnection';

export interface LibraryConfiguration {
  readonly libraryId: string;
  readonly libraryScope: string;
  readonly name?: string;
  readonly createdAt: number;
  readonly storage: S3StorageConnection;
  readonly recoveryPhrase: string;
}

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
}

export interface WebLibraryConfigurationStore {
  list(): Promise<readonly LibraryConfiguration[]>;
  prepare(storage: S3StorageConnection): Promise<string>;
  create(request: CreateLibraryRequest): Promise<LibraryConfiguration>;
  restore(request: RestoreLibraryRequest): Promise<LibraryConfiguration>;
  delete(id: string): Promise<void>;
  current(id?: string): Promise<LibraryConfiguration | undefined>;
}
