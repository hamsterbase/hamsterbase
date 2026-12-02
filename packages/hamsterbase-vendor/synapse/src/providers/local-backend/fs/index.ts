import {
  assertFsProviderDirectory,
  entryKey,
  readDirectoryEntries,
  storagePath,
} from '../../internal/fs.js';
import type {
  FsLike,
} from '../../internal/fs.js';
import type {
  LocalBackend,
  LocalRecordStore,
} from '../index.js';

export type {
  FsDirectoryEntry,
  FsLike,
} from '../../internal/fs.js';

export interface FsLocalBackendOptions {
  /** Must not be empty. Use `/` explicitly to select the filesystem root. */
  readonly directory: string;
  readonly fs: FsLike;
}

function temporaryPath(path: string): string {
  const separator = path.lastIndexOf('/');
  return `${path.slice(0, separator + 1)}.${path.slice(separator + 1)}.tmp-${
    crypto.randomUUID()
  }`;
}

async function writeAtomically(
  fs: FsLike,
  path: string,
  bytes: Uint8Array,
): Promise<void> {
  const temporary = temporaryPath(path);
  try {
    await fs.writeFile(temporary, bytes);
    await fs.rename(temporary, path);
  } catch (error) {
    await fs.remove(temporary).catch(() => {});
    throw error;
  }
}

class FsRecordStore implements LocalRecordStore {
  constructor(
    private readonly directory: string,
    private readonly fs: FsLike,
  ) {}

  private path(key: string): string {
    return storagePath(this.directory, key);
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    const bytes = await this.fs.readFile(this.path(key));
    return bytes?.slice();
  }

  async readdir(
    directory: string,
    namePrefix = '',
  ): Promise<readonly string[]> {
    const entries = await readDirectoryEntries(
      this.fs,
      this.directory,
      directory,
      true,
    );
    return entries
      .map((entry) => entryKey(directory, entry))
      .filter((key) => key.slice(directory.length).startsWith(namePrefix));
  }

  async put(key: string, value: Uint8Array): Promise<void> {
    await writeAtomically(this.fs, this.path(key), value.slice());
  }

  async delete(key: string): Promise<void> {
    await this.fs.remove(this.path(key));
  }
}

class FsLocalBackend implements LocalBackend {
  readonly records: LocalRecordStore;

  constructor(options: FsLocalBackendOptions) {
    this.records = new FsRecordStore(
      storagePath(options.directory, 'records'),
      options.fs,
    );
  }

  async dispose(): Promise<void> {}
}

/** 在指定目录内原子保存独立的设备记录。 */
export function createFsRecordStore(options: FsLocalBackendOptions): LocalRecordStore {
  assertFsProviderDirectory(options.directory);
  return new FsRecordStore(options.directory, options.fs);
}

export function createFsLocalBackend(
  options: FsLocalBackendOptions,
): LocalBackend {
  assertFsProviderDirectory(options.directory);
  return new FsLocalBackend(options);
}
