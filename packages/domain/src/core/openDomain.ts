import {
  deriveLibraryScope,
  probeObjectStorage,
  verifyLibrary,
  type ObjectStorage,
} from '@hamsterbase-modules/synapse';
import {
  createFolderLibrary,
  createRemoteLibrary,
  openOrCreateRemote,
  RuntimeLibrary,
  verifyFolderLibrary,
  type CreatedLibrary,
  type CreateFolderLibraryOptions,
  type CreateRemoteLibraryOptions,
  type NetworkState,
  type RuntimeConfiguration,
  type RuntimeLibraryOptions,
  type SyncLifecycle,
  type SyncState,
  type SyncTrigger,
  type Unsubscribe,
} from '@hamsterbase-modules/synapse/runtime';
import { resolveDomainClock, type DomainPorts, type VerifyRecoveryPort } from '../ports';
import { failedWebpageIds, PendingChangesError, toDomainSyncError } from '../model/errors';
import { ebookSyncDocuments, ebookSyncOptions } from '../model/ebook';
import { webpageSyncDocuments } from '../model/webpage';
import { EbookCore, type EbookDomain } from './ebookCore';
import { WebpageCore, type WebpageDomain } from './webpageCore';

/** 上传前先 gzip 的快照 media type；建库与打开必须一致。 */
export const SNAPSHOT_GZIP_MEDIA_TYPES = Object.freeze([
  'text/html',
  'multipart/related',
  'application/x-webarchive',
] as const);

export type DomainEbooksOption =
  | boolean
  | {
      readonly editRemoteOnly?: boolean;
      readonly progressSubdirectory?: string;
      readonly publishDelay?: number;
      readonly minRefreshInterval?: number;
    };

export interface DomainWebpagesOption {
  readonly publishDelay?: number;
  readonly minRefreshInterval?: number;
}

export type OpenDomainOptions = RuntimeLibraryOptions &
  DomainPorts & {
    readonly ebooks?: DomainEbooksOption;
    readonly webpages?: DomainWebpagesOption;
    readonly offlineBookmarkFallback?: boolean;
  };

export interface DomainSyncStatusSnapshot {
  readonly status: SyncState['status'];
  readonly activity: SyncState['activity'];
  readonly transferred: SyncState['transferred'];
  readonly error?: Error;
  readonly failedWebpageIds: readonly string[];
}

export type DomainTransferState =
  | { readonly status: 'local' }
  | {
      readonly status: 'ready' | 'pending' | 'syncing' | 'error';
      readonly error?: string;
      readonly remaining: number;
    };

export interface DomainSyncPauseHandle {
  dispose(): void;
  resume(syncOnResume: boolean): Promise<void>;
}

export interface HamsterbaseDomain {
  readonly scope: string;
  readonly signal: AbortSignal;
  readonly lifecycle: SyncLifecycle;
  readonly webpages: WebpageDomain;
  readonly ebooks?: EbookDomain;
  readonly syncState: SyncState;
  readonly transferState: DomainTransferState;
  onSyncStateChange(listener: (state: DomainSyncStatusSnapshot) => void): Unsubscribe;
  sync(): Promise<void>;
  retrySync(): Promise<void>;
  requestSync(reason?: SyncTrigger): void;
  batch<T>(run: () => Promise<T>): Promise<T>;
  flush(): Promise<void>;
  ensureUploaded(verifyRecovery?: VerifyRecoveryPort): Promise<void>;
  reconnect(remote: ObjectStorage): void;
  configure(settings: RuntimeConfiguration): Promise<void>;
  backgroundDownloadFor(namespace: 'webpages' | 'ebooks'): boolean;
  networkChanged(state: NetworkState): void;
  setOnline(online: boolean): void;
  setActive(active: boolean): void;
  acquireSyncPause(): DomainSyncPauseHandle;
  cacheSize(): Promise<number>;
  clearCache(): Promise<void>;
  prepareClose(): Promise<() => void>;
  close(): Promise<void>;
}

export function createRemoteDomainLibrary(
  options: CreateRemoteLibraryOptions,
): Promise<CreatedLibrary> {
  return createRemoteLibrary({
    gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    ...options,
  });
}

export function createFolderDomainLibrary(
  options: CreateFolderLibraryOptions,
): Promise<CreatedLibrary> {
  return createFolderLibrary({
    gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    ...options,
  });
}

export {
  deriveLibraryScope,
  openOrCreateRemote,
  probeObjectStorage,
  verifyFolderLibrary as verifyFolderDomainLibrary,
  verifyLibrary,
};

function splitOptions(options: OpenDomainOptions): {
  runtimeOptions: RuntimeLibraryOptions;
  ports: DomainPorts;
  ebooksOption: DomainEbooksOption;
  webpagesOption?: DomainWebpagesOption;
  offlineBookmarkFallback: boolean;
} {
  const {
    generateId,
    now,
    progressCache,
    verifyRecovery,
    translate,
    clientId,
    progressSaveDelayMs,
    progressCacheDelayMs,
    onUnexpectedError,
    ebooks = true,
    webpages: webpagesOption,
    offlineBookmarkFallback = false,
    ...rest
  } = options;
  const runtimeOptions: RuntimeLibraryOptions = {
    gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
    ...(rest as RuntimeLibraryOptions),
  };
  return {
    runtimeOptions,
    ports: {
      generateId,
      now,
      progressCache,
      verifyRecovery,
      translate,
      clientId,
      progressSaveDelayMs,
      progressCacheDelayMs,
      onUnexpectedError,
    },
    ebooksOption: ebooks,
    webpagesOption,
    offlineBookmarkFallback,
  };
}

export async function openDomain(options: OpenDomainOptions): Promise<HamsterbaseDomain> {
  const { runtimeOptions, ports, ebooksOption, webpagesOption, offlineBookmarkFallback } =
    splitOptions(options);
  const clock = resolveDomainClock(ports);
  const isFolderMode = 'folder' in runtimeOptions && typeof runtimeOptions.folder === 'string';
  const runtime = await RuntimeLibrary.open(runtimeOptions);

  try {
    const openEbooksPromise = (async (): Promise<EbookCore | undefined> => {
      if (ebooksOption === false) return undefined;
      const editRemoteOnly =
        typeof ebooksOption === 'object' && ebooksOption.editRemoteOnly !== undefined
          ? ebooksOption.editRemoteOnly
          : isFolderMode && Boolean(runtimeOptions.remote);
      const progressSubdir =
        typeof ebooksOption === 'object' ? ebooksOption.progressSubdirectory : undefined;
      const publishDelay =
        typeof ebooksOption === 'object' && ebooksOption.publishDelay !== undefined
          ? ebooksOption.publishDelay
          : ebookSyncOptions.publishDelay;
      const minRefreshInterval =
        typeof ebooksOption === 'object' && ebooksOption.minRefreshInterval !== undefined
          ? ebooksOption.minRefreshInterval
          : ebookSyncOptions.minRefreshInterval;
      const namespace = await runtime.openNamespace('ebooks', ebookSyncDocuments, {
        publishDelay,
        minRefreshInterval,
        ...(progressSubdir
          ? { progressDirectory: (directory: string) => directory + progressSubdir }
          : {}),
        ...(editRemoteOnly ? { editRemoteOnly: true } : {}),
      });
      return new EbookCore(namespace, clock, {
        libraryScope: runtime.scope,
        lifecycle: runtime.lifecycle,
        uploadSignal: () => runtime.signal,
        progressCache: ports.progressCache,
        clientId: ports.clientId,
        progressSaveDelayMs: ports.progressSaveDelayMs,
        progressCacheDelayMs: ports.progressCacheDelayMs,
      });
    })();

    const webpageNsOptions =
      isFolderMode || webpagesOption
        ? {
            ...(isFolderMode ? { progressDirectory: (directory: string) => directory } : {}),
            ...(webpagesOption?.publishDelay !== undefined
              ? { publishDelay: webpagesOption.publishDelay }
              : {}),
            ...(webpagesOption?.minRefreshInterval !== undefined
              ? { minRefreshInterval: webpagesOption.minRefreshInterval }
              : {}),
          }
        : undefined;

    const [webpagesNs, ebooks] = await Promise.all([
      runtime.openNamespace('webpages', webpageSyncDocuments, webpageNsOptions),
      openEbooksPromise,
    ]);

    const webpages = new WebpageCore(webpagesNs, clock, {
      offlineBookmarkFallback,
      lifecycle: runtime.lifecycle,
    });
    let closingPromise: Promise<void> | undefined;

    const toSnapshot = (state: SyncState): DomainSyncStatusSnapshot => ({
      status: state.status,
      activity: state.activity,
      transferred: state.transferred,
      error: state.error,
      failedWebpageIds: failedWebpageIds(state),
    });

    return {
      get scope() {
        return runtime.scope;
      },
      get signal() {
        return runtime.signal;
      },
      get lifecycle() {
        return runtime.lifecycle;
      },
      webpages,
      ebooks,
      get syncState() {
        return runtime.syncState;
      },
      get transferState() {
        return runtime.transferState;
      },
      onSyncStateChange(listener) {
        return runtime.onSyncStateChange((state) => listener(toSnapshot(state)));
      },
      sync: () => runtime.sync(),
      retrySync: () => runtime.retrySync(),
      requestSync: (reason) => runtime.requestSync(reason),
      batch: (run) => runtime.batch(run),
      flush: async () => {
        await runtime.lifecycle.flush();
        await runtime.flush();
      },
      async ensureUploaded(verifyRecovery = ports.verifyRecovery) {
        try {
          await runtime.lifecycle.flush();
          await runtime.flush();
          await runtime.ensureUploaded(verifyRecovery);
        } catch (error) {
          if (error instanceof PendingChangesError) throw error;
          throw toDomainSyncError(error, clock.translate, ports.onUnexpectedError);
        }
      },
      reconnect: (remote) => runtime.reconnect(remote),
      configure: (settings) => runtime.configure(settings),
      backgroundDownloadFor: (namespace) => runtime.backgroundDownloadFor(namespace),
      networkChanged: (state) => runtime.networkChanged(state),
      setOnline: (online) => runtime.setOnline(online),
      setActive: (active) => runtime.setActive(active),
      acquireSyncPause: () => runtime.acquireSyncPause(),
      cacheSize: () => runtime.cacheSize(),
      clearCache: () => runtime.clearCache(),
      prepareClose: () => runtime.prepareClose(),
      close() {
        closingPromise ??= (async () => {
          try {
            await runtime.close();
          } finally {
            ebooks?.dispose();
            webpages.dispose();
          }
        })();
        return closingPromise;
      },
    };
  } catch (error) {
    await runtime.close().catch(() => undefined);
    throw error;
  }
}
