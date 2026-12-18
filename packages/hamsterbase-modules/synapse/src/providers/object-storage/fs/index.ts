import {
  assertFsProviderDirectory,
  entryKey,
  readDirectoryEntries,
  storagePath,
} from '../../internal/fs.js';
import type { FsLike } from '../../internal/fs.js';
import type { ObjectStorage } from '../index.js';

export type { FsDirectoryEntry, FsLike } from '../../internal/fs.js';

export interface FsObjectStorageOptions {
  /** Must not be empty. Use `/` explicitly to select the filesystem root. */
  readonly directory: string;
  readonly fs: FsLike;
}

function temporaryPath(path: string): string {
  const separator = path.lastIndexOf('/');
  return `${path.slice(0, separator + 1)}.${path.slice(separator + 1)}.tmp-${crypto.randomUUID()}`;
}

async function writeAtomically(fs: FsLike, path: string, bytes: Uint8Array): Promise<void> {
  const temporary = temporaryPath(path);
  try {
    await fs.writeFile(temporary, bytes);
    await fs.rename(temporary, path);
  } catch (error) {
    await fs.remove(temporary).catch(() => {});
    throw error;
  }
}

class FsObjectStorage implements ObjectStorage {
  constructor(
    private readonly directory: string,
    private readonly fs: FsLike,
  ) {}

  private path(key: string): string {
    return storagePath(this.directory, key);
  }

  private async read(key: string): Promise<Uint8Array | undefined> {
    const bytes = await this.fs.readFile(this.path(key));
    return bytes?.slice();
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    return this.read(key);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    await writeAtomically(this.fs, this.path(key), bytes.slice());
  }

  async delete(key: string): Promise<void> {
    await this.fs.remove(this.path(key));
  }

  async listDirectories(directory: string) {
    const entries = await readDirectoryEntries(this.fs, this.directory, directory, true);
    return entries
      .filter((entry) => entry.kind === 'directory')
      .map((entry) => entryKey(directory, entry));
  }

  async readdir(directory: string, namePrefix = ''): Promise<readonly string[]> {
    const entries = await readDirectoryEntries(this.fs, this.directory, directory);
    return entries
      .map((entry) => entryKey(directory, entry))
      .filter((key) => key.slice(directory.length).startsWith(namePrefix));
  }
}

export function createFsObjectStorage(options: FsObjectStorageOptions): ObjectStorage {
  assertFsProviderDirectory(options.directory);
  return new FsObjectStorage(options.directory, options.fs);
}
