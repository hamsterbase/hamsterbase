import { localize } from '@/base/locales/nls';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { z } from 'zod';
import {
  createLibrary,
  deriveLibraryScope,
  probeObjectStorage,
  verifyLibrary,
  type ObjectStorage,
} from '@hamsterbase-vendor/synapse';
import { createFsObjectStorage } from '@hamsterbase-vendor/synapse/providers/object-storage/fs';
import { createMemoryLocalBackend } from '@hamsterbase-vendor/synapse/providers/local-backend/memory';
import { generateRecoveryPhrase, parseRecoveryPhrase } from '@/core/recoveryPhrase';
import { s3ConnectionConfigSchema } from '@/core/s3ConnectionConfigSchema';
import type { S3ConnectionConfig } from '@/core/storageConnection';
import type { FolderCreation } from '@/core/folderLibrary';
import { createS3Remote, type S3Transport } from '@/services/synapse/common/createS3Remote';
import type { FsLike } from '@hamsterbase-vendor/synapse/providers/local-backend/fs';
import { writeFolderJson } from './folderReplicaStorage';

const configuration = z.object({
  version: z.literal(1),
  name: z.string().min(1),
  createdAt: z.number(),
  recoveryPhrase: z.string(),
  backedUp: z.boolean(),
});
export type FolderConfig = z.infer<typeof configuration>;

export function remoteFor(config: S3ConnectionConfig, transport?: S3Transport) {
  return createS3Remote(
    {
      kind: 's3',
      displayName: config.bucket,
      config: s3ConnectionConfigSchema.parse(config),
    },
    transport,
  );
}

export function syncTarget(connection: S3ConnectionConfig) {
  return bytesToHex(
    sha256(
      new TextEncoder().encode(
        JSON.stringify([
          connection.endpoint,
          connection.region,
          connection.bucket,
          connection.prefix ?? '',
          connection.forcePathStyle,
        ]),
      ),
    ),
  );
}

export async function inspectFolderLibrary(folder: string, fs: FsLike) {
  const configFile = await fs.readFile(folder + '/config.json');
  if (!configFile) throw new Error(localize('folder.error.invalidLibrary'));
  let config: FolderConfig;
  try {
    config = configuration.parse(JSON.parse(new TextDecoder().decode(configFile)));
  } catch (error) {
    throw new Error(localize('folder.error.invalidLibrary'), { cause: error });
  }
  if (!parseRecoveryPhrase(config.recoveryPhrase))
    throw new Error(localize('folder.error.invalidLibrary'));
  const remote = createFsObjectStorage({ directory: folder, fs });
  try {
    await verifyLibrary({ remote, recoveryPhrase: config.recoveryPhrase });
  } catch (error) {
    throw new Error(localize('folder.error.invalidLibrary'), { cause: error });
  }
  return { folder, config, scope: await deriveLibraryScope(config.recoveryPhrase), remote, fs };
}

export function libraryName(input: string) {
  const name = input.trim();
  if (!name) throw new Error(localize('folder.error.invalidName'));
  return name;
}

export async function prepareS3Folder(connection: S3ConnectionConfig, transport?: S3Transport) {
  await probeObjectStorage(remoteFor(connection, transport));
  return generateRecoveryPhrase();
}

/** 先完成所有校验，再直接将资料库写入用户选定的空文件夹。 */
export async function initializeFolderLibrary(
  folder: string,
  options: FolderCreation,
  fs: FsLike,
  removeTree: (path: string) => Promise<void>,
  transport?: S3Transport,
) {
  const name = libraryName(options.name);
  const suppliedPhrase = options.recoveryPhrase ?? options.backedUpRecoveryPhrase;
  if (suppliedPhrase !== undefined && !options.connection)
    throw new Error(localize('folder.error.missingConnection'));
  if (options.connection && suppliedPhrase === undefined)
    throw new Error(localize('onboarding.backupAcknowledgement'));
  const phrase =
    suppliedPhrase === undefined ? generateRecoveryPhrase() : parseRecoveryPhrase(suppliedPhrase);
  if (!phrase) throw new Error(localize('folder.error.invalidPhrase'));
  const scope = await deriveLibraryScope(phrase);
  if (options.connection) {
    const cloud = remoteFor(options.connection, transport);
    if (options.recoveryPhrase) await verifyLibrary({ remote: cloud, recoveryPhrase: phrase });
    else await probeObjectStorage(cloud);
  }
  const local = createMemoryLocalBackend();
  try {
    await createLibrary({
      providers: { local, remote: createFsObjectStorage({ directory: folder, fs }) },
      recoveryPhrase: phrase,
    });
    if (options.connection) await writeFolderJson(fs, folder + '/s3.json', options.connection);
    await writeFolderJson(fs, folder + '/config.json', {
      version: 1,
      name,
      createdAt: Date.now(),
      recoveryPhrase: phrase,
      backedUp: suppliedPhrase !== undefined,
    } satisfies FolderConfig);
    return scope;
  } catch (error) {
    await Promise.allSettled([
      fs.remove(folder + '/config.json'),
      fs.remove(folder + '/s3.json'),
      removeTree(folder + '/' + scope),
    ]);
    throw error;
  } finally {
    await local.dispose();
  }
}

/** SDK 的创建操作拒绝覆盖已有标记；已有库和并发建库都用同一短语再验证。 */
export async function ensureCloud(remote: ObjectStorage, phrase: string) {
  const local = createMemoryLocalBackend();
  try {
    await createLibrary({ providers: { local, remote }, recoveryPhrase: phrase });
  } catch {
    await verifyLibrary({ remote, recoveryPhrase: phrase });
  } finally {
    await local.dispose();
  }
}
