import { localize } from '@/base/locales/nls';
import { observeCaughtRuntimeError } from '@hamsterbase/base';
import {
  type GoogleDriveTokenProvider,
  type StorageConnection,
  createGoogleDriveRemote,
  createS3Remote,
} from '@hamsterbase/library';
import { createMemoryObjectStorage } from '@hamsterbase-modules/synapse/providers/object-storage/memory';
import {
  createRemoteDomainLibrary,
  deriveLibraryScope,
  failedWebpageIds,
  openDomain,
  openOrCreateRemote,
  SNAPSHOT_GZIP_MEDIA_TYPES,
  type HamsterbaseDomain,
  type LocalBackend,
  type ObjectStorage,
} from '@hamsterbase/domain';
import type {
  CreateSynapseRequest,
  CreateSynapseResult,
  OpenSynapseRequest,
  SynapseService,
  SynapseSession,
} from './synapseService';

export abstract class LocalSynapseService implements SynapseService {
  readonly _serviceBrand = undefined;
  private readonly memoryRemotes = new Map<string, ObjectStorage>();
  private session: SynapseSession | undefined;
  private domain?: HamsterbaseDomain;

  constructor(private readonly enableEbooks = false) {}

  protected abstract local(libraryScope: string): LocalBackend;
  protected googleDriveTokenProvider?(
    libraryScope: string,
    signal?: () => AbortSignal,
  ): GoogleDriveTokenProvider;
  abstract estimateLocalCacheBytes(signal: AbortSignal): Promise<number | undefined>;

  getSession(): SynapseSession | undefined {
    return this.session;
  }

  async create(request: CreateSynapseRequest): Promise<CreateSynapseResult> {
    await this.close();
    const created = await createRemoteDomainLibrary({
      remote: this.remote(request.storage),
      gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    });
    return {
      libraryScope: created.scope,
      recoveryPhrase: created.recoveryPhrase,
    };
  }

  async close(): Promise<void> {
    const domain = this.domain;
    if (!domain) return;
    // 进度写入失败可以重试。一旦正式关闭，即使释放资源失败，也不能继续返回已经关闭的会话。
    const release = await domain.prepareClose();
    try {
      await domain.close();
    } finally {
      release();
      if (this.domain === domain) {
        this.session = undefined;
        this.domain = undefined;
      }
    }
  }

  async open(request: OpenSynapseRequest): Promise<SynapseSession> {
    await this.close();
    if (!request.recoveryPhrase) throw new Error(localize('error.invalidRecoveryPhrase'));
    const libraryScope = await deriveLibraryScope(request.recoveryPhrase);
    const registered = request.libraryScope === libraryScope;
    const domain = await openDomain({
      sync: { concurrency: 6, interval: 0 },
      cache: { maxBytes: 500 * 1024 ** 2 },
      local: this.local(libraryScope),
      remote: (signal) => this.remote(request.storage, libraryScope, signal),
      verify:
        registered && request.storage.kind !== 'google-drive' ? openOrCreateRemote : undefined,
      gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
      recoveryPhrase: request.recoveryPhrase,
      ebooks: this.enableEbooks,
      translate: localize,
      onUnexpectedError: observeCaughtRuntimeError,
    });
    const session: SynapseSession = {
      libraryScope,
      webpages: domain.webpages,
      ebooks: domain.ebooks,
      uploadSignal: () => domain.signal,
      lifecycle: domain.lifecycle,
      requestSync: (reason) => domain.requestSync(reason),
      onSyncStateChange: (listener) => {
        listener({
          activity: domain.syncState.activity,
          error: domain.syncState.error,
          failedWebpageIds: failedWebpageIds(domain.syncState),
        });
        return domain.onSyncStateChange((snapshot) =>
          listener({
            activity: snapshot.activity,
            error: snapshot.error,
            failedWebpageIds: snapshot.failedWebpageIds,
          }),
        );
      },
      onDocumentsChanged: (listener) => domain.webpages.onDocumentsChanged(listener),
    };
    this.domain = domain;
    this.session = session;
    return session;
  }

  private remote(
    storage: StorageConnection,
    libraryScope?: string,
    signal?: () => AbortSignal,
  ): ObjectStorage {
    if (storage.kind === 's3') {
      return createS3Remote(storage, { signal });
    }
    if (storage.kind === 'google-drive') {
      if (!libraryScope || !this.googleDriveTokenProvider) {
        throw new Error(localize('error.invalidRecoveryPhrase'));
      }
      return createGoogleDriveRemote(
        storage.config.rootId,
        this.googleDriveTokenProvider(libraryScope, signal),
        { signal },
      );
    }
    if (storage.kind !== 'memory') throw new Error(localize('error.folderWindowRequired'));
    const remote = this.memoryRemotes.get(storage.id);
    if (remote) return remote;
    const created = createMemoryObjectStorage();
    this.memoryRemotes.set(storage.id, created);
    return created;
  }
}
