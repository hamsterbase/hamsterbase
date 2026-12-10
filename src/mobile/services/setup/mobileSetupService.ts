import { localize } from '@/base/locales/nls';
import type { Event } from '@hamsterbase/foundation/event';
import type { S3StorageConnection } from '@/core/storageConnection';
import type { GoogleDriveRemoteLibrarySummary, GoogleDriveTokens } from '@/core/googleDrive';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export class ExistingMobileLibraryError extends Error {
  constructor(
    readonly libraryId: string,
    readonly libraryName: string,
  ) {
    super(localize('mobile.duplicateScope', { name: libraryName }));
  }
}

export interface MobileConfiguredLibrary {
  readonly libraryId: string;
  readonly name?: string;
  readonly storage: {
    readonly kind: 's3' | 'google-drive' | 'folder';
    readonly displayName: string;
  };
}

export interface MobileCreateLibraryInput {
  readonly storage: S3StorageConnection;
  readonly name?: string;
  readonly recoveryPhrase: string;
}

export interface MobileRestoreLibraryInput {
  readonly storage: S3StorageConnection;
  readonly name?: string;
  readonly recoveryPhrase: string;
  readonly viaQr?: boolean;
  readonly viaPair?: boolean;
}

export interface MobileGoogleDriveLibraryInput {
  readonly name: string;
  readonly rootId?: string;
  readonly tokens: GoogleDriveTokens;
}

export interface MobileRestoreGoogleDriveLibraryInput {
  readonly name: string;
  readonly rootId: string;
  readonly tokens: GoogleDriveTokens;
}

export type MobileLegacyExportState =
  | { readonly status: 'idle' }
  | { readonly status: 'choosing' }
  | { readonly status: 'preparing' }
  | {
      readonly status: 'exporting';
      readonly processedBytes: number;
      readonly totalBytes: number;
      readonly processedFiles: number;
      readonly totalFiles: number;
    }
  | { readonly status: 'deleting' }
  | { readonly status: 'error'; readonly message: string };

export interface MobileSetupState {
  readonly libraries: readonly MobileConfiguredLibrary[];
  readonly loading: boolean;
  readonly error?: string;
  readonly hasLegacyData?: boolean;
  readonly hasExportedLegacyData?: boolean;
  readonly legacyExport?: MobileLegacyExportState;
}

export interface MobileSetupService {
  readonly state: Readonly<MobileSetupState>;
  readonly onDidChange: Event<void>;
  readonly canScanQr?: boolean;
  refresh(): Promise<void>;
  createLocal?(name: string): Promise<void>;
  prepare(storage: S3StorageConnection): Promise<string>;
  create(request: MobileCreateLibraryInput): Promise<void>;
  restore(request: MobileRestoreLibraryInput): Promise<void>;
  authorizeGoogleDrive(signal?: AbortSignal): Promise<GoogleDriveTokens>;
  createGoogleDrive(request: MobileGoogleDriveLibraryInput): Promise<void>;
  listGoogleDriveLibraries(
    tokens: GoogleDriveTokens,
  ): Promise<readonly GoogleDriveRemoteLibrarySummary[]>;
  restoreGoogleDrive(request: MobileRestoreGoogleDriveLibraryInput): Promise<void>;
  enterExperience?(): Promise<void>;
  exportLegacyData?(): Promise<void>;
  cancelLegacyDataExport?(): Promise<void>;
  deleteLegacyData?(): Promise<boolean>;
  registerBackInterceptor?(handler: () => boolean): () => void;
  handleBack?(): boolean;
}

export const IMobileSetupService = createDecorator<MobileSetupService>(
  'hamsterbase.mobile.setupService',
);
