import { localize } from '@/base/locales/nls';
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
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

class SymbolicLinkError extends Error {
  constructor(cause?: unknown) {
    super(localize('folder.error.symbolicLink'), cause === undefined ? undefined : { cause });
  }
}

/** 根目录由系统选择面板授权，拒绝库内指向其他位置的符号链接。 */
export function folderFiles(root: string): FsLike & {
  check(file: string): Promise<void>;
  size(directory: string): Promise<number>;
} {
  const resolvedRoot = resolve(root);
  let canonicalRoot: Promise<string> | undefined;

  function getCanonicalRoot(): Promise<string> {
    if (!canonicalRoot) {
      canonicalRoot = (async () => {
        const before = await lstat(resolvedRoot);
        if (before.isSymbolicLink()) throw new SymbolicLinkError();
        const real = await realpath(resolvedRoot);
        const after = await lstat(real);
        if (after.isSymbolicLink() || before.dev !== after.dev || before.ino !== after.ino) {
          throw new SymbolicLinkError();
        }
        return real;
      })().catch((error) => {
        canonicalRoot = undefined;
        throw error;
      });
    }
    return canonicalRoot;
  }

  async function walkCheck(parts: string) {
    let current = resolvedRoot;
    for (const part of ['', ...parts.split(sep).filter(Boolean)]) {
      current = join(current, part);
      try {
        if ((await lstat(current)).isSymbolicLink()) throw new SymbolicLinkError();
      } catch (error) {
        if (!missing(error)) throw error;
        if (current === resolvedRoot) throw error;
        break;
      }
    }
  }

  async function check(file: string) {
    const resolved = resolve(file);
    const parts = relative(resolvedRoot, resolved);
    if (parts === '..' || parts.startsWith('..' + sep) || isAbsolute(parts))
      throw new Error(localize('folder.error.outsideDirectory'));
    try {
      const realRoot = await getCanonicalRoot();
      const expected = parts ? join(realRoot, parts) : realRoot;
      // 用单次 realpath 替代逐级 lstat，仅在路径不匹配或目标不存在时回退逐级校验。
      if ((await realpath(resolved)) === expected) return;
    } catch (error) {
      if (error instanceof SymbolicLinkError) throw error;
      if (!missing(error)) {
        await walkCheck(parts);
        return;
      }
      if (parts) {
        try {
          const realRoot = await getCanonicalRoot();
          const parentParts = dirname(parts);
          const expectedParent = parentParts === '.' ? realRoot : join(realRoot, parentParts);
          if ((await realpath(dirname(resolved))) === expectedParent) {
            try {
              if ((await lstat(resolved)).isSymbolicLink()) throw new SymbolicLinkError(error);
              return;
            } catch (leafError) {
              if (missing(leafError)) return;
              throw leafError;
            }
          }
        } catch (parentError) {
          if (parentError instanceof SymbolicLinkError) throw parentError;
        }
      }
    }
    await walkCheck(parts);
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
