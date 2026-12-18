import type { BrowserTheme } from '@/base/browser/browserPreferences';
import type { SearchIndexRequest, SearchIndexRows } from '@hamsterbase/library';
import type { MobileAppUpdateNative } from '@/platform/app-update/common/mobileAppUpdateService';
import type { WebImportNative } from '@/platform/web-import/common/webImportHost';
import type { LocalRecordStore } from '@hamsterbase-modules/synapse';
import type { FsLike } from '@hamsterbase-modules/synapse/providers/local-backend/fs';
import type { Event } from '@hamsterbase/foundation/event';

export interface MobileFiles extends FsLike {
  size(directory: string): Promise<number>;
  removeTree(directory: string): Promise<void>;
  cleanTemporaryFiles(): Promise<void>;
}

/** url 已完成 SigV4 编码，宿主按原样传输。body 只包含当前视图的字节。 */
export interface MobileHttpRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body?: Uint8Array;
  readonly reload?: boolean;
  readonly connectTimeout?: number;
  readonly signal?: AbortSignal;
}

export interface MobileHttpResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export interface MobileLegacyExportProgress {
  readonly phase: 'preparing' | 'exporting';
  readonly processedBytes: number;
  readonly totalBytes: number;
  readonly processedFiles: number;
  readonly totalFiles: number;
}

export type MobileLegacyExportResult =
  | { readonly status: 'completed'; readonly bytes: number; readonly files: number }
  | { readonly status: 'cancelled' };

export interface MobileLegacyData {
  detect(): Promise<boolean>;
  exportArchive(
    onProgress: (progress: MobileLegacyExportProgress) => void,
  ): Promise<MobileLegacyExportResult>;
  cancelExport(): Promise<void>;
  deleteData(): Promise<void>;
}

export type MobileVolumeKeyDirection = 'up' | 'down';

export interface MobileVolumeKeyControl {
  setEnabled(enabled: boolean): void;
  readonly onKey: Event<MobileVolumeKeyDirection>;
}

export interface MobileHost {
  searchIndex?(libraryId: string, request: SearchIndexRequest): Promise<SearchIndexRows>;
  readonly platform: 'android' | 'ios' | 'harmony';
  /** 设备电量百分比，系统无法提供时为空。 */
  readBatteryLevel?(): Promise<number | undefined>;
  readonly isIPad: boolean;
  readonly version?: string;
  readonly appUpdate?: MobileAppUpdateNative;
  readonly webImport?: WebImportNative;
  readonly debug: boolean;
  readonly files: MobileFiles;
  createCatalogCache?(replicaDirectory: string, scope: string): LocalRecordStore;
  readonly legacyData?: MobileLegacyData;
  saveFile?(bytes: Uint8Array, fileName: string): Promise<boolean>;
  request(input: MobileHttpRequest): Promise<MobileHttpResponse>;
  openExternal(url: string): Promise<void>;
  /** 覆盖当前界面的背景深浅（如阅读器纸张主题），为空时恢复跟随应用主题，不改写启动主题偏好。 */
  setSurfaceTheme?(theme: BrowserTheme | undefined, hideStatusBar?: boolean): void;
  /** 仅 Android 原生宿主提供，在阅读器内拦截硬件音量键翻页。 */
  readonly volumeKey?: MobileVolumeKeyControl;
  readonly onActiveChange: Event<boolean>;
  readonly onClipboardFocus?: Event<void>;
  readonly onBack: Event<void>;
  minimize?(): Promise<void>;
}
