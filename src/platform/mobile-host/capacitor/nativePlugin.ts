import type { PluginListenerHandle } from '@capacitor/core';
import type { FsDirectoryEntry } from '@hamsterbase-vendor/synapse/providers/local-backend/fs';
import type { MobileLegacyExportProgress, MobileLegacyExportResult } from '../common/mobileHost';

export interface ReadPart {
  readonly size?: number;
  readonly handle?: string;
  readonly data?: string;
}

export interface SystemBarInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface NativePlugin {
  info(): Promise<{ debug: boolean; isIPad?: boolean; systemBarInsets?: SystemBarInsets }>;
  setSystemBarsAppearance(options: { lightBackground: boolean }): Promise<void>;
  exportFile(options: { id: string; fileName: string }): Promise<{ saved: boolean }>;
  readFile(options: { path?: string; handle?: string }): Promise<ReadPart>;
  writeFile(options: {
    path?: string;
    handle?: string;
    data: string;
    last: boolean;
  }): Promise<{ handle?: string }>;
  closeFile(options: { handle: string }): Promise<void>;
  rename(options: { source: string; destination: string }): Promise<void>;
  remove(options: { path: string }): Promise<void>;
  readdir(options: { path: string }): Promise<{ entries: FsDirectoryEntry[] }>;
  size(options: { path: string }): Promise<{ bytes: number }>;
  removeTree(options: { path: string }): Promise<void>;
  cleanTemporaryFiles(): Promise<void>;
  detectLegacyData(): Promise<{ exists: boolean }>;
  exportLegacyData(options: { suggestedName: string }): Promise<MobileLegacyExportResult>;
  cancelLegacyDataExport(): Promise<void>;
  deleteLegacyData(): Promise<void>;
  request(options: {
    id: string;
    url: string;
    method: string;
    headers: Record<string, string>;
    hasBody: boolean;
    reload: boolean;
    connectTimeout?: number;
  }): Promise<{ status: number; headers: Record<string, string> }>;
  abort(options: { id: string }): Promise<void>;
  openExternal(options: { url: string }): Promise<void>;
  minimize(): Promise<void>;
  addListener(
    event: 'activeChange',
    callback: (event: { active: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(event: 'back', callback: () => void): Promise<PluginListenerHandle>;
  addListener(
    event: 'legacyExportProgress',
    callback: (progress: MobileLegacyExportProgress) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: 'systemBarInsetsChange',
    callback: (insets: SystemBarInsets) => void,
  ): Promise<PluginListenerHandle>;
}
