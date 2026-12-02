import { createHash } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { FolderLibrary } from '@/services/synapse/common/FolderLibrary';
import { folderReplicaStorage } from '@/services/synapse/common/folderReplicaStorage';
import type { DocumentChangeScope } from '@/services/synapse/common/libraryDocuments';
import { inspectFolder } from './folderConfig';
import { runLocalSearch } from './localSearch';
import { folderFiles, missing } from './folderFiles';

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
    (callback) => {
      const timer = setInterval(callback, 60_000);
      timer.unref();
      return () => clearInterval(timer);
    },
    undefined,
    (request) => runLocalSearch(directory, request),
  );
}
