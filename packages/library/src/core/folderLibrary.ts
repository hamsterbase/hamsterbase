import type { GoogleDriveTokens } from './googleDrive';
import type { GoogleDriveConnectionConfig, S3ConnectionConfig } from './storageConnection';

/** 展示用的 S3 同步目标（不含访问密钥）。 */
export type FolderSyncTarget = Pick<
  S3ConnectionConfig,
  'endpoint' | 'region' | 'bucket' | 'prefix'
>;

/** 展示用的 Google Drive 同步目标（不含刷新令牌）。 */
export type FolderGoogleDriveSyncTarget = GoogleDriveConnectionConfig;

export interface GoogleDriveFolderConnection {
  readonly rootId?: string;
  readonly tokens: GoogleDriveTokens;
}

export type BackgroundDownloadKind = 'webpages' | 'ebooks';

/** 用于显示资料库及同步状态的元数据。 */
export interface FolderLibraryInfo {
  readonly scope: string;
  readonly folder: string;
  readonly name: string;
  readonly createdAt: number;
  readonly backgroundDownload: Readonly<Record<BackgroundDownloadKind, boolean>>;
  readonly syncTarget?: FolderSyncTarget;
  readonly googleDriveTarget?: FolderGoogleDriveSyncTarget;
}
export type FolderSyncProvider = 's3' | 'google-drive';

export interface RecentFolder {
  readonly scope: string;
  readonly name: string;
  readonly folder: string;
  readonly open: boolean;
  readonly synced: boolean;
  readonly syncProvider?: FolderSyncProvider;
  readonly error?: string;
}
export interface FolderCreation {
  readonly name: string;
  readonly connection?: S3ConnectionConfig;
  readonly googleDrive?: GoogleDriveFolderConnection;
  /** Google Drive 新建时为 false，从 Google Drive 恢复已有库时为 true。 */
  readonly googleDriveRestore?: boolean;
  readonly recoveryPhrase?: string;
  readonly backedUpRecoveryPhrase?: string;
  readonly viaPair?: boolean;
}
export interface FolderSyncState {
  readonly status: 'local' | 'pending' | 'syncing' | 'ready' | 'error';
  readonly remaining?: number;
  readonly error?: string;
  readonly failedWebpageIds?: readonly string[];
}
export type FolderWindowTarget =
  | {
      kind: 'picker';
      selectedFolder?: string;
      page?: 'new';
      error?: string;
    }
  | { kind: 'library'; library: FolderLibraryInfo };
