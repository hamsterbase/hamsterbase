import type { S3StorageConnection } from './core/storageConnection';
import {
  createS3ObjectStorage,
  type S3StorageOptions,
} from '@hamsterbase-modules/synapse/providers/object-storage/s3';

export type S3Transport = Pick<
  S3StorageOptions,
  'fetch' | 'requestHandler' | 'maxAttempts' | 'signal'
>;

export function createS3Remote({ config }: S3StorageConnection, transport?: S3Transport) {
  return createS3ObjectStorage({
    ...transport,
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    forcePathStyle: config.forcePathStyle,
    sessionToken: config.sessionToken,
    keyPrefix: config.prefix,
  });
}
