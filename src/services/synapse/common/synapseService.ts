import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { LibraryDocuments } from './libraryDocuments';
import type { BrowserStorageConnection, FolderStorageConnection } from '@/core/storageConnection';

export interface SynapseSession {
  readonly libraryScope: string;
  readonly webpages: LibraryDocuments;
}

export type OpenSynapseRequest =
  | { readonly storage: BrowserStorageConnection; readonly recoveryPhrase: string }
  | { readonly storage: FolderStorageConnection; readonly recoveryPhrase?: never };

export interface CreateSynapseRequest {
  readonly storage: BrowserStorageConnection;
}

export interface CreateSynapseResult {
  readonly libraryScope: string;
  readonly recoveryPhrase: string;
}

export interface SynapseService {
  readonly _serviceBrand: undefined;
  getSession(): SynapseSession | undefined;
  create?(request: CreateSynapseRequest): Promise<CreateSynapseResult>;
  open(request: OpenSynapseRequest): Promise<SynapseSession>;

  estimateLocalCacheBytes(signal: AbortSignal): Promise<number | undefined>;
  /** 暂停或恢复底层远端云同步（文件夹+云端双层同步模式使用）。 */
  setSyncPaused?(paused: boolean): Promise<void>;
  /** 触发一次底层远端全量同步（仅在存在独立云端副本时执行）。 */
  syncExternal?(): Promise<void>;
  close(): Promise<void>;
}

export const ISynapseService = createDecorator<SynapseService>('hamsterbase.synapseService');
