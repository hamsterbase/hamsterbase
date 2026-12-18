import { SyncLifecycle } from './lifecycle.js';
import { withMemoryWrites } from './readonly.js';
import { createMemoryLocalBackend } from '../providers/local-backend/memory/index.js';
import { createMemoryObjectStorage } from '../providers/object-storage/memory/index.js';
import {
  createLibrary,
  deriveLibraryScope,
  openLibrary,
  verifyLibrary,
  type LibraryClient,
  type LocalBackend,
  type LocalRecordStore,
  type ObjectStorage,
} from '../index.js';
import {
  createFsLocalBackend,
  createFsRecordStore,
  type FsLike,
} from '../providers/local-backend/fs/index.js';
import { createFsObjectStorage } from '../providers/object-storage/fs/index.js';
import { createIndexedDbBackend } from '../providers/local-backend/indexeddb/index.js';
import { assertNamespaceName } from '../internal/schemas.js';
import { bypassInlineGetOptions, getInlineBackfillCollector } from '../internal/inline-metadata.js';
import { MissingLibraryMarkerError, verifyLibraryMarker } from '../internal/library-runtime.js';
import { SynapseSync, type SyncDocuments } from '../sync/index.js';
import { RuntimeNamespace, type Replica, type NamespaceOptions } from './namespace.js';
import { WebAssets } from './assets.js';
import { Catalog, markReadOnlyVerify } from './catalog.js';
import { Scheduler, settle, type SyncState } from './scheduler.js';
import { watchNetwork, type NetworkState } from './network.js';
import { CacheBudget } from './cache.js';
import { ConnectionCheck, DownloadQueue } from './operations.js';
import {
  configureSettings,
  defaults,
  duration,
  type RuntimeConfiguration,
  type RuntimeSettings,
  type SyncTrigger,
  type NetworkType,
} from './config.js';

export interface CreateRemoteLibraryOptions {
  readonly remote: ObjectStorage;
  readonly recoveryPhrase?: string;
  readonly gzipMediaTypes?: readonly string[];
  /** 建库失败后若短语对应的远端标记已可读，视为已建成（幂等重试）。 */
  readonly allowExisting?: boolean;
}

export interface CreatedLibrary {
  readonly scope: string;
  readonly recoveryPhrase: string;
}

export async function createRemoteLibrary(
  options: CreateRemoteLibraryOptions,
): Promise<CreatedLibrary> {
  const local = createMemoryLocalBackend();
  try {
    let recoveryPhrase: string;
    try {
      const created = await createLibrary({
        providers: { local, remote: options.remote },
        recoveryPhrase: options.recoveryPhrase,
        gzipMediaTypes: options.gzipMediaTypes,
      });
      recoveryPhrase = created.recoveryPhrase;
    } catch (error) {
      if (!options.allowExisting || !options.recoveryPhrase) throw error;
      const verified = await verifyLibrary({
        remote: options.remote,
        recoveryPhrase: options.recoveryPhrase,
      }).then(
        () => true,
        () => false,
      );
      if (!verified) throw error;
      recoveryPhrase = options.recoveryPhrase;
    }
    return {
      scope: await deriveLibraryScope(recoveryPhrase),
      recoveryPhrase,
    };
  } finally {
    await local.dispose();
  }
}

export interface CreateFolderLibraryOptions {
  readonly fs: FsLike;
  readonly folder: string;
  readonly recoveryPhrase?: string;
  readonly gzipMediaTypes?: readonly string[];
  readonly allowExisting?: boolean;
}

export function createFolderLibrary(options: CreateFolderLibraryOptions): Promise<CreatedLibrary> {
  return createRemoteLibrary({
    remote: createFsObjectStorage({ fs: options.fs, directory: options.folder }),
    recoveryPhrase: options.recoveryPhrase,
    gzipMediaTypes: options.gzipMediaTypes,
    allowExisting: options.allowExisting,
  });
}

export function verifyFolderLibrary(options: {
  readonly fs: FsLike;
  readonly folder: string;
  readonly recoveryPhrase: string;
}): Promise<void> {
  return verifyLibrary({
    remote: createFsObjectStorage({ fs: options.fs, directory: options.folder }),
    recoveryPhrase: options.recoveryPhrase,
  });
}

export async function openOrCreateRemote(remote: ObjectStorage, recoveryPhrase: string) {
  try {
    await verifyLibrary({ remote, recoveryPhrase });
    return;
  } catch (error) {
    if (!(error instanceof MissingLibraryMarkerError)) throw error;
  }
  await createRemoteLibrary({ remote, recoveryPhrase, allowExisting: true });
}

export class PendingChangesError extends Error {
  constructor() {
    super('Cannot confirm upload');
  }
}

type Remote = ObjectStorage | ((signal: () => AbortSignal) => ObjectStorage);

interface Options extends RuntimeConfiguration {
  recoveryPhrase: string;
  local?: LocalBackend;
  gzipMediaTypes?: readonly string[];
  concurrency?: number;
  retryDelay?: number;
  /** 兼容旧参数，新代码可使用 sync.interval。 */
  pollInterval?: number;
  cacheSize?: () => Promise<number>;
  /** 已登记的同步目标可显式指定初始化策略。删除前的独立校验始终只读。 */
  verify?: (storage: ObjectStorage, phrase: string) => Promise<void>;
}

interface DownloadPreference {
  read(): Promise<boolean>;
  write(enabled: boolean): Promise<void>;
}

interface FolderStorage {
  fs: FsLike;
  folder: string;
  cacheDirectory: string;
  catalogCache?: LocalRecordStore;
  cacheFs?: FsLike;
  /** 一次性命令按需读取条目，可跳过开库时的文件夹与进度扫描。 */
  lazy?: boolean;
  /** 不连接云端，提供 target 时仍展示其缓存的目录。 */
  offline?: boolean;
  /** 只读访问同时关闭网络，所有索引整理仅在内存中生效。 */
  readonly?: boolean;
  /** 同一个文件夹切换同步目标时必须使用独立副本。 */
  target?: string;
  backgroundDownload?: boolean;
  preferenceStore?: DownloadPreference;
  downloadPreferences?: Readonly<Record<string, DownloadPreference>>;
}

/** 文件夹可单独使用或连接云端。只连接云端时不能混入文件夹专用选项。 */
export type RuntimeLibraryOptions = Options &
  (
    | (FolderStorage & { remote?: Remote; databaseName?: never })
    | ({ remote: Remote; databaseName?: string } & { [K in keyof FolderStorage]?: never })
  );

interface Endpoint {
  client: LibraryClient;
  local: LocalBackend;
}

/** 即使宿主传输未响应取消，也不继续等待它或把它的晚到结果交给下一轮。 */
class Network {
  private controller = new AbortController();
  private transport?: ObjectStorage;
  private confirmations = 0;
  private pendingMarker?: () => Promise<void>;
  get signal() {
    return this.controller.signal;
  }

  setRemote(remote: Remote) {
    this.pendingMarker = undefined;
    this.transport = typeof remote === 'function' ? remote(() => this.signal) : remote;
  }

  async withoutBackfill<T>(work: () => Promise<T>): Promise<T> {
    this.confirmations++;
    try {
      return await work();
    } finally {
      this.confirmations--;
    }
  }

  deferMarkerCheck(check: () => Promise<void>) {
    this.pendingMarker = check;
  }

  private async write(operation: (remote: ObjectStorage) => Promise<void>, signal = this.signal) {
    // 启动时可仅读内联标记，全量同步实际发布或清理前仍须核对正文。
    const check = this.pendingMarker;
    if (check) {
      if (signal.aborted) throw signal.reason;
      await check();
    }
    return this.run(operation, signal);
  }

  reset() {
    this.controller.abort();
    this.controller = new AbortController();
  }

  abort(reason?: Error) {
    this.controller.abort(reason);
  }

  private async run<T>(fn: (remote: ObjectStorage) => Promise<T>, signal = this.signal) {
    if (signal.aborted) throw signal.reason;
    let cancel!: () => void;
    const aborted = new Promise<never>((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      return await Promise.race([fn(this.transport!), aborted]);
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }

  private createStorage(signal?: AbortSignal): ObjectStorage {
    const base: ObjectStorage = {
      get: (key, options) =>
        this.run((remote) => {
          // 删除确认中的同步也会读取启动文件，不能把回填闭包交给它。
          const strict = this.confirmations > 0 && getInlineBackfillCollector(options);
          return remote.get(key, strict ? bypassInlineGetOptions() : options);
        }, signal),
      readdir: (dir, prefix) => this.run((remote) => remote.readdir(dir, prefix), signal),
      put: (key, bytes) => this.write((remote) => remote.put(key, bytes), signal),
      delete: (key) => this.write((remote) => remote.delete(key), signal),
    };
    if (this.transport?.prefetchKeys) {
      return {
        ...base,
        prefetchKeys: (keys) =>
          this.run(
            (remote) => (remote.prefetchKeys ? remote.prefetchKeys(keys) : Promise.resolve()),
            signal,
          ),
      };
    }
    return base;
  }

  private storageInstance?: ObjectStorage;

  get storage(): ObjectStorage {
    return (this.storageInstance ??= this.createStorage());
  }

  async verify(check: (remote: ObjectStorage) => Promise<void>) {
    const pending = this.pendingMarker;
    // 自定义校验可能在重新授权后才结束，不能让它用新连接继续读写。
    await this.run(() => check(this.createStorage(this.signal)));
    // 若本次或并发的校验使用了内联值，它会留下一个新的待校验项。
    if (this.pendingMarker === pending) this.pendingMarker = undefined;
  }
}

async function size(records: LocalRecordStore, dir = ''): Promise<number> {
  let bytes = 0;
  for (const key of await records.readdir(dir)) {
    bytes += key.endsWith('/') ? await size(records, key) : ((await records.get(key))?.length ?? 0);
  }
  return bytes;
}

export class RuntimeLibrary {
  private readonly namespaces = new Map<string, Promise<RuntimeNamespace>>();
  readonly scheduler: Scheduler;
  readonly downloads: DownloadQueue;
  private settings: RuntimeSettings;
  private connection: NetworkType = 'unknown';
  private batches = 0;
  private holds = 0;
  private prepared = 0;
  readonly lifecycle: SyncLifecycle;
  private interruptions = 0;
  private readonly verification = new ConnectionCheck();
  private readonly strictVerification = new ConnectionCheck();
  private timer?: ReturnType<typeof setInterval>;
  private closing?: Promise<void>;
  private paused = false;
  private online = true;
  private active = true;
  private readonly stopNetwork?: () => void;
  private preference = Promise.resolve();

  private constructor(
    readonly scope: string,
    private readonly options: RuntimeLibraryOptions,
    settings: RuntimeSettings,
    private readonly budget: CacheBudget,
    private readonly network: Network,
    private readonly primary: Endpoint,
    private readonly cloud?: Endpoint,
    private readonly assets?: WebAssets,
  ) {
    this.settings = settings;
    this.downloads = new DownloadQueue(settings.download.concurrency);
    this.scheduler = new Scheduler(settings.sync, options.folder === undefined);
    let pause: ReturnType<RuntimeLibrary['acquireSyncPause']> | undefined;
    this.lifecycle = new SyncLifecycle({
      sync: () => this.each((ns) => ns.sync()),
      setPaused: async (paused, syncOnResume) => {
        if (paused) pause ??= this.acquireSyncPause();
        else {
          const current = pause;
          pause = undefined;
          await current?.resume(syncOnResume);
        }
      },
    });
    if (options.remote && typeof globalThis.addEventListener === 'function')
      this.stopNetwork = watchNetwork((state) => this.networkChanged(state));
    this.poll();
  }

  private poll() {
    clearInterval(this.timer);
    const { interval } = this.settings.sync;
    if (interval && this.options.remote && !this.closing) {
      this.timer = setInterval(() => {
        if (!this.active || this.scheduler.blocked) return;
        void this.each(async (ns) => {
          if (this.scheduler.canPoll(ns.name)) ns.requestSync();
        }).catch(() => {});
      }, interval);
      (this.timer as unknown as { unref?: () => void }).unref?.();
    }
  }

  static async open(options: RuntimeLibraryOptions) {
    if (options.folder === undefined) {
      // JS 调用缺少文件夹时，不能忽略离线或只读要求并连接云端。
      if (
        options.offline ||
        options.readonly ||
        options.fs ||
        options.cacheFs ||
        options.cacheDirectory !== undefined
      )
        throw new TypeError('Missing library folder');
      if (!options.remote) throw new TypeError('Missing library storage');
    }
    if (options.folder !== undefined && (options.offline || options.readonly)) {
      if (options.readonly && options.local)
        throw new Error('Read-only libraries manage their own local backend');
      options = { ...options, offline: true, remote: undefined };
    }
    const base = defaults();
    const settings = configureSettings(base, {
      sync: {
        concurrency: options.concurrency ?? base.sync.concurrency,
        interval: options.pollInterval ?? base.sync.interval,
        ...options.sync,
        retry: {
          initialDelay: options.retryDelay ?? base.sync.retry.initialDelay,
          ...options.sync?.retry,
        },
      },
      cache: options.cache,
      download: options.download,
    });
    const budget = new CacheBudget(settings.cache.maxBytes);
    const { recoveryPhrase, gzipMediaTypes } = options;
    const scope = await deriveLibraryScope(recoveryPhrase);
    const network = new Network();
    if (options.remote) network.setRemote(options.remote);
    const locals: LocalBackend[] = [];
    const endpoint = async (local: LocalBackend, remote: ObjectStorage) => {
      locals.push(local);
      return {
        local,
        client: await openLibrary({ recoveryPhrase, gzipMediaTypes, providers: { local, remote } }),
      };
    };
    try {
      if (options.folder !== undefined) {
        const { folder, cacheDirectory, target = 'cloud' } = options;
        if (
          !cacheDirectory ||
          !/^[\w-]+(?:\/[\w-]+)*$/.test(target) ||
          target.split('/')[0] === 'folder'
        )
          throw new Error('Invalid cache directory or target');
        const fs = options.readonly ? withMemoryWrites(options.fs) : options.fs;
        const cacheDisk = options.cacheFs ?? options.fs;
        const cacheFs = options.readonly ? withMemoryWrites(cacheDisk) : cacheDisk;
        const disk = await endpoint(
          options.local ??
            createFsLocalBackend({ fs: cacheFs, directory: cacheDirectory + '/folder' }),
          createFsObjectStorage({ fs, directory: folder }),
        );
        const cloud =
          options.remote || (options.offline && options.target)
            ? await endpoint(
                createFsLocalBackend({
                  fs: options.offline ? withMemoryWrites(cacheDisk) : cacheFs,
                  directory: cacheDirectory + '/' + target,
                }),
                options.offline ? createMemoryObjectStorage() : network.storage,
              )
            : undefined;
        const preferenceStore = options.preferenceStore ?? {
          read: async () =>
            new TextDecoder()
              .decode(await cacheFs.readFile(cacheDirectory + '/background-download.json'))
              .trim() === 'true',
          write: async (enabled: boolean) => {
            const records = createFsRecordStore({ fs: cacheFs, directory: cacheDirectory });
            await records.put(
              'background-download.json',
              new TextEncoder().encode(JSON.stringify(enabled)),
            );
          },
        };
        const namespaces = { ...settings.download.namespaces };
        for (const [name, store] of Object.entries(options.downloadPreferences ?? {})) {
          if (!Object.hasOwn(namespaces, name))
            namespaces[name] = (await store.read()) ? 'background' : 'on-demand';
        }
        const mode =
          options.download?.mode ??
          ((options.backgroundDownload ?? (await preferenceStore.read()))
            ? 'background'
            : 'on-demand');
        return new RuntimeLibrary(
          scope,
          { ...options, preferenceStore },
          configureSettings(settings, { download: { mode, namespaces } }),
          budget,
          network,
          disk,
          cloud,
        );
      }
      const local =
        options.local ??
        createIndexedDbBackend({ name: options.databaseName ?? 'synapse-' + scope });
      const assets = new WebAssets(local, recoveryPhrase, scope, budget);
      return new RuntimeLibrary(
        scope,
        options,
        settings,
        budget,
        network,
        await endpoint(
          local,
          assets.overlay(network.storage, () => network.signal.aborted),
        ),
        undefined,
        assets,
      );
    } catch (error) {
      await Promise.allSettled(locals.map((local) => local.dispose()));
      throw error;
    }
  }

  private verify(strict = false) {
    const { verify, recoveryPhrase } = this.options;
    const check = strict && !verify ? this.strictVerification : this.verification;
    return check.run(this.signal, () =>
      this.network.verify((remote) =>
        verify
          ? verify(remote, recoveryPhrase)
          : verifyLibraryMarker(remote, this.scope, {
              strict,
              onInline: () => this.network.deferMarkerCheck(() => this.verify(true)),
            }),
      ),
    );
  }

  /** 同一目标重新授权，保留已下载的副本与待发布记录。 */
  reconnect(remote: Remote) {
    if (this.closing || !this.options.remote) throw new Error('No active remote');
    // 更新授权不能解除离线或切库中止。恢复由 setOnline 或最后一个暂停凭证负责。
    if (!this.signal.aborted) this.network.reset();
    this.network.setRemote(remote);
    this.requestSync(false);
  }

  get signal() {
    return this.network.signal;
  }
  get config() {
    return this.settings;
  }
  get concurrency() {
    return this.settings.sync.concurrency;
  }
  get backgroundDownload() {
    return this.settings.download.mode === 'background';
  }
  backgroundDownloadFor(name: string) {
    const { namespaces } = this.settings.download;
    return Object.hasOwn(namespaces, name)
      ? namespaces[name] === 'background'
      : this.backgroundDownload;
  }
  canBackgroundDownload(name: string) {
    return (
      this.backgroundDownloadFor(name) &&
      (!this.settings.download.wifiOnly || this.connection === 'wifi')
    );
  }
  get readonly() {
    return this.options.folder !== undefined && !!this.options.readonly;
  }
  get transferState() {
    if (!this.options.remote) return { status: 'local' } as const;
    const { activity, remaining, error, pending } = this.syncState;
    return {
      status: activity !== 'idle' ? activity : remaining || pending ? 'pending' : 'ready',
      error: error?.message,
      remaining,
    } as const;
  }
  get batching() {
    return this.paused || this.batches > 0;
  }
  get syncState() {
    return this.scheduler.state;
  }

  onSyncStateChange(listener: (state: SyncState) => void) {
    return this.scheduler.changes.subscribe(listener);
  }

  /** 将业务投影与副本布局绑定到命名空间入口。 */
  documents(schema: SyncDocuments, options?: NamespaceOptions) {
    return { openNamespace: (name: string) => this.openNamespace(name, schema, options) };
  }

  openNamespace(name: string, schema: SyncDocuments, options: NamespaceOptions = {}) {
    if (this.closing) throw new Error('Library closed');
    assertNamespaceName(name);
    duration(options.publishDelay ?? 0, 'publish delay');
    duration(options.minRefreshInterval ?? 0, 'refresh interval');
    const existing = this.namespaces.get(name);
    if (!Number.isSafeInteger(schema.summarySchemaVersion) || schema.summarySchemaVersion < 1)
      throw new RangeError('Invalid summary schema version');
    if (existing)
      return existing.then((namespace) => {
        if (namespace.summarySchemaVersion !== schema.summarySchemaVersion)
          throw new Error('Incompatible summary schema for namespace ' + name);
        return namespace;
      });
    const opening = this.openDocuments(name, schema, options).catch((error) => {
      this.namespaces.delete(name);
      throw error;
    });
    this.namespaces.set(name, opening);
    return opening;
  }

  private catalogSnapshot(name: string, replica: string) {
    const records = this.options.catalogCache;
    if (!records || this.readonly) return;
    return { records, key: name + '/' + replica };
  }

  private async openDocuments(name: string, schema: SyncDocuments, options: NamespaceOptions) {
    const folder = this.options.folder !== undefined;
    const lazy = this.options.lazy;
    const primary = new Catalog(
      await this.primary.client.openNamespace(name),
      schema,
      this.catalogSnapshot(name, 'folder'),
    );
    if (folder && !lazy) await primary.ns.sync({ kind: 'full', ifEmpty: true });

    const { replica, cached } = await this.openCloud({
      name,
      schema,
      options,
      primary,
      refreshPending: () => namespace.refreshPending(),
    });
    const namespace: RuntimeNamespace = new RuntimeNamespace(
      name,
      schema,
      primary,
      replica,
      this,
      folder,
      options,
      await this.assets?.open(this.scope, name),
      cached,
      this.storageVerifier(),
    );
    if (replica && !lazy) await namespace.refreshPending();
    if (!lazy && this.settings.sync.triggers.onOpen && !this.closing) namespace.requestSync();
    return namespace;
  }

  private storageVerifier() {
    if (!this.assets) return;
    const verify = () => this.verify();
    return this.options.verify ? verify : markReadOnlyVerify(verify, () => this.verify(true));
  }

  private async openCloud(input: {
    name: string;
    schema: SyncDocuments;
    options: NamespaceOptions;
    primary: Catalog;
    refreshPending: RuntimeNamespace['refreshPending'];
  }): Promise<{ cached?: Catalog; replica?: Replica }> {
    if (!this.cloud || this.options.folder === undefined) return {};
    const { name, schema, options, primary, refreshPending } = input;
    const { client } = this.cloud;
    const { target = 'cloud' } = this.options;
    const snapshot = this.catalogSnapshot(name, target);
    if (!this.options.remote) {
      return { cached: new Catalog(await client.openNamespace(name), schema, snapshot) };
    }

    const ns = await client.openNamespace(name, {
      onMissingItem: () => replica.verify('write'),
      beforeAssetWrite: () => this.verify(true),
    });
    const remote = new Catalog(ns, schema, snapshot);
    const progress = this.openSyncProgress(this.options, name, options);
    const replica = await this.createReplica(primary, remote, schema, progress, refreshPending);
    return { replica };
  }

  private openSyncProgress(storage: FolderStorage, name: string, options: NamespaceOptions) {
    const { fs, cacheFs, cacheDirectory, target = 'cloud' } = storage;
    const path = options.progressDirectory?.(target) ?? target + '/' + name;
    if (!/^[\w-]+(?:\/[\w-]+)*$/.test(path) || (path !== target && !path.startsWith(target + '/')))
      throw new Error('Invalid progress directory');
    const directory = [cacheDirectory, path, 'sync-progress'].join('/');
    return this.budget.wrap(createFsRecordStore({ fs: cacheFs ?? fs, directory }));
  }

  private async createReplica(
    primary: Catalog,
    remote: Catalog,
    schema: SyncDocuments,
    progress: LocalRecordStore,
    refreshPending: RuntimeNamespace['refreshPending'],
  ): Promise<Replica> {
    const lazy = this.options.lazy;
    let generation = lazy ? undefined : await remote.ns.replicaGeneration('local');
    let verified: AbortSignal | undefined;
    const checking = new ConnectionCheck();
    return {
      catalog: remote,
      progress,
      get generation() {
        return generation;
      },
      sync: new SynapseSync(primary.ns, remote.ns, schema, progress, () => generation),
      verify: (mode) => {
        const signal = this.signal;
        if (!mode && verified === signal && !checking.current) return Promise.resolve();
        return checking.run(signal, async () => {
          verified = undefined;
          const verify = async () => {
            await this.verify(mode === 'write');
            if (signal.aborted) throw signal.reason;
          };
          const current = await remote.prepareReplica(primary.ns, {
            signal,
            concurrency: this.concurrency,
            verify: this.options.verify ? verify : markReadOnlyVerify(verify),
          });
          if (signal.aborted) throw signal.reason;
          const replaced = generation !== undefined && current !== generation;
          generation = current;
          verified = signal;
          if (replaced && mode !== 'full' && !lazy && !this.closing) {
            this.requestSync(false);
            await refreshPending();
          }
        });
      },
    };
  }

  private each(run: (ns: RuntimeNamespace) => Promise<void>) {
    return settle(Array.from(this.namespaces.values(), async (item) => run(await item)));
  }

  sync() {
    const task = this.lifecycle.sync();
    return this.options.folder !== undefined && this.scheduler.canRefreshOffline
      ? task
      : this.scheduler.wait(task);
  }

  /** 删除前独立核对远端。宿主可在同步前及核对完成后检查恢复资料库所需的额外凭据。 */
  async ensureUploaded(verifyRecovery?: (signal: AbortSignal) => Promise<void>) {
    if (!this.options.remote || this.scheduler.blocked || this.closing)
      throw new PendingChangesError();
    return this.network.withoutBackfill(async () => {
      const signal = this.signal;
      const verifyMarker = () =>
        this.scheduler.wait(
          verifyLibrary({
            remote: this.network.storage,
            recoveryPhrase: this.options.recoveryPhrase,
          }),
        );
      // 删除确认不能在标记丢失时自动创建新库。用户仍可用正常同步重建目标。
      await verifyMarker();
      if (verifyRecovery) await this.scheduler.wait(verifyRecovery(signal));
      if (signal.aborted) throw signal.reason;
      await this.sync();
      await this.scheduler.wait(this.flush());
      // 手动同步中途提交的延迟写入没有排队任务，不能仅凭空队列允许删除。
      const namespaces = await this.scheduler.wait(Promise.all(this.namespaces.values()));
      // 其他全量同步也会更新扫描进度。只确认本轮实际核对过的版本。
      const checks = namespaces.map((namespace) => namespace.uploadCheck());
      const assertCurrent = () => {
        const { status, remaining, pending } = this.syncState;
        if (
          this.closing ||
          signal.aborted ||
          status !== 'idle' ||
          remaining ||
          pending ||
          namespaces.length === 0 ||
          namespaces.length !== this.namespaces.size ||
          checks.some((check) => !check.current())
        ) {
          throw new PendingChangesError();
        }
      };
      assertCurrent();
      await this.scheduler.wait(settle(checks.map((check) => check.verify())));
      if (verifyRecovery) await this.scheduler.wait(verifyRecovery(signal));
      await verifyMarker();
      await this.scheduler.wait(settle(checks.map((check) => check.verifyTarget())));
      await this.scheduler.wait(this.lifecycle.flushWrites());
      await this.scheduler.wait(this.flush());
      // 其他标签页或进程的写入不会更新本实例的 revision，须在所有网络请求和宿主写入后再读本地版本。
      await this.scheduler.wait(settle(checks.map((check) => check.verifySource())));
      assertCurrent();
    });
  }
  ready() {
    return this.each((ns) => ns.ready());
  }

  requestSync(reason: SyncTrigger | boolean = true) {
    if (this.closing) return;
    const { triggers } = this.settings.sync;
    if (reason === 'foreground' && !triggers.onForeground) return;
    if (reason === 'network-online' && !triggers.onReconnect) return;
    const minInterval =
      reason === 'tab'
        ? triggers.tabMinInterval
        : reason === 'foreground'
          ? triggers.minInterval
          : 0;
    void this.each(async (ns) => ns.requestSync(reason !== false, minInterval)).catch(() => {});
  }

  retrySync() {
    return this.scheduler.retry();
  }

  private updatePause() {
    if (this.closing) return;
    if (!this.interruptions && this.online && this.signal.aborted) this.network.reset();
    this.scheduler.setPaused(this.batching || this.holds > 0 || this.interruptions > 0);
  }

  /** 保留每个条目的发布任务，最后一个持有者退出时才恢复。 */
  acquireSyncPause() {
    if (this.closing) throw new Error('Library closed');
    this.holds++;
    this.updatePause();
    let released = false;
    const dispose = () => {
      if (released) return;
      released = true;
      this.holds--;
      this.updatePause();
    };
    return {
      dispose,
      resume: async (syncOnResume: boolean) => {
        if (released) return;
        try {
          if (!this.closing) await this.flush();
          if (syncOnResume && !this.closing) await this.each(async (ns) => ns.publishBatch());
        } finally {
          dispose();
        }
      },
    };
  }

  pauseSync() {
    this.paused = true;
    this.updatePause();
  }
  resumeSync() {
    this.paused = false;
    this.updatePause();
  }

  /** 批次只合并发布，已保存的本地记录不随回调失败回滚。 */
  async batch<T>(run: () => T | Promise<T>, options?: { publish: 'items' | 'full' }): Promise<T> {
    if (options?.publish === 'items') return this.lifecycle.batch(run);
    if (this.closing) throw new Error('Library closed');
    this.batches++;
    this.updatePause();
    try {
      return await run();
    } finally {
      try {
        await this.flush();
      } finally {
        this.batches--;
        this.updatePause();
      }
    }
  }

  pauseAndAbort() {
    this.interruptions++;
    this.updatePause();
    this.network.abort();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.interruptions--;
      this.updatePause();
    };
  }
  networkChanged(state: NetworkState) {
    if (!this.options.remote || this.closing) return;
    if (
      state.reconnected &&
      this.online &&
      state.online &&
      this.settings.sync.triggers.onReconnect
    ) {
      this.connection = state.type;
      this.requestSync('network-online');
      return;
    }
    this.setOnline(state.online, state.type);
  }

  setOnline(online: boolean, connection?: NetworkType) {
    if (this.closing) return;
    if (this.online === online) {
      if (connection) this.setNetworkType(connection);
      return;
    }
    this.online = online;
    this.connection = connection ?? 'unknown';
    if (!online) this.network.abort(new DOMException('Offline', 'NetworkError'));
    else if (!this.interruptions) this.network.reset();
    this.scheduler.setOnline(online);
    // 快速断开再恢复时，上一轮可能还没有收到取消结果，不能复用它。
    if (online && this.settings.sync.triggers.onReconnect) this.requestSync(false);
  }

  setNetworkType(type: NetworkType) {
    const previous = this.connection;
    this.connection = type;
    if (this.online && type === 'wifi' && previous !== 'wifi' && this.settings.download.wifiOnly)
      this.refreshDownloads((name) => this.backgroundDownloadFor(name));
  }
  setActive(active: boolean) {
    const resume = !this.active && active;
    this.active = active;
    if (resume) this.requestSync('foreground');
  }

  private refreshDownloads(changed: (name: string) => boolean) {
    if (this.closing || !this.options.remote) return;
    void this.each(async (ns) => {
      if (changed(ns.name)) ns.requestSync(false);
    }).catch(() => {});
  }

  configure(patch: RuntimeConfiguration) {
    if (this.readonly) return Promise.reject(new Error('Library is read-only'));
    if (this.closing) return Promise.reject(new Error('Library closed'));
    const update = this.preference
      .catch(() => {})
      .then(async () => {
        const previous = this.settings;
        const next = configureSettings(previous, patch);
        const changedMode = next.download.mode !== previous.download.mode;
        const changed = Object.keys(next.download.namespaces).filter(
          (name) => previous.download.namespaces[name] !== next.download.namespaces[name],
        );
        if (this.options.folder !== undefined) {
          if (changedMode)
            await this.options.preferenceStore!.write(next.download.mode === 'background');
          const stores = this.options.downloadPreferences;
          for (const name of changed)
            if (stores && Object.hasOwn(stores, name))
              await stores[name]!.write(next.download.namespaces[name] === 'background');
        }
        if (next.cache.maxBytes !== previous.cache.maxBytes)
          await this.budget.resize(next.cache.maxBytes);
        this.settings = next;
        this.downloads.configure(next.download.concurrency);
        this.scheduler.configure(next.sync);
        if (previous.sync.interval !== next.sync.interval) this.poll();
        const wifiChanged = previous.download.wifiOnly !== next.download.wifiOnly;
        if (changedMode || changed.length || wifiChanged) {
          this.refreshDownloads(
            (name) =>
              changed.includes(name) ||
              (changedMode && !Object.hasOwn(next.download.namespaces, name)) ||
              (wifiChanged && this.backgroundDownloadFor(name)),
          );
        }
      });
    this.preference = update;
    // 配置请求的调用者接收错误，不能让无效参数阻止后续批次、关闭或切库。
    void update.catch(() => {
      if (this.preference === update) this.preference = Promise.resolve();
    });
    return update;
  }

  setBackgroundDownload(enabled: boolean) {
    if (typeof enabled !== 'boolean') throw new TypeError('Invalid download mode');
    return this.configure({ download: { mode: enabled ? 'background' : 'on-demand' } });
  }

  flushPreferences() {
    return this.preference;
  }

  async flush() {
    await settle([this.preference, this.each((ns) => ns.flush())]);
  }
  async cacheSize() {
    if (this.options.cacheSize) return this.options.cacheSize();
    return (
      (await size(this.primary.local.records)) +
      (this.cloud ? await size(this.cloud.local.records) : 0)
    );
  }

  /** 只丢弃可重建的目录和传输进度。Head、未确认写入和文件夹原件不可作为缓存删除。 */
  clearCache() {
    return this.each((ns) => ns.clearCache());
  }

  /** 返回幂等撤销函数。切换失败时恢复当前资料库。 */
  async prepareClose() {
    if (this.closing) throw new Error('Library closed');
    const resume = this.pauseAndAbort();
    try {
      await this.lifecycle.flush();
      await this.flush();
    } catch (error) {
      resume();
      throw error;
    }
    this.prepared++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.prepared--;
      resume();
    };
  }

  close() {
    return (this.closing ??= this.shutdown());
  }
  private async shutdown() {
    clearInterval(this.timer);
    this.stopNetwork?.();
    this.network.abort();
    const stop = this.scheduler.stop();
    try {
      try {
        if (!this.prepared) await this.lifecycle.flush();
      } finally {
        await settle([stop, this.preference, this.each((ns) => ns.close())]);
      }
    } finally {
      await settle([
        this.primary.local.dispose(),
        ...(this.cloud ? [this.cloud.local.dispose()] : []),
      ]);
    }
  }
}
