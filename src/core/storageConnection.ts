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

export interface MemoryStorageConnection {
  readonly kind: 'memory';
  readonly displayName: string;
  readonly id: string;
}

export interface FolderStorageConnection {
  readonly kind: 'folder';
  readonly displayName: string;
}
export type BrowserStorageConnection = S3StorageConnection | MemoryStorageConnection;
export type StorageConnection = BrowserStorageConnection | FolderStorageConnection;

export function createMemoryStorageConnection(
  input: {
    readonly displayName?: string;
    readonly id?: string;
  } = {},
): MemoryStorageConnection {
  return {
    kind: 'memory',
    displayName: input.displayName?.trim() || '内存体验库',
    id: input.id ?? crypto.randomUUID(),
  };
}

/** 上传前先 gzip 的快照 media type；建库与打开必须一致。 */
export const SNAPSHOT_GZIP_MEDIA_TYPES = [
  'text/html',
  'multipart/related',
  'application/x-webarchive',
] as const;
