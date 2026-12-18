import type { DocumentChangeScope } from '@hamsterbase/domain';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { Event } from '@hamsterbase/foundation/event';
import type { BrowserTheme } from '@/base/browser/browserPreferences';
import type { MobileVolumeKeyControl } from '@/platform/mobile-host/common/mobileHost';
import type {
  BackgroundDownloadKind,
  FolderGoogleDriveSyncTarget,
  FolderLibraryInfo,
  FolderSyncState,
} from '@hamsterbase/library';
import type { LibraryConnection, LibraryConnectionQr } from '@hamsterbase/pairing';
export interface MobileLibraryConnectionExport {
  readonly qr: () => Promise<LibraryConnectionQr>;
  readonly load: () => Promise<LibraryConnection>;
}

export interface MobileLibraryStorage {
  readonly synced: boolean;
  readonly syncProvider?: 's3' | 'google-drive';
  readonly googleDriveTarget?: FolderGoogleDriveSyncTarget;
  readonly libraryName?: string;
  readonly connectionExport?: MobileLibraryConnectionExport;
  readonly onDocumentsChanged: Event<DocumentChangeScope>;
  readonly onDidChange: Event<void>;
  readonly syncState: FolderSyncState;
  readonly backgroundDownload: FolderLibraryInfo['backgroundDownload'];
  setBackgroundDownload(kind: BackgroundDownloadKind, enabled: boolean): Promise<void>;
  renameLibrary?(name: string): Promise<void>;
  reauthorizeGoogleDrive?(signal?: AbortSignal): Promise<void>;
  sync(): Promise<void>;
  size(): Promise<number>;
  deleteLibrary(): Promise<void>;
}

export interface MobileHostService {
  openExternal(url: string): void;
  readBatteryLevel?(): Promise<number | undefined>;
  /** 原生宿主提供时，按当前页面实际底色（如阅读器纸张主题）同步系统状态栏与导航栏图标深浅。 */
  setSurfaceTheme?(theme: BrowserTheme | undefined, hideStatusBar?: boolean): void;
  /** 仅 Android 原生宿主提供，在阅读器内拦截硬件音量键翻页。 */
  readonly volumeKey?: MobileVolumeKeyControl;
  /** 原生安装包的发布版本号；网页版和未提供版本号的旧安装包为空。 */
  readonly version?: string;
  readonly storage?: MobileLibraryStorage;
  readonly connectionExport?: MobileLibraryConnectionExport;
  readonly onActiveChange?: Event<boolean>;
}
export const IMobileHostService = createDecorator<MobileHostService>('hamsterbase.mobile.host');
