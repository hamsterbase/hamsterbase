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
  close(): Promise<void>;
}

export const ISynapseService = createDecorator<SynapseService>('hamsterbase.synapseService');
