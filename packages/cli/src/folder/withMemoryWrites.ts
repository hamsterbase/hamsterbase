import type { FsLike } from '@hamsterbase-vendor/synapse/providers/local-backend/fs';

/** SDK 读取目录时可能合并记录。每个读命令的写入与删除只在它的内存中可见。 */
export function withMemoryWrites(disk: FsLike): FsLike {
  const changes = new Map<string, Uint8Array | null>();

  async function readFile(path: string) {
    const change = changes.get(path);
    return change === undefined ? disk.readFile(path) : change?.slice();
  }

  return {
    readFile,
    async writeFile(path, bytes) {
      changes.set(path, bytes.slice());
    },
    async remove(path) {
      changes.set(path, null);
    },
    async rename(source, destination) {
      const bytes = await readFile(source);
      if (!bytes) throw new Error(`找不到缓存文件：${source}`);
      changes.set(source, null);
      changes.set(destination, bytes);
    },
    async readdir(directory) {
      const entries = new Map((await disk.readdir(directory)).map((entry) => [entry.name, entry]));
      const prefix = directory.endsWith('/') ? directory : directory + '/';
      for (const [path, bytes] of changes) {
        if (!path.startsWith(prefix)) continue;
        const relative = path.slice(prefix.length);
        const separator = relative.indexOf('/');
        if (separator < 0) {
          if (bytes) entries.set(relative, { name: relative, kind: 'file' });
          else entries.delete(relative);
        } else if (bytes) {
          const name = relative.slice(0, separator);
          entries.set(name, { name, kind: 'directory' });
        }
      }
      return [...entries.values()];
    },
  };
}
