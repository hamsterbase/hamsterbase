import type { LibraryId } from '@hamsterbase/domain';
import type { Event } from '@hamsterbase/foundation/event';
import type { OpenSynapseRequest } from '@/services/synapse/common/synapseService';
import type { BrowserStorageConnection } from '@hamsterbase/library';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export type LibraryPhase = 'unconfigured' | 'creating' | 'restoring' | 'ready' | 'error';
export type LibrarySyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

export interface LibrarySummary {
  readonly id: LibraryId;
  readonly name?: string;
  readonly createdAt: number;
  readonly adapterId: string;
  readonly storageName: string;
}

export interface LibraryState {
  readonly phase: LibraryPhase;
  readonly readOnly: boolean;
  readonly libraryId?: LibraryId;
  readonly current?: LibrarySummary;
  readonly syncStatus: LibrarySyncStatus;
  readonly error?: string;
}

export interface LibrarySession {
  readonly libraryId: LibraryId;
  readonly summary: LibrarySummary;
  readonly openedAt: number;
  readonly readOnly: boolean;
  readonly recoveryPhrase?: string;
}

export type OpenLibraryRequest = OpenSynapseRequest & {
  readonly libraryId: string;
  readonly libraryScope: string;
  readonly name?: string;
  readonly createdAt: number;
};

export interface CreateLibraryRequest {
  readonly storage: BrowserStorageConnection;
  readonly name?: string;
  readonly createdAt?: number;
}

export interface RestoreLibraryRequest {
  readonly storage: BrowserStorageConnection;
  readonly name?: string;
  readonly recoveryPhrase: string;
}

export interface LibrarySyncStateUpdate {
  readonly status: LibrarySyncStatus;
  readonly error?: string;
}

export interface LibraryService {
  readonly _serviceBrand: undefined;
  getState(): LibraryState;
  readonly onDidChange: Event<void>;
  getSession(): LibrarySession | undefined;
  openLibrary(request: OpenLibraryRequest): Promise<LibrarySession>;
  createLibrary(request: CreateLibraryRequest): Promise<LibrarySession>;
  restoreLibrary(request: RestoreLibraryRequest): Promise<LibrarySession>;
  updateSyncState(update: LibrarySyncStateUpdate, source?: 'documents' | 'smart-view'): void;
  updateLibraryName?(name: string): void;
  closeLibrary(): Promise<void>;
}

export const ILibraryService = createDecorator<LibraryService>('hamsterbase.libraryService');
