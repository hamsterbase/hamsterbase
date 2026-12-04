import { localize } from '@/base/locales/nls';
import {
  MissingAssetChunkError,
  openLibrary,
  type CatalogEntry,
  type Namespace,
} from '@hamsterbase-vendor/synapse';
import { ItemUnavailableError, SynapseSync } from '@hamsterbase-vendor/synapse-sync';
import { encodeLibraryConnectionQr } from '@/core/libraryConnectionQr';
import { s3ConnectionConfigSchema } from '@/core/s3ConnectionConfigSchema';
import { SNAPSHOT_GZIP_MEDIA_TYPES, type S3ConnectionConfig } from '@/core/storageConnection';
import type { FolderLibraryInfo, FolderSyncState } from '@/core/folderLibrary';
import { webpageId, type WebpageId } from '@/core/domainTypes';
import { SynapseLibraryDocuments } from '@/services/synapse/common/SynapseLibraryDocuments';
import { catalogBookmark } from './libraryDocuments';
import type {
  DocumentChangeScope,
  LibraryDocumentEntry,
  LibraryDocuments,
} from '@/services/synapse/common/libraryDocuments';
import { webpageSyncDocuments } from '@/services/synapse/common/webpageSyncDocuments';
import { isStorageUnavailable } from '@/services/synapse/common/storageUnavailable';
import type { FolderReplicaStorage } from './folderReplicaStorage';
import type { S3Transport } from './createS3Remote';
import {
  ensureCloud,
  type inspectFolderLibrary,
  remoteFor,
  syncTarget,
} from './folderLibraryConfig';

import type { LocalSearchStorage } from '@/core/localSearchStorage';

type Source = Awaited<ReturnType<typeof inspectFolderLibrary>>;

export class FolderLibrary {
  readonly documents: LibraryDocuments;
  private connection?: S3ConnectionConfig;
  private replica?: Promise<SynapseSync>;
  private verification?: Promise<void>;
  private readonly catalog = new Map<string, CatalogEntry>();
  private readonly transfers = new Map<string, Promise<void>>();
  private readonly queued = new Map<string, DocumentChangeScope>();
  private readonly failures = new Map<string, Error>();
  private readonly documentOperations = new Set<Promise<unknown>>();
  private pendingIds = new Set<string>();
  private running?: Promise<void>;
  private stopRetry?: () => void;
  private closed = false;
  private backgroundDownload = false;
  private preferenceWrite = Promise.resolve();
  private state: FolderSyncState = { status: 'local' };

  static async open(
    source: Source,
    storage: FolderReplicaStorage,
    changed: (scope?: DocumentChangeScope) => void,
    scheduleRetry: (callback: () => void) => () => void,
    transport?: S3Transport,
    searchIndex?: LocalSearchStorage,
  ) {
    const client = await openLibrary({
      providers: {
        local: storage.createLocal('folder'),
        remote: source.remote,
      },
      recoveryPhrase: source.config.recoveryPhrase,
      gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    });
    const disk = await client.openNamespace('webpages');
    await disk.sync();
    const instance = new FolderLibrary(source, disk, storage, changed, transport, searchIndex);
    instance.backgroundDownload = await storage.preferenceStore.read();
    try {
      const data = await source.fs.readFile(source.folder + '/s3.json');
      if (data) {
        const connection = s3ConnectionConfigSchema.parse(
          JSON.parse(new TextDecoder().decode(data)),
        );
        instance.connection = connection;
        instance.stopRetry = scheduleRetry(() => instance.retrySync());
        const replica = await instance.getReplica(connection);
        const cache = await replica.overview(instance.backgroundDownload);
        instance.setOverview(cache);
        instance.state = { status: 'pending', remaining: instance.pendingIds.size };
      }
    } catch (error) {
      instance.state = { status: 'error', error: (error as Error).message };
    }
    return instance;
  }

  private constructor(
    private readonly source: Source,
    private readonly disk: Namespace,
    private readonly storage: FolderReplicaStorage,
    private readonly changed: (scope?: DocumentChangeScope) => void,
    private readonly transport?: S3Transport,
    searchIndex?: LocalSearchStorage,
  ) {
    const data = new SynapseLibraryDocuments(disk, true);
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
        const result = await data.importWebpage(...args);
        this.schedule({ kind: 'item', id: result.id });
        return result;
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
      sync: use((scope) => data.sync(scope)),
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
      name: this.source.config.name,
      createdAt: this.source.config.createdAt,
      backgroundDownload: this.backgroundDownload,
      syncTarget: this.connection && {
        endpoint: this.connection.endpoint,
        region: this.connection.region,
        bucket: this.connection.bucket,
        prefix: this.connection.prefix,
      },
    };
  }
  get syncState() {
    return this.state;
  }

  connectionQr() {
    if (!this.connection || this.closed) {
      throw new Error(localize('libraryConnectionQr.generateFailed'));
    }
    return encodeLibraryConnectionQr({
      name: this.source.config.name,
      config: this.connection,
      recoveryPhrase: this.phrase,
    });
  }

  cacheBytes() {
    return this.storage.size();
  }

  flushPreferences() {
    return this.preferenceWrite;
  }

  /** 删除同步库前确认包括 Global 在内的本地修改都已传至 S3。 */
  async confirmUploaded() {
    if (!this.connection) throw new Error(localize('mobile.pendingEdits'));
    await this.sync();
    if (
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

  private async connect(connection: S3ConnectionConfig) {
    const directory = 's3/' + syncTarget(connection);
    const client = await openLibrary({
      providers: {
        local: this.storage.createLocal(directory),
        remote: remoteFor(connection, this.transport),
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

  private getReplica(connection: S3ConnectionConfig) {
    return (this.replica ??= this.connect(connection).catch((error) => {
      this.replica = undefined;
      throw error;
    }));
  }

  private async verifiedReplica() {
    if (!this.connection || this.closed) throw new Error(localize('folder.error.libraryClosed'));
    this.verification ??= ensureCloud(
      remoteFor(this.connection, this.transport),
      this.phrase,
    ).catch((error) => {
      this.verification = undefined;
      throw error;
    });
    const [replica] = await Promise.all([this.getReplica(this.connection), this.verification]);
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

  schedule(scope: DocumentChangeScope = { kind: 'full' }) {
    if (this.connection) void this.sync(scope).catch(() => undefined);
  }

  private retrySync() {
    if (!this.failures.size || this.failures.has('full')) return this.schedule();
    for (const key of this.failures.keys())
      this.schedule(key === 'global' ? { kind: 'global' } : { kind: 'item', id: webpageId(key) });
  }

  sync(scope: DocumentChangeScope = { kind: 'full' }): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (!this.connection)
      return this.trackDocument(
        this.disk.sync(scope).then(() => {
          if (!this.closed) this.changed(scope);
        }),
      );
    const key = scope.kind === 'item' ? scope.id : scope.kind;
    this.queued.set(key, scope);
    if (scope.kind === 'item') this.pendingIds.add(scope.id);
    // 开始执行前从队列中取走范围；传输过程中到达的同 ID 修改一定会再执行。
    this.running ??= Promise.resolve().then(() => this.drain());
    return this.running;
  }

  private async drain() {
    while (!this.closed && this.queued.size) {
      const [key, scope] = this.queued.entries().next().value!;
      this.queued.delete(key);
      this.state = { status: 'syncing', remaining: this.pendingIds.size };
      this.changed();
      try {
        const replica = await this.verifiedReplica();
        if (this.closed) break;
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
    const failure = this.failures.values().next().value;
    this.state = failure
      ? { status: 'error', error: failure.message, remaining: this.pendingIds.size }
      : { status: 'ready' };
    this.changed();
    if (failure) throw failure;
  }

  private async discover(replica: SynapseSync) {
    await replica.global();
    if (this.closed) return;
    this.changed({ kind: 'global' });
    const overview = await replica.discover(this.backgroundDownload);
    if (this.closed) return;
    this.setOverview(overview);
    this.state = { status: 'syncing', remaining: this.pendingIds.size };
    this.changed({ kind: 'full' });
    for (const { id, remoteOnly } of overview.pending) {
      if (this.closed) return;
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
    if (!this.connection || (await this.disk.getItem(id))) return;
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
      if (!(error instanceof MissingAssetChunkError) || !this.connection) throw error;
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

  async close() {
    this.closed = true;
    this.stopRetry?.();
    await Promise.allSettled([
      this.preferenceWrite,
      this.running,
      ...this.transfers.values(),
      ...this.documentOperations,
    ]);
  }
}
