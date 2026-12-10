import type { ClipboardService } from '@/platform/clipboard/common/clipboardService';
import type {
  AppUpdateCommands,
  AppUpdateState,
} from '@/platform/app-update/common/appUpdateService';
import type {
  FolderCreation,
  FolderWindowTarget,
  FolderSyncState,
  RecentFolder,
} from '@/core/folderLibrary';
import type { InboxServerState } from '@/core/inboxServer';
import type { LegacyFolderImportState } from '@/core/legacyFolderImport';
import type { DesktopPreferencesState } from '@/core/desktopPreferences';
import type { WebpageSnapshotFormat } from '@/core/documentModels';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import type { LibraryConnection, LibraryConnectionQr } from '@/core/libraryConnectionQr';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';
import type {
  DocumentChangeScope,
  LibraryDocuments,
} from '@/services/synapse/common/libraryDocuments';

export interface ElectronWebpageSavedEvent {
  readonly source: 'inbox_http' | 'inbox_folder';
  readonly format: WebpageSnapshotFormat;
  readonly count: number;
}

export type FolderChange = 'libraries' | 'sync' | { documents: DocumentChangeScope } | 'target';
export type DesktopChange =
  | FolderChange
  | { update: AppUpdateState }
  | { inboxServer: InboxServerState }
  | { legacyFolderImport: LegacyFolderImportState }
  | { desktopPreferences: DesktopPreferencesState }
  | { fullScreen: boolean }
  | { webpageSaved: ElectronWebpageSavedEvent };

/** 主进程创建窗口时传给 preload 的命令行参数，表示当前运行的是正式安装包。 */
export const ELECTRON_PACKAGED_ARGUMENT = '--hamsterbase-packaged';
export const ELECTRON_VERSION_ARGUMENT_PREFIX = '--hamsterbase-version=';

export interface ElectronRuntime {
  readonly os: 'macos' | 'windows' | 'linux';
  /** 开发与 E2E 直接运行未打包的 Electron，此时为 false。 */
  readonly packaged: boolean;
  readonly version?: string;
}

export interface ElectronBridge {
  readonly runtime: ElectronRuntime;
  readonly clipboard: Pick<ClipboardService, 'writeText'>;
  readonly folders: ElectronFolderCommands;
  readonly documents: LibraryDocuments;
  readonly updates: AppUpdateCommands & {
    getState(): Promise<AppUpdateState>;
    onChange(listener: (state: AppUpdateState) => void): () => void;
  };
  readonly inboxServer: ElectronInboxServerCommands & {
    onChange(listener: (state: InboxServerState) => void): () => void;
  };
  readonly legacyFolderImport: ElectronLegacyFolderImportCommands & {
    onChange(listener: (state: LegacyFolderImportState) => void): () => void;
  };
  readonly desktopPreferences: ElectronDesktopPreferencesCommands & {
    onChange(listener: (state: DesktopPreferencesState) => void): () => void;
  };
  readonly window: ElectronWindowCommands & {
    onFullScreenChange(listener: (fullScreen: boolean) => void): () => void;
  };
  onWebpageSaved(listener: (event: ElectronWebpageSavedEvent) => void): () => void;
  onChange(listener: (change: FolderChange) => void): () => void;
}

export interface ElectronDesktopPreferencesCommands {
  getState(): Promise<DesktopPreferencesState>;
  setOpenAtLogin(enabled: boolean): Promise<DesktopPreferencesState>;
  setMinimizeToTray(enabled: boolean): Promise<DesktopPreferencesState>;
}

export interface ElectronWindowCommands {
  isFullScreen(): Promise<boolean>;
}

export interface ElectronInboxServerCommands {
  getState(): Promise<InboxServerState>;
  setEnabled(enabled: boolean): Promise<InboxServerState>;
  regenerateToken(): Promise<InboxServerState>;
}

export interface ElectronLegacyFolderImportCommands {
  chooseFolder(): Promise<string | undefined>;
  start(folder: string): Promise<LegacyFolderImportState>;
  stop(): Promise<void>;
}

/** preload 和主进程之间的具名 IPC，只在 Electron 适配实现内使用。 */
export interface ElectronFolderCommands {
  target(): Promise<FolderWindowTarget>;
  list(): Promise<readonly RecentFolder[]>;
  chooseFolder(): Promise<string | undefined>;
  validateFolder(name: string): Promise<string>;
  prepareS3(connection: S3ConnectionConfig): Promise<string>;
  listGoogleDriveLibraries(
    tokens: GoogleDriveTokens,
  ): Promise<readonly GoogleDriveRemoteLibrarySummary[]>;
  exportPreparedRecoveryFile(phrase: string): Promise<void>;
  create(options: FolderCreation): Promise<void>;
  pickExisting(): Promise<void>;
  open(folder: string): Promise<void>;
  forget(folder: string): Promise<void>;
  picker(page?: 'new'): Promise<void>;
  close(): Promise<void>;
  reveal(folder?: string): Promise<void>;
  setBackgroundDownload(enabled: boolean): Promise<void>;
  rename(name: string): Promise<void>;
  reauthorizeGoogleDrive(tokens: GoogleDriveTokens): Promise<void>;
  syncState(): Promise<FolderSyncState>;
  sync(): Promise<void>;
  syncCloud(): Promise<void>;
  setSyncPaused(paused: boolean): Promise<void>;
  cacheBytes(): Promise<number>;
  connection(): Promise<LibraryConnection>;
  connectionQr(): Promise<LibraryConnectionQr>;
}
