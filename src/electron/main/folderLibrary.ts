import type { DocumentChangeScope } from '@hamsterbase/domain';
import { createHash } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { FolderLibrary, folderCatalogCache, folderReplicaStorage } from '@hamsterbase/library';
import { inspectFolder, folderFiles, missing } from '@hamsterbase/library/node';
import { runLocalSearch } from './localSearch';

export async function openDesktopFolderLibrary(
  source: Awaited<ReturnType<typeof inspectFolder>>,
  userData: string,
  changed: (scope?: DocumentChangeScope) => void,
) {
  await mkdir(userData, { recursive: true });
  const root = await realpath(userData);
  const replicaId = createHash('sha256').update(source.folder).digest('hex');
  const directory = path.join(root, 'libraries', source.scope, 'replicas', replicaId);
  const fs = folderFiles(root);
  return FolderLibrary.open(
    source,
    folderReplicaStorage(fs, directory, async () => {
      try {
        return await fs.size(directory);
      } catch (error) {
        if (missing(error)) return 0;
        throw error;
      }
    }),
    changed,
    {
      sync: { concurrency: 6, interval: 60_000 },
      cache: { maxBytes: Infinity },
      catalogCache: folderCatalogCache(fs, directory, source.scope),
    },
    undefined,
    (request) => runLocalSearch(directory, request),
    true,
  );
}
