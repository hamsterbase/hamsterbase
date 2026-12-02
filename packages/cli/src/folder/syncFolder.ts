import { userInfo } from 'node:os';
import { join } from 'node:path';
import { localize } from '@/base/locales/nls';
import {
  createFsLocalBackend,
  createFsRecordStore,
} from '@hamsterbase-vendor/synapse/providers/local-backend/fs';
import { createMemoryLocalBackend } from '@hamsterbase-vendor/synapse/providers/local-backend/memory';
import { SynapseSync } from '@hamsterbase-vendor/synapse-sync';
import type { WebpageId } from '@/core/domainTypes';
import { inspectFolder } from '@/electron/main/folderConfig';
import { folderFiles } from '@/electron/main/folderFiles';
import { ensureCloud, remoteFor } from '@/services/synapse/common/folderLibraryConfig';
import { webpageSyncDocuments } from '@/services/synapse/common/webpageSyncDocuments';
import { cliReplicaDirectory } from './cliReplica';
import { openWebpages, readFolderConnection } from './namespaces';

/** 每次调用仅执行指定范围。CLI 的 S3 工作记录与桌面、其他路径的副本互相独立。 */
export async function syncFolder(directory: string, id?: WebpageId) {
  const source = await inspectFolder(directory);
  const connection = await readFolderConnection(source);
  if (!connection) throw new Error(localize('folder.error.noSyncTarget'));
  const target = cliReplicaDirectory(source, connection);
  const fs = folderFiles(userInfo().homedir);
  const cloudLocal = createFsLocalBackend({ directory: target, fs });
  const progress = createFsRecordStore({ directory: join(target, 'sync-progress'), fs });
  const local = createMemoryLocalBackend();
  try {
    const remote = remoteFor(connection);
    await ensureCloud(remote, source.config.recoveryPhrase);
    const folder = await openWebpages(source, local);
    const cloud = await openWebpages(source, cloudLocal, remote);
    const replica = new SynapseSync(folder, cloud, webpageSyncDocuments, progress);
    if (id) {
      await replica.item(id);
      const item = await folder.getItem(id);
      if (!item) throw new Error(localize('folder.error.pageMissing', { id }));
      // 两端版本相同也可能缺少本地分块。SDK 会校验并复用已有正文。
      await replica.downloadAssets(item);
      return { scope: 'item', id, downloaded: true };
    }
    await replica.global();
    const overview = await replica.discover(false);
    let synced = 0;
    for (const entry of overview.pending) {
      if (!(await folder.getItem(entry.id))) continue;
      await replica.item(entry.id);
      synced++;
    }
    return { scope: 'full', synced };
  } finally {
    await Promise.all([local.dispose(), cloudLocal.dispose()]);
  }
}
