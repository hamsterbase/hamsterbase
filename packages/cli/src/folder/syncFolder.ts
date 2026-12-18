import { userInfo } from 'node:os';
import { basename, dirname } from 'node:path';
import { localize } from '@hamsterbase/i18n';
import { createMemoryLocalBackend } from '@hamsterbase-modules/synapse/providers/local-backend/memory';
import {
  openOrCreateRemote as ensureCloud,
  openDomain,
  SNAPSHOT_GZIP_MEDIA_TYPES,
  type WebpageId,
} from '@hamsterbase/domain';
import { inspectFolder, folderFiles } from '@hamsterbase/library/node';
import { remoteFor } from '@hamsterbase/library';
import { cliReplicaDirectory, cliRuntimeConfiguration } from './cliReplica';
import { readFolderConnection } from './namespaces';

/** CLI 的 S3 工作记录与桌面、其他路径的副本互相独立。 */
export async function syncFolder(directory: string, id?: WebpageId) {
  const source = await inspectFolder(directory);
  const connection = await readFolderConnection(source);
  if (!connection) throw new Error(localize('folder.error.noSyncTarget'));
  const target = cliReplicaDirectory(source, connection);
  const domain = await openDomain({
    ...cliRuntimeConfiguration,
    fs: source.fs,
    folder: source.folder,
    local: createMemoryLocalBackend(),
    recoveryPhrase: source.config.recoveryPhrase,
    gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    cacheFs: folderFiles(userInfo().homedir),
    cacheDirectory: dirname(target),
    target: basename(target),
    remote: (signal) => remoteFor(connection, { signal }),
    verify: ensureCloud,
    lazy: true,
    ebooks: false,
    translate: localize,
  });
  try {
    if (id) {
      await domain.webpages.download(id);
      return { scope: 'item', id, downloaded: true };
    }
    await domain.sync();
    return { scope: 'full', synced: domain.syncState.transferred };
  } finally {
    await domain.close();
  }
}
