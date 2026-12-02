import { fileIo as fs } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';

const PART_BYTES = 192 * 1024;
const TEMPORARY = /^\..*tmp-[0-9a-fA-F-]{36}(-(in|out))?$/;
const ENOENT = 13900002;
const EEXIST = 13900015;

interface DirectoryEntry {
  name: string;
  kind: string;
}

export interface FilePart {
  path?: string;
  handle?: string;
  data?: string;
  last?: boolean;
}

interface ReadResult {
  size?: number;
  data?: string;
  handle?: string;
}

interface OpenFile {
  file: fs.File;
  writing: boolean;
  remaining: number;
}

async function stat(path: string): Promise<fs.Stat | undefined> {
  try {
    const result = await fs.lstat(path);
    if (!result.isFile() && !result.isDirectory()) throw new Error('Unsupported file type');
    return result;
  } catch (error) {
    if ((error as BusinessError).code === ENOENT) return undefined;
    throw error as Error;
  }
}

async function ensureDirectory(path: string): Promise<void> {
  try {
    await fs.mkdir(path, true);
  } catch (error) {
    if ((error as BusinessError).code !== EEXIST || !(await stat(path))?.isDirectory()) throw error as Error;
  }
}

function parent(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}

export class PrivateFiles {
  private readonly handles = new Map<string, OpenFile>();
  private readonly base64 = new util.Base64Helper();

  readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  private async resolve(path: string): Promise<string> {
    const parts = path.split('/');
    if (parts.some((p: string) => !p || p === '.' || p === '..' || p.includes('\\') || p.includes('\0')) ||
      (parts[0] !== 'libraries' && parts[0] !== 'replicas' &&
        !(parts.length === 1 && (path === 'state.json' || TEMPORARY.test(path))))) {
      throw new Error('Invalid library path');
    }
    let current = this.root;
    for (const part of parts) {
      current += '/' + part;
      await stat(current);
    }
    return current;
  }

  private handle(id: string, writing: boolean): OpenFile {
    const opened = this.handles.get(id);
    if (!opened || opened.writing !== writing) throw new Error('Invalid file handle');
    return opened;
  }

  async close(id: string): Promise<void> {
    const opened = this.handles.get(id);
    if (opened) {
      this.handles.delete(id);
      await fs.close(opened.file);
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all(Array.from(this.handles.keys()).map((id: string) => this.close(id)));
  }

  async readPart(part: FilePart): Promise<ReadResult> {
    const id = part.handle ?? util.generateRandomUUID();
    let opened: OpenFile;
    if (part.handle) {
      opened = this.handle(id, false);
    } else {
      const path = await this.resolve(part.path!);
      let file: fs.File;
      try {
        file = await fs.open(path, fs.OpenMode.READ_ONLY | fs.OpenMode.NOFOLLOW);
      } catch (error) {
        if ((error as BusinessError).code === ENOENT) return {};
        throw error as Error;
      }
      try {
        const info = await fs.stat(file.fd);
        if (!info.isFile()) throw new Error('Expected a file');
        opened = { file, writing: false, remaining: info.size };
        this.handles.set(id, opened);
      } catch (error) {
        await fs.close(file);
        throw error as Error;
      }
    }
    try {
      const size = opened.remaining;
      const buffer = new ArrayBuffer(Math.min(PART_BYTES, size));
      const count = size > 0 ? await fs.read(opened.file.fd, buffer) : 0;
      if (size > 0 && count === 0) throw new Error('Incomplete read');
      opened.remaining -= count;
      const data = count ? this.base64.encodeToStringSync(new Uint8Array(buffer, 0, count)) : '';
      if (opened.remaining) return { size, data, handle: id };
      await this.close(id);
      return { size, data };
    } catch (error) {
      await this.close(id);
      throw error as Error;
    }
  }

  async writePart(part: FilePart): Promise<ReadResult> {
    if (typeof part.data !== 'string' || part.data.length > 4 * PART_BYTES / 3) {
      throw new Error('Invalid file part');
    }
    const id = part.handle ?? util.generateRandomUUID();
    let opened: OpenFile;
    if (part.handle) {
      opened = this.handle(id, true);
    } else {
      const path = await this.resolve(part.path!);
      await ensureDirectory(parent(path));
      const file = await fs.open(path, fs.OpenMode.CREATE | fs.OpenMode.TRUNC |
        fs.OpenMode.WRITE_ONLY | fs.OpenMode.NOFOLLOW);
      opened = { file, writing: true, remaining: 0 };
      this.handles.set(id, opened);
    }
    try {
      if (part.data.length) {
        const bytes = this.base64.decodeSync(part.data);
        let written = 0;
        while (written < bytes.length) {
          const count = await fs.write(opened.file.fd, bytes.buffer.slice(bytes.byteOffset + written,
            bytes.byteOffset + bytes.length) as ArrayBuffer);
          if (!count) throw new Error('Incomplete write');
          written += count;
        }
      }
      if (!part.last) return { handle: id };
      await this.close(id);
      return {};
    } catch (error) {
      await this.close(id);
      throw error as Error;
    }
  }

  async rename(source: string, destination: string): Promise<void> {
    const from = await this.resolve(source);
    const to = await this.resolve(destination);
    if (parent(from) !== parent(to)) throw new Error('Expected same directory');
    await fs.rename(from, to);
  }

  async remove(path: string): Promise<void> {
    const file = await this.resolve(path);
    try {
      await fs.unlink(file);
    } catch (error) {
      if ((error as BusinessError).code !== ENOENT) throw error as Error;
    }
  }

  private async children(path: string): Promise<DirectoryEntry[]> {
    if (!(await stat(path))) return [];
    const entries: DirectoryEntry[] = [];
    for (const name of await fs.listFile(path)) {
      const info = await stat(path + '/' + name);
      if (info) entries.push({ name, kind: info.isDirectory() ? 'directory' : 'file' });
    }
    return entries;
  }

  async readdir(path: string): Promise<DirectoryEntry[]> {
    return this.children(await this.resolve(path));
  }

  private async bytes(path: string): Promise<number> {
    const info = await stat(path);
    if (!info) return 0;
    if (info.isFile()) return info.size;
    let total = 0;
    for (const name of await fs.listFile(path)) total += await this.bytes(path + '/' + name);
    return total;
  }

  async size(path: string): Promise<number> {
    return this.bytes(await this.resolve(path));
  }

  async removeTree(path: string): Promise<void> {
    if (!path.includes('/')) throw new Error('Expected a library subdirectory');
    const directory = await this.resolve(path);
    // rmdir 递归移除目录。桥只创建普通文件和目录。
    if (await stat(directory)) await fs.rmdir(directory);
  }

  private async clean(directory: string): Promise<void> {
    for (const entry of await this.children(directory)) {
      const path = directory + '/' + entry.name;
      if (TEMPORARY.test(entry.name)) {
        if (entry.kind === 'directory') await fs.rmdir(path);
        else await fs.unlink(path);
      } else if (entry.kind === 'directory') await this.clean(path);
    }
  }

  async cleanTemporaryFiles(): Promise<void> {
    await this.closeAll();
    await ensureDirectory(this.root);
    await this.clean(this.root);
  }
}
