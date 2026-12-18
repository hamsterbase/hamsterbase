import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { rename } from 'node:fs/promises';
import { z } from 'zod';
import type { FolderLibraryInfo, FolderSyncProvider } from '@hamsterbase/library';
import { missing, readJson, writeJson } from '@hamsterbase/library/node';

const entry = z.object({
  name: z.string(),
  folder: z.string(),
  scope: z.string(),
  synced: z.boolean(),
  syncProvider: z.enum(['s3', 'google-drive']).optional(),
  lastUsed: z.number(),
});
const schema = z.object({
  version: z.literal(1),
  deviceId: z.uuid(),
  libraries: z.array(entry),
  starting: z.boolean(),
});
type SavedState = z.infer<typeof schema>;

/** 最近资料库登记保存在原子文件中，后一次写入必定排在前一次之后。 */
export class LibraryRegistry {
  private pending: Promise<void> = Promise.resolve();
  private constructor(
    private readonly file: string,
    readonly state: SavedState,
    readonly loadError?: string,
  ) {}

  static async load(directory: string) {
    const file = path.join(directory, 'state.json');
    try {
      return new LibraryRegistry(file, schema.parse(await readJson(file)));
    } catch (error) {
      let loadError: string | undefined;
      if (!missing(error)) {
        if (!(error instanceof SyntaxError || error instanceof z.ZodError)) throw error;
        const backup = path.join(directory, 'state-damaged-' + randomUUID() + '.json');
        await rename(file, backup);
        loadError = '资料库记录已损坏，原文件已备份至 ' + backup + '，请重新选择资料库文件夹。';
      }
      return new LibraryRegistry(
        file,
        {
          version: 1,
          deviceId: randomUUID(),
          libraries: [],
          starting: false,
        },
        loadError,
      );
    }
  }
  get recent() {
    return this.state.libraries.toSorted((a, b) => b.lastUsed - a.lastUsed);
  }
  get(folder: string) {
    return this.state.libraries.find((entry) => entry.folder === folder);
  }
  register(info: FolderLibraryInfo) {
    const syncProvider: FolderSyncProvider | undefined = info.googleDriveTarget
      ? 'google-drive'
      : info.syncTarget
        ? 's3'
        : undefined;
    const values = {
      scope: info.scope,
      name: info.name,
      folder: info.folder,
      synced: Boolean(syncProvider),
      syncProvider,
      lastUsed: Date.now(),
    };
    const existing = this.get(info.folder);
    if (existing) Object.assign(existing, values);
    else this.state.libraries.push(values);
  }
  syncMetadata(folder: string, syncProvider: FolderSyncProvider | undefined) {
    const existing = this.get(folder);
    if (!existing) return false;
    const synced = Boolean(syncProvider);
    if (existing.syncProvider === syncProvider && existing.synced === synced) return false;
    existing.synced = synced;
    existing.syncProvider = syncProvider;
    return true;
  }
  forget(folder: string) {
    this.state.libraries = this.state.libraries.filter((entry) => entry.folder !== folder);
  }
  save() {
    const snapshot = {
      ...this.state,
      // 旧版登记要求 open 字段。固定为 false 时，旧版也会启动最近使用的库。
      libraries: this.state.libraries.map((library) => ({ ...library, open: false })),
    };
    this.pending = this.pending.catch(() => undefined).then(() => writeJson(this.file, snapshot));
    return this.pending;
  }
}
