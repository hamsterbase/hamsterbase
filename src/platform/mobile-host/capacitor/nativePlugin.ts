import type { CaptureOptions, CaptureResult } from '../common/captureMobileWebpage';
import type { NativeThemePreference } from '@/base/browser/browserPreferences';
import type { PluginListenerHandle } from '@capacitor/core';
import type { MobileNativeBridge } from '../common/mobileNativeBridge';
import type {
  MobileLegacyExportProgress,
  MobileLegacyExportResult,
  MobileVolumeKeyDirection,
} from '../common/mobileHost';

export interface SystemBarInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface NativePlugin extends MobileNativeBridge {
  searchIndex(options: { libraryId: string; op: string; input: string }): Promise<{ rows: string }>;
  readClipboard(options: {
    previous?: string;
    manual: boolean;
  }): Promise<{ token?: string; text?: string }>;
  copyText(options: { text: string }): Promise<{ token: string }>;
  fetchUrlMetadata(options: { url: string }): Promise<{ title: string }>;
  captureWebpage(options: CaptureOptions): Promise<CaptureResult>;
  pendingBookmarks(): Promise<{
    items: import('@/platform/web-import/common/webImportHost').SharedBookmark[];
  }>;
  removeBookmark(options: { name: string }): Promise<void>;
  info(): Promise<{
    debug: boolean;
    version?: string;
    canCheckUpdates?: boolean;
    isIPad?: boolean;
    hideTranslationEntries?: boolean;
    systemBarInsets?: SystemBarInsets;
    privateFileToken?: string;
  }>;
  fetchUpdateManifest(): Promise<{ version: string; url: string }>;
  readBatteryLevel(): Promise<{ percent?: number }>;
  setSystemBarsAppearance(options: {
    lightBackground: boolean;
    themePreference?: NativeThemePreference;
    hideStatusBar: boolean;
  }): Promise<void>;
  setVolumeKeyPaging(options: { enabled: boolean }): Promise<void>;
  exportFile(options: { id: string; fileName: string }): Promise<{ saved: boolean }>;
  detectLegacyData(): Promise<{ exists: boolean }>;
  exportLegacyData(options: { suggestedName: string }): Promise<MobileLegacyExportResult>;
  cancelLegacyDataExport(): Promise<void>;
  deleteLegacyData(): Promise<void>;
  openExternal(options: { url: string }): Promise<void>;
  minimize(): Promise<void>;
  addListener(
    event: 'activeChange',
    callback: (event: { active: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(event: 'clipboardFocus', callback: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'back', callback: () => void): Promise<PluginListenerHandle>;
  addListener(
    event: 'legacyExportProgress',
    callback: (progress: MobileLegacyExportProgress) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: 'systemBarInsetsChange',
    callback: (insets: SystemBarInsets) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: 'volumeKey',
    callback: (event: { direction: MobileVolumeKeyDirection }) => void,
  ): Promise<PluginListenerHandle>;
}
