import { userInfo } from 'node:os';
import { basename, dirname } from 'node:path';
import { createMemoryLocalBackend } from '@hamsterbase-modules/synapse/providers/local-backend/memory';
import { openDomain, SNAPSHOT_GZIP_MEDIA_TYPES, type WebpageDomain } from '@hamsterbase/domain';
import { localize } from '@hamsterbase/i18n';
import { inspectFolder, folderFiles } from '@hamsterbase/library/node';
import { cliReplicaDirectory, cliRuntimeConfiguration } from './cliReplica';
import { readFolderConnection } from './namespaces';

export type LocalFolderDocuments = WebpageDomain & {
  hasSyncTarget(): Promise<boolean>;
};

export async function withLocalFolderDocuments<T>(
  directory: string,
  run: (documents: LocalFolderDocuments) => Promise<T>,
  readonly: boolean,
) {
  const source = await inspectFolder(directory);
  // 离线命令只用连接信息定位可选的云端缓存。显式同步仍由 syncFolder 严格校验配置。
  const connection = await readFolderConnection(source).catch(() => undefined);
  const target = connection && cliReplicaDirectory(source, connection);
  const domain = await openDomain({
    ...cliRuntimeConfiguration,
    offline: true,
    readonly,
    local: readonly ? undefined : createMemoryLocalBackend(),
    fs: source.fs,
    folder: source.folder,
    cacheFs: target ? folderFiles(userInfo().homedir) : source.fs,
    cacheDirectory: target ? dirname(target) : source.folder,
    target: target && basename(target),
    lazy: true,
    ebooks: false,
    offlineBookmarkFallback: true,
    recoveryPhrase: source.config.recoveryPhrase,
    gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    translate: localize,
  });
  try {
    const documents: LocalFolderDocuments = Object.assign(
      Object.create(domain.webpages) as WebpageDomain,
      {
        hasSyncTarget: async () => Boolean(target),
      },
    );
    return await run(documents);
  } finally {
    await domain.close();
  }
}
