import { ExistingMobileLibraryError } from '@/mobile/services/setup/mobileSetupService';
import { z } from 'zod';
import { deriveLibraryScope } from '@hamsterbase-vendor/synapse';
import { localize } from '@/base/locales/nls';
import { randomUuid } from '@/base/utils/randomUuid';
import type { FolderCreation } from '@/core/folderLibrary';
import type { MobileFiles } from '@/platform/mobile-host/common/mobileHost';
import { findGoogleDriveLibraryManifest } from '@/services/synapse/common/createGoogleDriveRemote';
import { createStaticGoogleDriveTokenProvider } from '@/services/synapse/common/googleDriveOAuth';
import {
  inspectFolderLibrary,
  initializeFolderLibrary,
  libraryName,
} from '@/services/synapse/common/folderLibraryConfig';
import { writeFolderJson } from '@/services/synapse/common/folderReplicaStorage';
import type { S3Transport } from '@/services/synapse/common/createS3Remote';

import type { PrivateLibraryRegistry } from './privateLibraryRegistry';

const entry = z.object({
  libraryId: z.uuid(),
  scope: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().min(1),
  createdAt: z.number(),
  synced: z.boolean(),
  syncProvider: z.enum(['s3', 'google-drive']).optional(),
});
const schema = z
  .object({
    version: z.literal(1),
    libraries: z.array(entry),
    lastOpened: z.uuid().optional(),
    showPicker: z.boolean().default(false),
    pendingDeletion: z.uuid().optional(),
  })
  .refine((state) => {
    const ids = new Set(state.libraries.map((item) => item.libraryId));
    return (
      ids.size === state.libraries.length &&
      new Set(state.libraries.map((item) => item.scope)).size === state.libraries.length &&
      (!state.lastOpened || ids.has(state.lastOpened)) &&
      (!state.pendingDeletion || ids.has(state.pendingDeletion))
    );
  });
type State = z.infer<typeof schema>;

/** state.json 仅保存登记。建库先发布完整目录，删除先持久化删除意图。 */
export class MobileWebviewLibraryRegistry implements PrivateLibraryRegistry {
  private constructor(
    readonly files: MobileFiles,
    private state: State,
  ) {}

  static async load(files: MobileFiles, clearCache: (scope: string) => Promise<void>) {
    await files.cleanTemporaryFiles();
    const bytes = await files.readFile('state.json');
    let state: State | undefined;
    if (bytes) {
      try {
        state = schema.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    const registry = new MobileWebviewLibraryRegistry(
      files,
      state ?? { version: 1, libraries: [], showPicker: true },
    );
    if (state?.pendingDeletion) {
      const deleted = state.libraries.find((item) => item.libraryId === state.pendingDeletion)!;
      await clearCache(deleted.scope);
      await registry.finishDeletion(deleted.libraryId);
    }
    await registry.reconcile(!state);
    return registry;
  }

  get libraries() {
    return this.state.libraries;
  }
  get current() {
    return !this.state.showPicker
      ? this.libraries.find((e) => e.libraryId === this.state.lastOpened)
      : undefined;
  }

  private async save(state: State) {
    await writeFolderJson(this.files, 'state.json', state);
    this.state = state;
  }

  private async reconcile(rebuilt: boolean) {
    const entries = await this.files.readdir('libraries');
    const ids = new Set(
      entries
        .filter((e) => e.kind === 'directory' && z.uuid().safeParse(e.name).success)
        .map((e) => e.name),
    );
    const libraries = this.libraries.filter((e) => ids.has(e.libraryId));
    for (const id of ids) {
      if (libraries.some((e) => e.libraryId === id)) continue;
      const folder = 'libraries/' + id;
      let source;
      try {
        source = await inspectFolderLibrary(folder, this.files);
      } catch (error) {
        if (error instanceof Error && error.message === localize('folder.error.invalidLibrary'))
          continue;
        throw error;
      }
      if (libraries.some((e) => e.scope === source.scope)) continue;
      const { name, createdAt } = source.config;
      const hasS3 = Boolean(await this.files.readFile(folder + '/s3.json'));
      const hasGoogleDrive = Boolean(
        !hasS3 && (await this.files.readFile(folder + '/google-drive.json')),
      );
      libraries.push({
        libraryId: id,
        scope: source.scope,
        name,
        createdAt,
        synced: hasS3 || hasGoogleDrive,
        ...(hasS3
          ? { syncProvider: 's3' as const }
          : hasGoogleDrive
            ? { syncProvider: 'google-drive' as const }
            : {}),
      });
    }
    if (
      rebuilt ||
      libraries.length !== this.libraries.length ||
      libraries.some((e, i) => e.libraryId !== this.libraries[i]?.libraryId)
    ) {
      const lastOpened = libraries.some((e) => e.libraryId === this.state.lastOpened)
        ? this.state.lastOpened
        : undefined;
      await this.save({ ...this.state, libraries, lastOpened });
    }
  }

  async create(options: FolderCreation, transport: S3Transport) {
    // 上一次操作可能已发布目录，随后登记写入失败。重试同一短语前先补登。
    await this.reconcile(false);
    const phrase = options.recoveryPhrase ?? options.backedUpRecoveryPhrase;
    if (phrase) {
      const scope = await deriveLibraryScope(phrase);
      const existing = this.libraries.find((e) => e.scope === scope);
      if (existing) throw new ExistingMobileLibraryError(existing.libraryId, existing.name);
    } else if (options.googleDrive && options.googleDriveRestore && options.googleDrive.rootId) {
      const tokenProvider = createStaticGoogleDriveTokenProvider(options.googleDrive.tokens, {
        fetch: transport.fetch,
      });
      const manifest = await findGoogleDriveLibraryManifest(
        options.googleDrive.rootId.trim(),
        tokenProvider,
        { fetch: transport.fetch },
      );
      if (manifest) {
        const scope = await deriveLibraryScope(manifest.recoveryPhrase);
        const existing = this.libraries.find((e) => e.scope === scope);
        if (existing) throw new ExistingMobileLibraryError(existing.libraryId, existing.name);
      }
    }
    const libraryId = randomUuid();
    const folder = 'libraries/' + libraryId;
    const temporary = 'libraries/.tmp-' + libraryId;
    let published = false;
    try {
      const scope = await initializeFolderLibrary(
        temporary,
        options,
        this.files,
        (path) => this.files.removeTree(path),
        transport,
      );
      const { config } = await inspectFolderLibrary(temporary, this.files);
      const syncProvider = options.connection
        ? ('s3' as const)
        : options.googleDrive
          ? ('google-drive' as const)
          : undefined;
      const item = {
        libraryId,
        scope,
        name: config.name,
        createdAt: config.createdAt,
        synced: Boolean(syncProvider),
        ...(syncProvider ? { syncProvider } : {}),
      };
      await this.files.rename(temporary, folder);
      published = true;
      await this.save({
        ...this.state,
        libraries: [...this.libraries, item],
        lastOpened: libraryId,
        showPicker: false,
      });
    } finally {
      if (!published) await this.files.removeTree(temporary);
    }
  }

  async rename(libraryId: string, name: string) {
    const trimmed = libraryName(name);
    if (!this.libraries.some((item) => item.libraryId === libraryId)) {
      throw new Error(localize('folder.error.invalidLibrary'));
    }
    await this.save({
      ...this.state,
      libraries: this.libraries.map((item) =>
        item.libraryId === libraryId ? { ...item, name: trimmed } : item,
      ),
    });
  }

  async select(libraryId?: string) {
    if (libraryId && !this.libraries.some((e) => e.libraryId === libraryId))
      throw new Error(localize('folder.error.invalidLibrary'));
    await this.save({
      ...this.state,
      lastOpened: libraryId ?? this.state.lastOpened,
      showPicker: !libraryId,
    });
  }

  async markForDeletion(libraryId: string) {
    if (this.current?.libraryId !== libraryId)
      throw new Error(localize('folder.error.markerMismatch'));
    await this.save({ ...this.state, pendingDeletion: libraryId, showPicker: true });
    // 新页面启动时再清理，旧页面的文档和译文缓存写入均已停止。
  }

  private async finishDeletion(id: string) {
    await this.files.removeTree('libraries/' + id);
    await this.files.removeTree('replicas/' + id);
    await this.save({
      ...this.state,
      libraries: this.libraries.filter((e) => e.libraryId !== id),
      lastOpened: this.state.lastOpened === id ? undefined : this.state.lastOpened,
      pendingDeletion: undefined,
    });
  }
}
