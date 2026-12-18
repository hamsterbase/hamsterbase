import { localize } from '@hamsterbase/i18n';
import {
  GoogleAuthRevokedError as SynapseGoogleAuthRevokedError,
  GoogleDriveQuotaExceededError as SynapseGoogleDriveQuotaExceededError,
} from '@hamsterbase-modules/synapse/providers/object-storage/google-drive';

export interface GoogleDriveTokenProvider {
  getAccessToken(options?: { readonly forceRefresh?: boolean }): Promise<string>;
}

export interface GoogleDriveTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** access_token 过期时间戳（毫秒）。 */
  readonly expiresAt: number;
  readonly email?: string;
}

export interface GoogleDriveLibraryManifest {
  readonly version: 1;
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly recoveryPhrase: string;
}

export interface GoogleDriveRemoteLibrarySummary {
  readonly rootId: string;
  readonly libraryScope: string;
  readonly name: string;
  readonly createdAt: number;
  readonly alreadyRegistered: boolean;
}

export class GoogleAuthRevokedError extends SynapseGoogleAuthRevokedError {
  constructor(message?: string) {
    super(message ?? localize('googleDrive.authRevoked'));
    this.name = 'GoogleAuthRevokedError';
  }
}

export class GoogleDriveQuotaExceededError extends SynapseGoogleDriveQuotaExceededError {
  constructor(message?: string) {
    super(message ?? localize('googleDrive.quotaExceeded'));
    this.name = 'GoogleDriveQuotaExceededError';
  }
}

export class GoogleOAuthCancelledError extends Error {
  constructor(message?: string) {
    super(message ?? localize('googleDrive.oauthCancelled'));
    this.name = 'GoogleOAuthCancelledError';
  }
}
