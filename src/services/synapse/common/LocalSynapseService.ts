import { localize } from '@/base/locales/nls';
import type { GoogleDriveTokenProvider } from '@/core/googleDrive';
import { SNAPSHOT_GZIP_MEDIA_TYPES, type StorageConnection } from '@/core/storageConnection';
import { createGoogleDriveRemote } from './createGoogleDriveRemote';
import { createS3Remote } from './createS3Remote';
import type {
  CreateSynapseRequest,
  CreateSynapseResult,
  OpenSynapseRequest,
  SynapseService,
  SynapseSession,
} from './synapseService';
import {
  createLibrary,
  deriveLibraryScope,
  openLibrary,
  type LibraryClient,
  type LocalBackend,
  type ObjectStorage,
} from '@hamsterbase-vendor/synapse';
import { createMemoryLocalBackend } from '@hamsterbase-vendor/synapse/providers/local-backend/memory';
import { createMemoryObjectStorage } from '@hamsterbase-vendor/synapse/providers/object-storage/memory';
import { SynapseLibraryDocuments } from './SynapseLibraryDocuments';

export abstract class LocalSynapseService implements SynapseService {
  readonly _serviceBrand = undefined;
  private readonly memoryRemotes = new Map<string, ObjectStorage>();
  private session: SynapseSession | undefined;
  private localBackend: LocalBackend | undefined;

  protected abstract local(libraryScope: string): LocalBackend;
  protected googleDriveTokenProvider?(libraryScope: string): GoogleDriveTokenProvider;
  abstract estimateLocalCacheBytes(signal: AbortSignal): Promise<number | undefined>;

  getSession(): SynapseSession | undefined {
    return this.session;
  }

  async create(request: CreateSynapseRequest): Promise<CreateSynapseResult> {
    await this.close();
    const local = createMemoryLocalBackend();
    try {
      const created = await createLibrary({
        providers: { local, remote: this.remote(request.storage) },
        gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
      });
      return {
        libraryScope: await deriveLibraryScope(created.recoveryPhrase),
        recoveryPhrase: created.recoveryPhrase,
      };
    } finally {
      await local.dispose();
    }
  }

  async close(): Promise<void> {
    this.session = undefined;
    const localBackend = this.localBackend;
    this.localBackend = undefined;
    await localBackend?.dispose();
  }

  async open(request: OpenSynapseRequest): Promise<SynapseSession> {
    await this.close();
    if (!request.recoveryPhrase) throw new Error(localize('error.invalidRecoveryPhrase'));
    const libraryScope = await deriveLibraryScope(request.recoveryPhrase);
    const local = this.local(libraryScope);
    try {
      const options = {
        providers: { local, remote: this.remote(request.storage, libraryScope) },
        recoveryPhrase: request.recoveryPhrase,
        gzipMediaTypes: SNAPSHOT_GZIP_MEDIA_TYPES,
      } as const;
      const library: LibraryClient = await openLibrary(options);
      const webpages = await library.openNamespace('webpages');
      const session: SynapseSession = {
        libraryScope,
        webpages: new SynapseLibraryDocuments(webpages, false, {
          scope: libraryScope,
          records: local.records,
        }),
      };
      this.localBackend = local;
      this.session = session;
      return session;
    } catch (error) {
      await local.dispose().catch(() => undefined);
      throw error;
    }
  }

  private remote(storage: StorageConnection, libraryScope?: string): ObjectStorage {
    if (storage.kind === 's3') {
      return createS3Remote(storage);
    }
    if (storage.kind === 'google-drive') {
      if (!libraryScope || !this.googleDriveTokenProvider) {
        throw new Error(localize('error.invalidRecoveryPhrase'));
      }
      return createGoogleDriveRemote(
        storage.config.rootId,
        this.googleDriveTokenProvider(libraryScope),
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
