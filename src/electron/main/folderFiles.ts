import { localize } from '@/base/locales/nls';
import { lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FsLike } from '@hamsterbase-vendor/synapse/providers/local-backend/fs';

export function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

export async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, 'utf8'));
}

export function writeJson(file: string, value: unknown) {
  return writePrivateFile(file, JSON.stringify(value, null, 2));
}

export async function writePrivateFile(file: string, contents: string) {
  const temp = join(dirname(file), '.' + randomUUID() + '.tmp');
  await mkdir(dirname(file), { recursive: true });
  try {
    await writeFile(temp, contents, { mode: 0o600, flag: 'wx' });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

/** 根目录由系统选择面板授权，拒绝库内指向其他位置的符号链接。 */
export function folderFiles(root: string): FsLike & {
  check(file: string): Promise<void>;
  size(directory: string): Promise<number>;
} {
  async function check(file: string) {
    const parts = relative(root, resolve(file));
    if (parts === '..' || parts.startsWith('..' + sep))
      throw new Error(localize('folder.error.outsideDirectory'));
    let current = root;
    for (const part of ['', ...parts.split(sep).filter(Boolean)]) {
      current = join(current, part);
      try {
        if ((await lstat(current)).isSymbolicLink())
          throw new Error(localize('folder.error.symbolicLink'));
      } catch (error) {
        if (!missing(error)) throw error;
        if (current === root) throw error;
        break;
      }
    }
  }
  return {
    check,
    async size(directory) {
      await check(directory);
      return directorySize(directory);
    },
    async readFile(file) {
      await check(file);
      try {
        return await readFile(file);
      } catch (error) {
        if (!missing(error)) throw error;
        return undefined;
      }
    },
    async writeFile(file, bytes) {
      await check(file);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes, { mode: 0o600 });
    },
    async rename(source, destination) {
      await Promise.all([check(source), check(destination)]);
      await rename(source, destination);
    },
    async readdir(directory) {
      await check(directory);
      try {
        const entries = await readdir(directory, { withFileTypes: true });
        return entries
          .filter((entry) => entry.isFile() || entry.isDirectory())
          .map((entry) => ({ name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file' }));
      } catch (error) {
        if (!missing(error)) throw error;
        return [];
      }
    },
    async remove(file) {
      await check(file);
      await rm(file, { force: true });
    },
  };
}

async function directorySize(directory: string): Promise<number> {
  let bytes = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) bytes += await directorySize(file);
    if (entry.isFile()) bytes += (await stat(file)).size;
  }
  return bytes;
}
