import { localize } from '@hamsterbase/i18n';
import { observeCaughtRuntimeError } from '@hamsterbase/base';
import {
  deriveLibraryScope,
  openOrCreateRemote as ensureCloud,
  failedWebpageIds,
  openDomain,
  PendingChangesError,
  SNAPSHOT_GZIP_MEDIA_TYPES,
  type DocumentChangeScope,
  type HamsterbaseDomain,
  type NetworkState,
  type ObjectStorage,
  type RuntimeLibraryOptions,
  type SyncTrigger,
  type WebpageDomain,
} from '@hamsterbase/domain';
import { s3ConnectionConfigSchema } from './core/s3ConnectionConfigSchema';
import type { S3ConnectionConfig } from './core/storageConnection';
import type {
  BackgroundDownloadKind,
  FolderLibraryInfo,
  FolderSyncState,
} from './core/folderLibrary';
import { GoogleOAuthCancelledError, type GoogleDriveTokens } from './core/googleDrive';
import type { LocalSearchStorage } from './core/localSearchStorage';
import {
  createGoogleDriveRemote,
  findGoogleDriveLibraryManifest,
  updateGoogleDriveLibraryManifestName,
} from './createGoogleDriveRemote';
import type { EbookDocuments } from './ebookDocuments';
import type { LibraryDocuments } from './libraryDocuments';
import { createStaticGoogleDriveTokenProvider } from './googleDriveOAuth';
import { writeFolderJson, type FolderReplicaStorage } from './folderReplicaStorage';
import type { S3Transport } from './createS3Remote';
import {
  googleDriveFolderConfigSchema,
  googleDriveSyncTarget,
  type GoogleDriveFolderConfig,
  type inspectFolderLibrary,
  libraryName,
  remoteFor,
  syncTarget,
} from './folderLibraryConfig';
import { toSyncError } from './syncError';

type Source = Awaited<ReturnType<typeof inspectFolderLibrary>>;

function attachSearchIndex(
  webpages: WebpageDomain,
  searchIndex?: LocalSearchStorage,
): LibraryDocuments {
  return Object.assign(Object.create(webpages) as WebpageDomain, { searchIndex });
}

export class FolderLibrary {
  private localName: string;
  private connection?: S3ConnectionConfig;
  private googleDrive?: GoogleDriveFolderConfig;
  private tokenProvider?: ReturnType<typeof createStaticGoogleDriveTokenProvider>;
  private authorizationAttempt = 0;
  private googleDriveRemote?: ObjectStorage;
  private verifyGoogleDriveRecovery?: (signal: AbortSignal) => Promise<void>;
  private tokenWrite = Promise.resolve();
  private closed = false;
  private configurationError?: Error;
  private runtimeSignal: () => AbortSignal = () => this.domain.signal;
  private domain!: HamsterbaseDomain;
  private data!: LibraryDocuments;
  private books?: EbookDocuments;

  private constructor(
    private readonly source: Source,
    private readonly changed: (scope?: DocumentChangeScope) => void,
    private readonly transport?: S3Transport,
  ) {
    this.localName = source.config.name;
  }

  static async open(
    source: Source,
    storage: FolderReplicaStorage,
    changed: (scope?: DocumentChangeScope) => void,
    config: Pick<RuntimeLibraryOptions, 'sync' | 'cache' | 'catalogCache'>,
    transport?: S3Transport,
    searchIndex?: LocalSearchStorage,
    enableEbooks = false,
  ) {
    const instance = new FolderLibrary(source, changed, transport);
    try {
      const data = await source.fs.readFile(source.folder + '/s3.json');
      if (data) {
        instance.connection = s3ConnectionConfigSchema.parse(
          JSON.parse(new TextDecoder().decode(data)),
        );
      } else {
        const drive = await source.fs.readFile(source.folder + '/google-drive.json');
        if (drive) {
          instance.setGoogleDriveConfig(
            googleDriveFolderConfigSchema.parse(JSON.parse(new TextDecoder().decode(drive))),
          );
        }
      }
    } catch (error) {
      instance.configurationError = error as Error;
    }

    const { connection, googleDrive } = instance;
    const domain = await openDomain({
      sync: config.sync,
      cache: config.cache,
      catalogCache: config.catalogCache,
      fs: source.fs,
      folder: source.folder,
      cacheFs: storage.fs,
      cacheDirectory: storage.directory,
      cacheSize: storage.size,
      download: { mode: 'on-demand' },
      downloadPreferences: enableEbooks
        ? storage.preferenceStore
        : { webpages: storage.preferenceStore.webpages },
      recoveryPhrase: source.config.recoveryPhrase,
      gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
      verify: ensureCloud,
      target: connection
        ? 's3/' + syncTarget(connection)
        : googleDrive
          ? 'gdrive/' + googleDriveSyncTarget(googleDrive.rootId)
          : undefined,
      remote: connection
        ? (signal) => remoteFor(connection, { ...transport, maxAttempts: 1, signal })
        : googleDrive
          ? (signal) => {
              instance.runtimeSignal = signal;
              return instance.googleDriveRemote!;
            }
          : undefined,
      ebooks: enableEbooks
        ? {
            editRemoteOnly: instance.hasCloud,
            progressSubdirectory: instance.hasCloud ? '/ebooks/v1' : undefined,
          }
        : false,
      translate: localize,
      onUnexpectedError: observeCaughtRuntimeError,
    });

    instance.domain = domain;
    domain.lifecycle.register({ beforeClose: () => instance.tokenWrite });
    instance.data = attachSearchIndex(domain.webpages, searchIndex);
    instance.books = domain.ebooks;
    domain.onSyncStateChange(() => changed());
    domain.webpages.onDocumentsChanged(changed);
    return instance;
  }

  get documents() {
    return this.data;
  }
  get ebooks() {
    return this.books;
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
        signal: () => this.runtimeSignal(),
        onTokensUpdated: (updated) => this.persistGoogleDriveTokens(tokenProvider, updated),
      },
    );
    this.tokenProvider = tokenProvider;
    this.googleDriveRemote = createGoogleDriveRemote(config.rootId, tokenProvider, {
      fetch: this.transport?.fetch,
      signal: () => this.runtimeSignal(),
    });
    this.verifyGoogleDriveRecovery = async (signal) => {
      // 加密数据可在空账户重新发布，恢复短语只能从用户创建的原清单独立核验。
      const { rootId } = config;
      const manifest = await findGoogleDriveLibraryManifest(rootId, tokenProvider, {
        fetch: this.transport?.fetch,
        signal,
      });
      if (!manifest) throw new Error(localize('googleDrive.libraryMissingRemote', { rootId }));
      if (
        manifest.id !== rootId ||
        (await deriveLibraryScope(manifest.recoveryPhrase)) !== this.scope
      ) {
        throw new Error(localize('googleDrive.reauthorizeAccountMismatch'));
      }
    };
  }

  private queueTokenWrite(write: () => Promise<void>) {
    const task = this.tokenWrite.then(write);
    this.tokenWrite = task.catch(() => undefined);
    return task;
  }

  private persistGoogleDriveTokens(
    provider: ReturnType<typeof createStaticGoogleDriveTokenProvider>,
    tokens: GoogleDriveTokens,
  ): void {
    if (!this.googleDrive || this.closed || provider !== this.tokenProvider) return;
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
    void this.queueTokenWrite(async () => {
      // 刷新可能在重新授权写盘期间返回。排队执行时再确认它仍属于当前授权。
      if (provider !== this.tokenProvider) return;
      await writeFolderJson(this.source.fs, this.source.folder + '/google-drive.json', nextConfig);
    });
  }

  private get hasCloud(): boolean {
    return Boolean(this.connection || this.googleDrive);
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
      backgroundDownload: {
        webpages: this.domain.backgroundDownloadFor('webpages'),
        ebooks: this.domain.backgroundDownloadFor('ebooks'),
      },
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
  get syncState(): FolderSyncState {
    const sync = this.domain.syncState;
    if (this.configurationError) {
      return {
        status: 'error',
        error: this.configurationError.message,
        failedWebpageIds: failedWebpageIds(sync),
      };
    }
    const state = this.domain.transferState;
    return sync.error
      ? {
          ...state,
          error: toSyncError(sync.error).message,
          failedWebpageIds: failedWebpageIds(sync),
        }
      : state;
  }

  get lifecycle() {
    return this.domain.lifecycle;
  }

  async flushLocal() {
    await this.domain.flush();
  }

  async prepareClose() {
    return this.domain.prepareClose();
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
    if (gdrive && this.tokenProvider && !this.closed) {
      await updateGoogleDriveLibraryManifestName(gdrive.rootId, trimmed, this.tokenProvider, {
        fetch: this.transport?.fetch,
        signal: () => this.runtimeSignal(),
      }).catch(() => undefined);
    }
  }

  async reauthorizeGoogleDrive(tokens: GoogleDriveTokens): Promise<void> {
    if (!this.googleDrive || this.closed) {
      throw new Error(localize('folder.error.libraryClosed'));
    }
    const attempt = ++this.authorizationAttempt;
    let latestTokens = tokens;
    const tokenProvider = createStaticGoogleDriveTokenProvider(tokens, {
      fetch: this.transport?.fetch,
      signal: () => this.runtimeSignal(),
      onTokensUpdated: (updated) => {
        latestTokens = updated;
      },
    });
    const manifest = await findGoogleDriveLibraryManifest(this.googleDrive.rootId, tokenProvider, {
      fetch: this.transport?.fetch,
      signal: () => this.runtimeSignal(),
    });
    const manifestScope = manifest ? await deriveLibraryScope(manifest.recoveryPhrase) : undefined;
    if (manifest?.id !== this.googleDrive.rootId || manifestScope !== this.scope) {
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
    await this.queueTokenWrite(async () => {
      if (attempt !== this.authorizationAttempt || this.closed) {
        throw new GoogleOAuthCancelledError();
      }
      await writeFolderJson(this.source.fs, this.source.folder + '/google-drive.json', nextConfig);
      if (this.closed) return;
      this.setGoogleDriveConfig(nextConfig);
      this.domain.reconnect(this.googleDriveRemote!);
      this.changed();
    });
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

  cacheBytes() {
    return this.domain.cacheSize();
  }

  async confirmUploaded() {
    try {
      await this.domain.ensureUploaded(this.verifyGoogleDriveRecovery);
    } catch (error) {
      if (error instanceof PendingChangesError) {
        throw new Error(localize('mobile.pendingEdits'), { cause: error });
      }
      throw toSyncError(error);
    }
  }

  async setBackgroundDownload(kind: BackgroundDownloadKind, enabled: boolean) {
    if ((kind !== 'webpages' && kind !== 'ebooks') || typeof enabled !== 'boolean') {
      throw new TypeError(localize('folder.error.invalidBackgroundDownload'));
    }
    await this.domain.configure({
      download: { namespaces: { [kind]: enabled ? 'background' : 'on-demand' } },
    });
    this.changed();
  }

  acquireSyncPause() {
    return this.domain.acquireSyncPause();
  }

  syncCloud() {
    return this.hasCloud ? this.sync() : Promise.resolve();
  }

  networkChanged(state: NetworkState) {
    this.domain.networkChanged(state);
  }

  setActive(active: boolean) {
    this.domain.setActive(active);
  }

  requestSync(reason?: SyncTrigger) {
    this.domain.requestSync(reason);
  }

  batch<T>(run: () => Promise<T>) {
    return this.domain.batch(run);
  }

  ensureInitialDiskSynced() {
    return this.domain.webpages.ready();
  }

  sync() {
    return this.domain.sync().catch((error: unknown) => {
      throw toSyncError(error);
    });
  }

  createBatchImporter() {
    return this.domain.webpages.createBatchImporter();
  }

  async close() {
    this.closed = true;
    await Promise.allSettled([this.domain.close(), this.tokenWrite]);
  }
}
