import { copyBytes } from '../../internal/memory.js';
import type { MemoryFault, MemoryOptions } from '../../internal/memory.js';
import type { ObjectStorage } from '../index.js';

export type { MemoryFault, MemoryOptions } from '../../internal/memory.js';

class MemoryObjectStorage implements ObjectStorage {
  private readonly objects = new Map<string, Uint8Array>();

  constructor(private readonly fault: MemoryFault | undefined) {}

  async get(key: string): Promise<Uint8Array | undefined> {
    await this.fault?.('storage.get', key);
    const bytes = this.objects.get(key);
    return bytes === undefined ? undefined : copyBytes(bytes);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    await this.fault?.('storage.put', key);
    this.objects.set(key, copyBytes(bytes));
  }

  async delete(key: string): Promise<void> {
    await this.fault?.('storage.delete', key);
    this.objects.delete(key);
  }

  async listDirectories(directory: string) {
    if (directory && !directory.endsWith('/'))
      throw new Error(`invalid object directory: ${directory}`);
    await this.fault?.('storage.readdir', directory);
    const directories = new Set<string>();
    for (const key of this.objects.keys()) {
      if (!key.startsWith(directory)) continue;
      const end = key.indexOf('/', directory.length);
      if (end >= 0) directories.add(key.slice(0, end + 1));
    }
    return [...directories].sort();
  }

  async readdir(directory: string, namePrefix = ''): Promise<readonly string[]> {
    if (directory !== '' && !directory.endsWith('/')) {
      throw new Error(`invalid object directory: ${directory}`);
    }
    await this.fault?.('storage.readdir', directory);
    return [...this.objects.keys()]
      .filter((key) => {
        if (!key.startsWith(directory)) {
          return false;
        }
        const name = key.slice(directory.length);
        return name !== '' && !name.includes('/') && name.startsWith(namePrefix);
      })
      .sort();
  }
}

export function createMemoryObjectStorage(options: MemoryOptions = {}): ObjectStorage {
  return new MemoryObjectStorage(options.fault);
}
