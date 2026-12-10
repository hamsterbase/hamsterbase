import { localize } from '@/base/locales/nls';
import { randomUuid } from '@/base/utils/randomUuid';

export interface S3ConnectionConfig {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly prefix?: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly forcePathStyle: boolean;
  readonly sessionToken?: string;
}

export interface S3StorageConnection {
  readonly kind: 's3';
  readonly displayName: string;
  readonly config: S3ConnectionConfig;
}

export interface GoogleDriveConnectionConfig {
  readonly rootId: string;
  readonly email?: string;
}

export interface GoogleDriveStorageConnection {
  readonly kind: 'google-drive';
  readonly displayName: string;
  readonly config: GoogleDriveConnectionConfig;
}

export interface MemoryStorageConnection {
  readonly kind: 'memory';
  readonly displayName: string;
  readonly id: string;
}

export interface FolderStorageConnection {
  readonly kind: 'folder';
  readonly displayName: string;
}
export type ConfiguredBrowserStorageConnection = S3StorageConnection | GoogleDriveStorageConnection;
export type BrowserStorageConnection = ConfiguredBrowserStorageConnection | MemoryStorageConnection;
export type StorageConnection = BrowserStorageConnection | FolderStorageConnection;

export function formatGoogleDriveDisplayName(config: GoogleDriveConnectionConfig): string {
  const shortId = config.rootId.length > 8 ? config.rootId.slice(0, 8) : config.rootId;
  return config.email ? `${config.email} (${shortId})` : shortId;
}

export function formatStorageProviderLabel(kind: StorageConnection['kind']): string {
  if (kind === 'google-drive') return 'Google Drive';
  return kind.toUpperCase();
}

export function createMemoryStorageConnection(
  input: {
    readonly displayName?: string;
    readonly id?: string;
  } = {},
): MemoryStorageConnection {
  return {
    kind: 'memory',
    displayName: input.displayName?.trim() || localize('library.experienceDefaultName'),
    id: input.id ?? randomUuid(),
  };
}

/** 上传前先 gzip 的快照 media type；建库与打开必须一致。 */
export const SNAPSHOT_GZIP_MEDIA_TYPES = [
  'text/html',
  'multipart/related',
  'application/x-webarchive',
] as const;
