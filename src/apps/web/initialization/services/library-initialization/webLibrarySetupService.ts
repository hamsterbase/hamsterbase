import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type {
  CreateGoogleDriveLibraryRequest,
  CreateLibraryRequest,
  LibraryConfiguration,
  RestoreGoogleDriveLibraryRequest,
  RestoreLibraryRequest,
} from '@/apps/web/services/libraryConfiguration';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';
import type { S3StorageConnection } from '@/core/storageConnection';

export interface LibraryInitializationState {
  error?: string;
  libraries: readonly Pick<LibraryConfiguration, 'libraryId' | 'name' | 'storage'>[];
  loading: boolean;
}
export interface WebLibrarySetupService {
  readonly state: Readonly<LibraryInitializationState>;
  readonly onDidChange: Event<void>;
  refresh(): Promise<void>;
  enterExperience(): Promise<void>;
  downloadRecoveryFile(phrase: string): void;
  prepare(storage: S3StorageConnection): Promise<string>;
  create(request: CreateLibraryRequest): Promise<void>;
  restore(request: RestoreLibraryRequest): Promise<void>;
  authorizeGoogleDrive(signal?: AbortSignal): Promise<GoogleDriveTokens>;
  createGoogleDrive(request: CreateGoogleDriveLibraryRequest): Promise<void>;
  listGoogleDriveLibraries(
    tokens: GoogleDriveTokens,
  ): Promise<readonly GoogleDriveRemoteLibrarySummary[]>;
  restoreGoogleDrive(request: RestoreGoogleDriveLibraryRequest): Promise<void>;
  remove(id: string): Promise<void>;
}
export const IWebLibrarySetupService = createDecorator<WebLibrarySetupService>(
  'hamsterbase.webLibrarySetup',
);
