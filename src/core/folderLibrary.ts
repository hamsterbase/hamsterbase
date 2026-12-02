import type { S3ConnectionConfig } from './storageConnection';

/** 展示用的 S3 同步目标（不含访问密钥）。 */
export type FolderSyncTarget = Pick<
  S3ConnectionConfig,
  'endpoint' | 'region' | 'bucket' | 'prefix'
>;

/** 用于显示资料库及同步状态的元数据。 */
export interface FolderLibraryInfo {
  readonly scope: string;
  readonly folder: string;
  readonly name: string;
  readonly createdAt: number;
  readonly backgroundDownload: boolean;
  readonly syncTarget?: FolderSyncTarget;
}
export interface RecentFolder {
  readonly scope: string;
  readonly name: string;
  readonly folder: string;
  readonly open: boolean;
  readonly synced: boolean;
  readonly error?: string;
}
export interface FolderCreation {
  readonly name: string;
  readonly connection?: S3ConnectionConfig;
  readonly recoveryPhrase?: string;
  readonly backedUpRecoveryPhrase?: string;
}
export interface FolderSyncState {
  readonly status: 'local' | 'pending' | 'syncing' | 'ready' | 'error';
  readonly remaining?: number;
  readonly error?: string;
}
export type FolderWindowTarget =
  | {
      kind: 'picker';
      selectedFolder?: string;
      page?: 'new';
      error?: string;
    }
  | { kind: 'library'; library: FolderLibraryInfo };
