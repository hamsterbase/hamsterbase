import { createS3HttpTransport } from '@hamsterbase-modules/synapse/providers/object-storage/s3';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import type { S3Transport } from '@hamsterbase/library';

/** SDK 与预签名 URL 共用宿主传输。 */
export function mobileS3Transport(host: Pick<MobileHost, 'request'>): S3Transport {
  return createS3HttpTransport((request) => host.request(request));
}
