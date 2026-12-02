import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { createFsLocalBackend } from '@hamsterbase-vendor/synapse/providers/local-backend/fs';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import type { inspectFolder } from '@/electron/main/folderConfig';
import { folderFiles } from '@/electron/main/folderFiles';
import { syncTarget } from '@/services/synapse/common/folderLibraryConfig';
import { openWebpages, readFolderConnection } from './namespaces';
import { withMemoryWrites } from './withMemoryWrites';

type Source = Awaited<ReturnType<typeof inspectFolder>>;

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

export async function readCliCatalog(source: Source) {
  const connection = await readFolderConnection(source);
  if (!connection) return [];
  const cache = createFsLocalBackend({
    directory: cliReplicaDirectory(source, connection),
    fs: withMemoryWrites(folderFiles(userInfo().homedir)),
  });
  try {
    const namespace = await openWebpages(source, cache);
    return (await namespace.entries()).flatMap((group) => group.items);
  } finally {
    await cache.dispose();
  }
}
