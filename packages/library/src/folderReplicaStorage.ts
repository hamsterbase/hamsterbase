import { randomUuid } from '@hamsterbase/base';
import {
  createFsRecordStore,
  type FsLike,
} from '@hamsterbase-modules/synapse/providers/local-backend/fs';

export async function writeFolderJson(fs: FsLike, path: string, value: unknown) {
  const temporary = path.slice(0, path.lastIndexOf('/') + 1) + '.tmp-' + randomUuid();
  try {
    await fs.writeFile(temporary, new TextEncoder().encode(JSON.stringify(value, null, 2)));
    await fs.rename(temporary, path);
  } finally {
    await fs.remove(temporary);
  }
}

export function folderCatalogCache(fs: FsLike, replicaDirectory: string, scope: string) {
  return createFsRecordStore({ fs, directory: replicaDirectory + '/catalog-cache-v1/' + scope });
}

export function folderReplicaStorage(fs: FsLike, directory: string, size: () => Promise<number>) {
  const preference = (path: string) => ({
    read: async () => new TextDecoder().decode(await fs.readFile(path)).trim() === 'true',
    write: (enabled: boolean) => writeFolderJson(fs, path, enabled),
  });
  return {
    fs,
    directory,
    preferenceStore: {
      webpages: preference(directory + '/background-download.json'),
      ebooks: preference(directory + '/ebook-background-download.json'),
    },
    size,
  };
}

export type FolderReplicaStorage = ReturnType<typeof folderReplicaStorage>;
