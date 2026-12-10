import { localize } from '@/base/locales/nls';
import { abortReason } from '@/base/utils/abortSignal';
import {
  deriveLibraryScope,
  MissingAssetChunkError,
  openLibrary,
  type CatalogEntry,
  type LocalRecordStore,
  type Namespace,
  type ObjectStorage,
} from '@hamsterbase-vendor/synapse';
import { ItemUnavailableError, SynapseSync } from '@hamsterbase-vendor/synapse-sync';
import { encodeLibraryConnectionQr } from '@/core/libraryConnectionQr';
import { s3ConnectionConfigSchema } from '@/core/s3ConnectionConfigSchema';
import { SNAPSHOT_GZIP_MEDIA_TYPES, type S3ConnectionConfig } from '@/core/storageConnection';
import type { FolderLibraryInfo, FolderSyncState } from '@/core/folderLibrary';
import {
  WEBPAGE_SUMMARY_SCHEMA_VERSION,
  WebpageDocument,
  type WebpageInput,
  type WebpageUrlInput,
} from '@/core/documentModels';
import { webpageId, type WebpageId } from '@/core/domainTypes';
import type { GoogleDriveTokens } from '@/core/googleDrive';
import {
  createGoogleDriveRemote,
  findGoogleDriveLibraryManifest,
  updateGoogleDriveLibraryManifestName,
} from '@/services/synapse/common/createGoogleDriveRemote';
import { createStaticGoogleDriveTokenProvider } from './googleDriveOAuth';
import { SynapseLibraryDocuments } from '@/services/synapse/common/SynapseLibraryDocuments';
import { catalogBookmark } from './libraryDocuments';
import type {
  DocumentChangeScope,
  LibraryDocumentEntry,
  LibraryDocuments,
} from '@/services/synapse/common/libraryDocuments';
import { webpageSyncDocuments } from '@/services/synapse/common/webpageSyncDocuments';
import { isStorageUnavailable } from '@/services/synapse/common/storageUnavailable';
import { writeFolderJson, type FolderReplicaStorage } from './folderReplicaStorage';
import type { S3Transport } from './createS3Remote';
import {
  ensureCloud,
  googleDriveFolderConfigSchema,
  googleDriveSyncTarget,
  type GoogleDriveFolderConfig,
  type inspectFolderLibrary,
  libraryName,
  remoteFor,
  syncTarget,
} from './folderLibraryConfig';

import type { LocalSearchStorage } from '@/core/localSearchStorage';

type Source = Awaited<ReturnType<typeof inspectFolderLibrary>>;

export class FolderLibrary {
  readonly documents: LibraryDocuments;
  private cloudAbort = new AbortController();
  private connection?: S3ConnectionConfig;
  private googleDrive?: GoogleDriveFolderConfig;
  private googleDriveRemote?: ObjectStorage;
  private localName: string;
  private replica?: Promise<SynapseSync>;
  private verification?: Promise<void>;
  private readonly catalog = new Map<string, CatalogEntry>();
  private readonly transfers = new Map<string, Promise<void>>();
  private readonly queued = new Map<string, DocumentChangeScope>();
  private readonly failures = new Map<string, Error>();
  private readonly documentOperations = new Set<Promise<unknown>>();
  private pendingIds = new Set<string>();
  private running?: Promise<void>;
  private diskSynced = false;
  private localFullSync?: Promise<void>;
  private stopRetry?: () => void;
  private closed = false;
  private syncPaused = false;
  private batchDirty = false;
  private backgroundDownload = false;
  private preferenceWrite = Promise.resolve();
  private tokenWrite = Promise.resolve();
  private state: FolderSyncState = { status: 'local' };

  static async open(
    source: Source,
    storage: FolderReplicaStorage,
    changed: (scope?: DocumentChangeScope) => void,
    scheduleRetry: (callback: () => void) => () => void,
    transport?: S3Transport,
    searchIndex?: LocalSearchStorage,
  ) {
    const localBackend = storage.createLocal('folder');
    const client = await openLibrary({
      providers: {
        local: localBackend,
        remote: source.remote,
      },
      recoveryPhrase: source.config.recoveryPhrase,
      gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    });
    const disk = await client.openNamespace('webpages');
    // 已有本地缓存时先开窗，由渲染层初始化后的后台同步拉取外部变更，避免阻塞窗口显示。
    await disk.sync({ kind: 'full', ifEmpty: true });
    const instance = new FolderLibrary(
      source,
      disk,
      localBackend.records,
      storage,
      changed,
      transport,
      searchIndex,
    );
    instance.backgroundDownload = await storage.preferenceStore.read();
    try {
      const data = await source.fs.readFile(source.folder + '/s3.json');
      if (data) {
        const connection = s3ConnectionConfigSchema.parse(
          JSON.parse(new TextDecoder().decode(data)),
        );
        instance.connection = connection;
        instance.stopRetry = scheduleRetry(() => instance.retrySync());
        const replica = await instance.getReplica();
        const cache = await replica.overview(instance.backgroundDownload);
        instance.setOverview(cache);
        instance.state = { status: 'pending', remaining: instance.pendingIds.size };
      } else {
        const gdriveData = await source.fs.readFile(source.folder + '/google-drive.json');
        if (gdriveData) {
          const parsedGDrive = googleDriveFolderConfigSchema.parse(
            JSON.parse(new TextDecoder().decode(gdriveData)),
          );
          instance.setGoogleDriveConfig(parsedGDrive);
          instance.stopRetry = scheduleRetry(() => instance.retrySync());
          const replica = await instance.getReplica();
          const cache = await replica.overview(instance.backgroundDownload);
          instance.setOverview(cache);
          instance.state = { status: 'pending', remaining: instance.pendingIds.size };
        }
      }
    } catch (error) {
      instance.state = { status: 'error', error: (error as Error).message };
    }
    return instance;
  }

  private constructor(
    private readonly source: Source,
    private readonly disk: Namespace,
    localRecords: LocalRecordStore,
    private readonly storage: FolderReplicaStorage,
    private readonly changed: (scope?: DocumentChangeScope) => void,
    private readonly transport?: S3Transport,
    searchIndex?: LocalSearchStorage,
  ) {
    this.localName = source.config.name;
    const data = new SynapseLibraryDocuments(disk, true, {
      scope: source.scope,
      records: localRecords,
    });
    const remoteEntry = (id: string) => {
      const entry = this.catalog.get(id);
      return entry && { ...entry, remoteOnly: true };
    };
    const use =
      <Args extends unknown[], Result>(operation: (...args: Args) => Promise<Result>) =>
      (...args: Args): Promise<Result> => {
        if (this.closed) return Promise.reject(new Error(localize('folder.error.libraryClosed')));
        return this.trackDocument(operation(...args));
      };
    this.documents = {
      searchIndex: searchIndex && use(searchIndex),
      localSnapshot: use(async (id, asset) => {
        // disk 的对象存储是本地文件夹。缺 Item 或分块时由下一次下载完成通知重试。
        try {
          return await data.localSnapshot(id, asset);
        } catch (error) {
          if (error instanceof MissingAssetChunkError) return undefined;
          throw error;
        }
      }),
      entries: use(async () => {
        const items = new Map<string, LibraryDocumentEntry>();
        for (const entry of this.catalog.values())
          items.set(entry.id, { ...entry, remoteOnly: true });
        for (const entry of await data.entries()) items.set(entry.id, entry);
        return [...items.values()];
      }),
      entry: use(async (id) => (await data.entry(id)) ?? remoteEntry(id)),
      importUrl: use(async (input) => {
        const saved = await data.importUrl(input);
        this.schedule({ kind: 'item', id: saved.id });
        return saved;
      }),
      replaceSnapshot: use(async (id, snapshot, restore) => {
        await this.available(id);
        const saved = await data.replaceSnapshot(id, snapshot, restore);
        this.schedule({ kind: 'item', id });
        return saved;
      }),
      importWebpage: use(async (...args) => {
        const result = data.importWebpage(...args);
        const resolved = await result;
        this.schedule({ kind: 'item', id: resolved.id });
        return resolved;
      }),
      edit: use(async (id, change) => {
        await this.available(id);
        const result = await data.edit(id, change);
        if (change.kind !== 'readingProgress' && change.kind !== 'opened')
          this.schedule({ kind: 'item', id });
        return result;
      }),
      readWebpage: use(async (id) => {
        const bookmark = catalogBookmark(remoteEntry(id));
        if (bookmark && !(await data.entry(id))) return { status: 'ready', ...bookmark };
        try {
          await this.available(id);
          return await this.withAssets(id, () => data.readWebpage(id));
        } catch (error) {
          if (error instanceof ItemUnavailableError || error instanceof MissingAssetChunkError)
            return { status: 'not-downloaded' };
          throw error;
        }
      }),
      readWebpageInfo: use(async (id) => {
        await this.available(id);
        return data.readWebpageInfo(id);
      }),
      readAllAnnotations: use(() => data.readAllAnnotations()),
      snapshot: use(async (id, allowDeleted) => {
        await this.available(id);
        return this.withAssets(id, () => data.snapshot(id, allowDeleted));
      }),
      fixSummary: use((id) => data.fixSummary(id)),
      sync: use((scope) => this.syncLocalDisk(scope)),
      readTranslationConfig: use(() => data.readTranslationConfig()),
      saveTranslationConfig: use(async (update) => {
        const saved = await data.saveTranslationConfig(update);
        this.schedule({ kind: 'global' });
        return saved;
      }),
      views: use(() => data.views()),
      editView: use(async (edit) => {
        const result = await data.editView(edit);
        if (result.changed) this.schedule({ kind: 'global' });
        return result;
      }),
    };
  }

  private setGoogleDriveConfig(config: GoogleDriveFolderConfig): void {
    this.googleDrive = config;
    const tokenProvider = createStaticGoogleDriveTokenProvider(
      {
        accessToken: config.accessToken,
        refreshToken: config.refreshToken,
        expiresAt: config.expiresAt,
        email: config.email,
      },
      {
        fetch: this.transport?.fetch,
        signal: () => this.cloudAbort.signal,
        onTokensUpdated: (updated) => this.persistGoogleDriveTokens(updated),
      },
    );
    this.googleDriveRemote = createGoogleDriveRemote(config.rootId, tokenProvider, {
      fetch: this.transport?.fetch,
      signal: () => this.cloudAbort.signal,
    });
  }

  private persistGoogleDriveTokens(tokens: GoogleDriveTokens): void {
    if (!this.googleDrive || this.closed) return;
    const nextConfig: GoogleDriveFolderConfig = {
      version: 1,
      rootId: this.googleDrive.rootId,
      ...((tokens.email ?? this.googleDrive.email)
        ? { email: tokens.email ?? this.googleDrive.email }
        : {}),
      refreshToken: tokens.refreshToken,
      accessToken: tokens.accessToken,
      expiresAt: tokens.expiresAt,
    };
    this.googleDrive = nextConfig;
    this.tokenWrite = this.tokenWrite
      .catch(() => undefined)
      .then(() =>
        writeFolderJson(this.source.fs, this.source.folder + '/google-drive.json', nextConfig),
      )
      .catch(() => undefined);
  }

  private get hasCloud(): boolean {
    return Boolean(this.connection || this.googleDrive);
  }

  private trackDocument<T>(task: Promise<T>): Promise<T> {
    this.documentOperations.add(task);
    return task.finally(() => {
      this.documentOperations.delete(task);
    });
  }

  get scope() {
    return this.source.scope;
  }
  get folder() {
    return this.source.folder;
  }
  get phrase() {
    return this.source.config.recoveryPhrase;
  }
  get info(): FolderLibraryInfo {
    return {
      scope: this.scope,
      folder: this.folder,
      name: this.localName,
      createdAt: this.source.config.createdAt,
      backgroundDownload: this.backgroundDownload,
      syncTarget: this.connection && {
        endpoint: this.connection.endpoint,
        region: this.connection.region,
        bucket: this.connection.bucket,
        prefix: this.connection.prefix,
      },
      googleDriveTarget: this.googleDrive && {
        rootId: this.googleDrive.rootId,
        ...(this.googleDrive.email ? { email: this.googleDrive.email } : {}),
      },
    };
  }
  get syncState() {
    return this.state;
  }

  async renameLocal(nextName: string): Promise<void> {
    if (this.closed) throw new Error(localize('folder.error.libraryClosed'));
    const trimmed = libraryName(nextName);
    await writeFolderJson(this.source.fs, this.source.folder + '/config.json', {
      ...this.source.config,
      name: trimmed,
    });
    this.localName = trimmed;
    this.changed();
    const gdrive = this.googleDrive;
    if (gdrive && !this.closed) {
      const tokenProvider = createStaticGoogleDriveTokenProvider(
        {
          accessToken: gdrive.accessToken,
          refreshToken: gdrive.refreshToken,
          expiresAt: gdrive.expiresAt,
          email: gdrive.email,
        },
        {
          fetch: this.transport?.fetch,
          signal: () => this.cloudAbort.signal,
          onTokensUpdated: (updated) => this.persistGoogleDriveTokens(updated),
        },
      );
      await updateGoogleDriveLibraryManifestName(gdrive.rootId, trimmed, tokenProvider, {
        fetch: this.transport?.fetch,
        signal: () => this.cloudAbort.signal,
      }).catch(() => undefined);
    }
  }

  async reauthorizeGoogleDrive(tokens: GoogleDriveTokens): Promise<void> {
    if (!this.googleDrive || this.closed) {
      throw new Error(localize('folder.error.libraryClosed'));
    }
    let latestTokens = tokens;
    const tokenProvider = createStaticGoogleDriveTokenProvider(tokens, {
      fetch: this.transport?.fetch,
      signal: () => this.cloudAbort.signal,
      onTokensUpdated: (updated) => {
        latestTokens = updated;
      },
    });
    const manifest = await findGoogleDriveLibraryManifest(this.googleDrive.rootId, tokenProvider, {
      fetch: this.transport?.fetch,
      signal: () => this.cloudAbort.signal,
    });
    const manifestScope = manifest ? await deriveLibraryScope(manifest.recoveryPhrase) : undefined;
    if (manifestScope !== this.scope) {
      throw new Error(localize('googleDrive.reauthorizeAccountMismatch'));
    }
    if (!this.googleDrive || this.closed) {
      throw new Error(localize('folder.error.libraryClosed'));
    }
    const nextConfig: GoogleDriveFolderConfig = {
      version: 1,
      rootId: this.googleDrive.rootId,
      ...((latestTokens.email ?? this.googleDrive.email)
        ? { email: latestTokens.email ?? this.googleDrive.email }
        : {}),
      refreshToken: latestTokens.refreshToken,
      accessToken: latestTokens.accessToken,
      expiresAt: latestTokens.expiresAt,
    };
    await writeFolderJson(this.source.fs, this.source.folder + '/google-drive.json', nextConfig);
    this.replica = undefined;
    this.verification = undefined;
    this.setGoogleDriveConfig(nextConfig);
    this.changed();
    this.schedule();
  }

  connectionDetails() {
    if (!this.connection || this.closed) {
      throw new Error(localize('libraryConnectionQr.generateFailed'));
    }
    return {
      name: this.localName,
      config: this.connection,
      recoveryPhrase: this.phrase,
    };
  }

  connectionQr() {
    return encodeLibraryConnectionQr(this.connectionDetails());
  }

  cacheBytes() {
    return this.storage.size();
  }

  flushPreferences() {
    return Promise.all([this.preferenceWrite, this.tokenWrite]).then(() => undefined);
  }

  /** 删除同步库前确认包括 Global 在内的本地修改都已传至云端。 */
  async confirmUploaded() {
    if (!this.hasCloud || this.syncPaused) throw new Error(localize('mobile.pendingEdits'));
    await this.sync();
    if (
      this.syncPaused ||
      this.state.status !== 'ready' ||
      this.pendingIds.size ||
      this.failures.size ||
      this.queued.size
    )
      throw new Error(localize('mobile.pendingEdits'));
  }

  setBackgroundDownload(enabled: boolean) {
    this.preferenceWrite = this.preferenceWrite
      .catch(() => undefined)
      .then(async () => {
        if (typeof enabled !== 'boolean')
          throw new TypeError(localize('folder.error.backgroundBoolean'));
        if (this.backgroundDownload === enabled) return;
        await this.storage.preferenceStore.write(enabled);
        this.backgroundDownload = enabled;
        if (!this.closed) {
          this.changed();
          this.schedule();
        }
      });
    return this.preferenceWrite;
  }

  private currentCloudRemote(): { readonly directory: string; readonly remote: ObjectStorage } {
    if (this.connection) {
      return {
        directory: 's3/' + syncTarget(this.connection),
        remote: remoteFor(this.connection, {
          ...this.transport,
          maxAttempts: 1,
          signal: () => this.cloudAbort.signal,
        }),
      };
    }
    if (this.googleDrive && this.googleDriveRemote) {
      return {
        directory: 'gdrive/' + googleDriveSyncTarget(this.googleDrive.rootId),
        remote: this.googleDriveRemote,
      };
    }
    throw new Error(localize('folder.error.libraryClosed'));
  }

  private async connect() {
    const { directory, remote } = this.currentCloudRemote();
    const client = await openLibrary({
      providers: {
        local: this.storage.createLocal(directory),
        remote,
      },
      recoveryPhrase: this.phrase,
      gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    });
    const cloud = await client.openNamespace('webpages');
    return new SynapseSync(
      this.disk,
      cloud,
      webpageSyncDocuments,
      this.storage.progressStore(directory),
    );
  }

  private getReplica() {
    return (this.replica ??= this.connect().catch((error) => {
      this.replica = undefined;
      throw error;
    }));
  }

  private async verifiedReplica() {
    if (!this.hasCloud || this.closed) throw new Error(localize('folder.error.libraryClosed'));
    const { remote } = this.currentCloudRemote();
    this.verification ??= ensureCloud(remote, this.phrase).catch((error) => {
      this.verification = undefined;
      throw error;
    });
    const [replica] = await Promise.all([this.getReplica(), this.verification]);
    if (this.closed) throw new Error(localize('folder.error.libraryClosed'));
    return replica;
  }

  private setOverview(overview: Awaited<ReturnType<SynapseSync['overview']>>) {
    this.catalog.clear();
    for (const entry of overview.remote) this.catalog.set(entry.id, entry);
    this.pendingIds = new Set(overview.pending.map(({ id }) => id));
    for (const request of this.queued.values())
      if (request.kind === 'item') this.pendingIds.add(request.id);
  }

  setSyncPaused(paused: boolean) {
    if (this.closed) return;
    this.syncPaused = paused;
    if (!paused && this.hasCloud && this.queued.size > 0) {
      this.running ??= Promise.resolve().then(() => this.drain());
      void this.running.catch(() => undefined);
    }
  }

  /** 切库前提前暂停云同步并中止在途云请求，避免本地 flush 被仅云端条目的拉取阻塞。 */
  pauseAndAbortCloud(): () => void {
    const wasPaused = this.syncPaused;
    this.syncPaused = true;
    this.cloudAbort.abort(abortReason());
    return () => {
      if (!this.closed) {
        this.cloudAbort = new AbortController();
        this.syncPaused = wasPaused;
      }
    };
  }

  /** 仅在存在独立云端副本时执行全量同步；纯本地文件夹不重复扫描磁盘。 */
  syncCloud(): Promise<void> {
    if (!this.hasCloud) return Promise.resolve();
    return this.sync({ kind: 'full' });
  }

  schedule(scope: DocumentChangeScope = { kind: 'full' }) {
    if (!this.hasCloud || this.closed) return;
    if (this.syncPaused) {
      const key = scope.kind === 'item' ? scope.id : scope.kind;
      this.queued.set(key, scope);
      if (scope.kind === 'item') this.pendingIds.add(scope.id);
      this.state = { status: 'pending', remaining: this.pendingIds.size };
      this.changed();
      return;
    }
    void this.sync(scope).catch(() => undefined);
  }

  private retrySync() {
    if (this.syncPaused) return;
    if (!this.failures.size || this.failures.has('full')) return this.schedule();
    for (const key of this.failures.keys())
      this.schedule(key === 'global' ? { kind: 'global' } : { kind: 'item', id: webpageId(key) });
  }

  /** 热启动时跳过开窗前同步，但查重导入前须等待本地磁盘完成首次全量同步。 */
  ensureInitialDiskSynced(): Promise<void> {
    if (this.closed || this.diskSynced) return Promise.resolve();
    if (this.localFullSync) return this.localFullSync;
    return this.trackDocument(this.syncLocalDisk({ kind: 'full' }));
  }

  private syncLocalDisk(scope?: DocumentChangeScope): Promise<void> {
    if (scope && scope.kind !== 'full') return this.disk.sync(scope);
    this.localFullSync ??= this.disk
      .sync(scope)
      .then(() => {
        this.diskSynced = true;
      })
      .finally(() => {
        this.localFullSync = undefined;
      });
    return this.localFullSync;
  }

  sync(scope: DocumentChangeScope = { kind: 'full' }): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (!this.hasCloud) {
      if (this.syncPaused) return Promise.resolve();
      return this.trackDocument(
        this.syncLocalDisk(scope).then(() => {
          if (!this.closed) this.changed(scope);
        }),
      );
    }
    const key = scope.kind === 'item' ? scope.id : scope.kind;
    this.queued.set(key, scope);
    if (scope.kind === 'item') this.pendingIds.add(scope.id);
    if (this.syncPaused) {
      this.state = { status: 'pending', remaining: this.pendingIds.size };
      this.changed();
      return Promise.resolve();
    }
    // 开始执行前从队列中取走范围；传输过程中到达的同 ID 修改一定会再执行。
    this.running ??= Promise.resolve().then(() => this.drain());
    return this.running;
  }

  private async drain() {
    while (!this.closed && !this.syncPaused && this.queued.size) {
      const [key, scope] = this.queued.entries().next().value!;
      this.queued.delete(key);
      this.state = { status: 'syncing', remaining: this.pendingIds.size };
      this.changed();
      try {
        const replica = await this.verifiedReplica();
        if (this.closed || this.syncPaused) break;
        if (scope.kind === 'full') {
          await this.discover(replica);
          this.failures.clear();
        } else if (scope.kind === 'global') {
          await replica.global();
          if (!this.closed) this.changed(scope);
        } else {
          await this.transfers.get(scope.id)?.catch(() => undefined);
          await this.transfer(replica, scope.id);
        }
        this.failures.delete(key);
      } catch (error) {
        this.failures.set(key, error as Error);
      }
    }
    this.running = undefined;
    if (this.closed) return;
    if (this.syncPaused) {
      this.state = this.pendingIds.size
        ? { status: 'pending', remaining: this.pendingIds.size }
        : { status: 'ready' };
      this.changed();
      return;
    }
    const failure = this.failures.values().next().value;
    this.state = failure
      ? { status: 'error', error: failure.message, remaining: this.pendingIds.size }
      : { status: 'ready' };
    this.changed();
    if (failure) throw failure;
  }

  private async discover(replica: SynapseSync) {
    await replica.global();
    if (this.closed || this.syncPaused) return;
    this.changed({ kind: 'global' });
    const overview = await replica.discover(this.backgroundDownload);
    if (this.closed || this.syncPaused) return;
    this.setOverview(overview);
    this.state = { status: 'syncing', remaining: this.pendingIds.size };
    this.changed({ kind: 'full' });
    for (const { id, remoteOnly } of overview.pending) {
      if (this.closed || this.syncPaused) return;
      if (remoteOnly && !this.backgroundDownload) continue;
      await this.transfer(replica, id);
    }
  }

  private transfer(replica: SynapseSync, id: string) {
    if (this.closed) throw new Error(localize('folder.error.libraryClosed'));
    const previous = this.transfers.get(id);
    if (previous) return previous;
    const task = replica
      .item(id)
      .then(() => {
        if (!this.queued.has(id)) this.pendingIds.delete(id);
        if (!this.closed) {
          if (this.state.status === 'syncing')
            this.state = { ...this.state, remaining: this.pendingIds.size };
          this.changed({ kind: 'item', id: webpageId(id) });
        }
      })
      .finally(() => this.transfers.delete(id));
    this.transfers.set(id, task);
    return task;
  }

  private async available(id: WebpageId) {
    if (!this.hasCloud || (await this.disk.getItem(id))) return;
    try {
      await this.transfer(await this.verifiedReplica(), id);
    } catch (error) {
      if (isStorageUnavailable(error)) throw new ItemUnavailableError(id);
      if (
        error instanceof ItemUnavailableError &&
        !this.catalog.has(id) &&
        !(await this.disk.entry(id))
      )
        throw new Error(localize('error.webpageContentMissing', { webpageId: id }), {
          cause: error,
        });
      throw error;
    }
  }

  private async withAssets<T>(id: WebpageId, read: () => Promise<T>) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof MissingAssetChunkError) || !this.hasCloud) throw error;
      const doc = await this.disk.getItem(id);
      if (!doc) throw error;
      try {
        await (await this.verifiedReplica()).downloadAssets(doc);
        if (!this.closed) this.changed({ kind: 'item', id });
      } catch (downloadError) {
        if (isStorageUnavailable(downloadError)) throw error;
        throw downloadError;
      }
      return read();
    }
  }

  /** 批量导入专用句柄：uploadAsset 可并发执行，saveItem 串行落盘，结束时统一 sync 到文件夹。 */
  createBatchImporter() {
    if (this.closed) throw new Error(localize('folder.error.libraryClosed'));
    let saveTail: Promise<void> = Promise.resolve();
    const serializeSave = <T>(operation: () => Promise<T>): Promise<T> => {
      const run = saveTail.then(operation);
      saveTail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    };
    return {
      existingAssetIds: async (): Promise<Set<string>> => {
        await this.ensureInitialDiskSynced();
        const entries = await this.documents.entries();
        const ids = new Set<string>();
        for (const { summary } of entries) {
          if (summary.isDeleted === 1) continue;
          if (typeof summary.snapshotAssetId === 'string') ids.add(summary.snapshotAssetId);
          if (typeof summary.importContentId === 'string') ids.add(summary.importContentId);
        }
        return ids;
      },
      saveWebpage: (input: WebpageInput, bytes: Uint8Array, fileName: string, mediaType: string) =>
        this.trackDocument(
          (async () => {
            if (this.closed) throw new Error(localize('folder.error.libraryClosed'));
            const asset = await this.disk.uploadAsset(bytes, { fileName, mediaType });
            return serializeSave(async () => {
              if (this.closed) throw new Error(localize('folder.error.libraryClosed'));
              const doc = WebpageDocument.create(input, asset);
              const id = doc.getId();
              const committed = doc.commit();
              const summary = doc.getSummary();
              await this.disk.saveItem(id, committed, summary, WEBPAGE_SUMMARY_SCHEMA_VERSION);
              this.batchDirty = true;
              return { id, summary };
            });
          })(),
        ),
      saveUrl: (input: WebpageUrlInput) =>
        this.trackDocument(
          serializeSave(async () => {
            if (this.closed) throw new Error(localize('folder.error.libraryClosed'));
            const doc = WebpageDocument.createUrl(input);
            const id = doc.getId();
            const committed = doc.commit();
            const summary = doc.getSummary();
            await this.disk.saveItem(id, committed, summary, WEBPAGE_SUMMARY_SCHEMA_VERSION);
            this.batchDirty = true;
            return { id, summary };
          }),
        ),
      flush: () =>
        this.trackDocument(
          (async () => {
            await saveTail;
            if (!this.batchDirty || this.closed) return;
            await this.disk.sync();
            this.batchDirty = false;
            if (this.hasCloud) this.schedule({ kind: 'full' });
          })(),
        ),
    };
  }

  async close() {
    this.closed = true;
    this.stopRetry?.();
    this.cloudAbort.abort(abortReason());
    await Promise.allSettled([
      this.preferenceWrite,
      this.tokenWrite,
      this.running,
      ...this.transfers.values(),
      ...this.documentOperations,
    ]);
  }
}
