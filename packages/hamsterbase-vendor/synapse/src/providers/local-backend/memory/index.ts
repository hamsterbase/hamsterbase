import { copyBytes } from '../../internal/memory.js';
import type {
  MemoryFault,
  MemoryOptions,
} from '../../internal/memory.js';
import type {
  LocalBackend,
  LocalRecordStore,
} from '../index.js';

export type { MemoryFault, MemoryOptions } from '../../internal/memory.js';

class MemoryRecordStore implements LocalRecordStore {
  private readonly base = new Map<string, Uint8Array>();

  constructor(private readonly fault: MemoryFault | undefined) {}

  async get(key: string): Promise<Uint8Array | undefined> {
    await this.fault?.('records.get', key);
    const value = this.base.get(key);
    return value === undefined ? undefined : copyBytes(value);
  }

  async readdir(
    directory: string,
    namePrefix = '',
  ): Promise<readonly string[]> {
    if (directory !== '' && !directory.endsWith('/')) {
      throw new Error(`invalid local record directory: ${directory}`);
    }
    await this.fault?.('records.readdir', directory);
    const keys = new Set<string>();
    for (const key of [...this.base.keys()].sort()) {
      if (!key.startsWith(directory)) {
        continue;
      }
      const name = key.slice(directory.length);
      if (name === '') {
        continue;
      }
      const separator = name.indexOf('/');
      const directName = separator === -1
        ? name
        : name.slice(0, separator + 1);
      if (directName.startsWith(namePrefix)) {
        keys.add(`${directory}${directName}`);
      }
    }
    return [...keys].sort();
  }

  async put(key: string, value: Uint8Array): Promise<void> {
    await this.fault?.('records.put', key);
    this.base.set(key, copyBytes(value));
  }

  async delete(key: string): Promise<void> {
    await this.fault?.('records.delete', key);
    this.base.delete(key);
  }
}

class MemoryLocalBackend implements LocalBackend {
  readonly records: LocalRecordStore;

  constructor(options: MemoryOptions) {
    this.records = new MemoryRecordStore(options.fault);
  }

  async dispose(): Promise<void> {}
}

export function createMemoryLocalBackend(
  options: MemoryOptions = {},
): LocalBackend {
  return new MemoryLocalBackend(options);
}
