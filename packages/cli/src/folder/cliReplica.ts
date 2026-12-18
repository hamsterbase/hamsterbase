import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import type { RuntimeConfiguration } from '@hamsterbase/domain';
import { type S3ConnectionConfig, syncTarget } from '@hamsterbase/library';
import type { inspectFolder } from '@hamsterbase/library/node';

type Source = Awaited<ReturnType<typeof inspectFolder>>;

export const cliRuntimeConfiguration = {
  sync: { concurrency: 6, interval: 0, triggers: { onOpen: false } },
  cache: { maxBytes: Infinity },
  download: { mode: 'on-demand' },
} satisfies RuntimeConfiguration;

export function cliReplicaDirectory(source: Source, connection: S3ConnectionConfig) {
  const folderId = createHash('sha256').update(source.folder).digest('hex');
  return join(
    userInfo().homedir,
    '.hamsterbase',
    'cli',
    'libraries',
    source.scope,
    'replicas',
    folderId,
    's3',
    syncTarget(connection),
  );
}
