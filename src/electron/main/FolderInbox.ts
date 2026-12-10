import { constants, type Stats } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { WebpageSnapshotFormat } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import { snapshotFormat } from '@/core/snapshotFileName';
import type { FolderLibrary } from '@/services/synapse/common/FolderLibrary';
import { collectAssetOwners } from '@/services/webpage/common/collectAssetOwners';
import { importInboxWebpage } from './importInboxWebpage';
import { folderFiles, missing } from './folderFiles';

interface Candidate {
  readonly name: string;
  readonly stat: Stats;
}

function sameFile(before: Stats | undefined, after: Stats) {
  return (
    after.isFile() &&
    before?.dev === after.dev &&
    before.ino === after.ino &&
    before.size === after.size &&
    before.mtimeMs === after.mtimeMs &&
    before.ctimeMs === after.ctimeMs
  );
}

/** 主进程按批次串行处理所有已打开资料库的收件箱。 */
export class FolderInbox {
  private static pending: Promise<void> = Promise.resolve();
  private readonly directory: string;
  private readonly fs: ReturnType<typeof folderFiles>;
  private observed = new Map<string, Stats>();
  private closed = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly library: Pick<
      FolderLibrary,
      'folder' | 'documents' | 'ensureInitialDiskSynced'
    >,
    private readonly changed: (id: WebpageId) => void,
    private readonly batchSaved?: (format: WebpageSnapshotFormat, count: number) => void,
  ) {
    this.directory = join(library.folder, 'inbox');
    this.fs = folderFiles(library.folder);
    void this.poll();
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
  }

  private async poll() {
    try {
      const ready = await this.scan();
      if (ready.length && !this.closed) {
        FolderInbox.pending = FolderInbox.pending
          .then(() => this.importBatch(ready))
          .catch(console.error);
        await FolderInbox.pending;
      }
    } catch (error) {
      this.observed.clear();
      console.error(error);
    } finally {
      if (!this.closed) this.timer = setTimeout(() => void this.poll(), 3000);
    }
  }

  private async scan() {
    await this.ensureDirectory(this.directory);
    const observed = new Map<string, Stats>();
    const ready: Candidate[] = [];
    for (const { kind, name } of await this.fs.readdir(this.directory)) {
      if (kind !== 'file' || !/\.(?:html|mhtml|webarchive)$/i.test(name)) continue;
      const stat = await lstat(join(this.directory, name)).catch((error) => {
        if (!missing(error)) console.error(error);
      });
      if (!stat?.isFile()) continue;
      observed.set(name, stat);
      if (sameFile(this.observed.get(name), stat)) ready.push({ name, stat });
    }
    this.observed = observed;
    return ready;
  }

  private async ensureDirectory(directory: string) {
    await this.fs.check(directory);
    await mkdir(directory, { recursive: true });
  }

  private async matches(file: Candidate) {
    const path = join(this.directory, file.name);
    await this.fs.check(path);
    return sameFile(file.stat, await lstat(path));
  }

  private async read(file: Candidate) {
    const path = join(this.directory, file.name);
    await this.fs.check(path);
    const handle = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      if (!sameFile(file.stat, await handle.stat())) return;
      const bytes = await handle.readFile();
      if (await this.matches(file)) return bytes;
    } finally {
      await handle.close();
    }
  }

  private async importBatch(files: readonly Candidate[]) {
    if (this.closed) return;
    await this.library.ensureInitialDiskSynced();
    if (this.closed) return;
    const documents = this.library.documents;
    const owners = collectAssetOwners(await documents.entries());
    let savedCount = 0;
    let firstFormat: WebpageSnapshotFormat | undefined;
    for (const file of files) {
      if (this.closed) return;
      let result: 'imported' | 'failed' = 'imported';
      try {
        const bytes = await this.read(file);
        if (!bytes || this.closed) continue;
        const saved = await importInboxWebpage(
          documents,
          owners,
          file.name,
          file.stat.mtimeMs,
          bytes,
        );
        if (saved && !this.closed) {
          savedCount += 1;
          firstFormat ??= snapshotFormat(file.name);
          this.changed(saved.id);
        }
      } catch (error) {
        if (missing(error) || this.closed) continue;
        console.error(error);
        result = 'failed';
      }
      // 已入库后的归档错误保留原件，下次扫描按内容查重后可再次归档。
      if (!this.closed) await this.move(file, result).catch(console.error);
    }
    if (savedCount > 0 && firstFormat && !this.closed) {
      this.batchSaved?.(firstFormat, savedCount);
    }
  }

  private async move(file: Candidate, result: 'imported' | 'failed') {
    if (!(await this.matches(file))) return;
    const directory = result === 'imported' ? join(this.directory, 'imported') : this.directory;
    await this.ensureDirectory(directory);
    const target = await reserveDestination(directory, file.name, result);
    let moved = false;
    try {
      if (!this.closed && (await this.matches(file))) {
        await rename(join(this.directory, file.name), target);
        moved = true;
      }
    } finally {
      if (!moved) await unlink(target);
    }
  }
}

/** 排他占用目标名。原名已达文件系统长度限制时只缩短标题，保留格式和重试后缀。 */
async function reserveDestination(directory: string, name: string, result: 'imported' | 'failed') {
  const dot = name.lastIndexOf('.');
  let stem = name.slice(0, dot);
  const extension = name.slice(dot);
  let index = 0;
  for (;;) {
    const number = index ? '.' + index : '';
    const suffix = result === 'imported' ? number + extension : extension + number + '.ignore';
    const target = join(directory, stem + suffix);
    try {
      const reserved = await open(target, 'wx', 0o600);
      await reserved.close();
      return target;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') index++;
      else if (code === 'ENAMETOOLONG' && stem) stem = Array.from(stem).slice(0, -1).join('');
      else throw error;
    }
  }
}
