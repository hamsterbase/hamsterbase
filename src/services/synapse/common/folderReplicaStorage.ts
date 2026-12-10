import { randomUuid } from '@/base/utils/randomUuid';
import {
  createFsLocalBackend,
  createFsRecordStore,
  type FsLike,
} from '@hamsterbase-vendor/synapse/providers/local-backend/fs';

export async function writeFolderJson(fs: FsLike, path: string, value: unknown) {
  const temporary = path.slice(0, path.lastIndexOf('/') + 1) + '.tmp-' + randomUuid();
  try {
    await fs.writeFile(temporary, new TextEncoder().encode(JSON.stringify(value, null, 2)));
    await fs.rename(temporary, path);
  } finally {
    await fs.remove(temporary);
  }
}

export function folderReplicaStorage(fs: FsLike, directory: string, size: () => Promise<number>) {
  const preference = directory + '/background-download.json';
  return {
    createLocal: (name: string) => createFsLocalBackend({ directory: directory + '/' + name, fs }),
    progressStore: (name: string) =>
      createFsRecordStore({ directory: directory + '/' + name + '/sync-progress', fs }),
    preferenceStore: {
      read: async () => new TextDecoder().decode(await fs.readFile(preference)).trim() === 'true',
      write: (enabled: boolean) => writeFolderJson(fs, preference, enabled),
    },
    size,
  };
}

export type FolderReplicaStorage = ReturnType<typeof folderReplicaStorage>;
