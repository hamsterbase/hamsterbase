import { Emitter } from '@hamsterbase/foundation/event';
import { localize } from '@/base/locales/nls';
import type { MobileLibraryStorage } from '@/mobile/services/host/mobileHostService';
import type { MobileHost } from '@/platform/mobile-host/common/mobileHost';
import { authorizeGoogleDrive } from '@/services/synapse/common/googleDriveOAuth';
import { FolderLibrary } from '@/services/synapse/common/FolderLibrary';
import { inspectFolderLibrary } from '@/services/synapse/common/folderLibraryConfig';
import { folderReplicaStorage } from '@/services/synapse/common/folderReplicaStorage';
import type { DocumentChangeScope } from '@/services/synapse/common/libraryDocuments';
import { mobileS3Transport } from '@/services/synapse/common/mobileS3Transport';
import type { SynapseService, SynapseSession } from '@/services/synapse/common/synapseService';
import type { PrivateLibraryEntry } from './privateLibraryRegistry';

export class MobileWebviewSynapseService implements SynapseService, MobileLibraryStorage {
  readonly _serviceBrand = undefined;
  private library?: FolderLibrary;
  private session?: SynapseSession;
  private readonly changes = new Emitter<void>();
  private readonly documents = new Emitter<DocumentChangeScope>();
  readonly onDidChange = this.changes.event;
  readonly onDocumentsChanged = this.documents.event;

  constructor(
    private readonly host: MobileHost,
    private readonly entry: PrivateLibraryEntry,
    readonly deleteLibrary: () => Promise<void>,
    private readonly onRenamed?: (name: string) => Promise<void>,
  ) {}

  get synced() {
    return this.entry.synced;
  }
  get syncProvider() {
    return (
      this.entry.syncProvider ??
      (this.library?.info.googleDriveTarget ? 'google-drive' : this.entry.synced ? 's3' : undefined)
    );
  }
  get googleDriveTarget() {
    return this.library?.info.googleDriveTarget;
  }
  get libraryName() {
    return this.library?.info.name ?? this.entry.name;
  }
  get syncState() {
    return this.library?.syncState ?? { status: 'local' as const };
  }
  get backgroundDownload() {
    return this.library?.info.backgroundDownload ?? false;
  }
  get connectionExport() {
    if (this.syncProvider !== 's3') return undefined;
    return {
      qr: async () => this.instance.connectionQr(),
      load: async () => this.instance.connectionDetails(),
    };
  }
  private get instance() {
    if (!this.library) throw new Error(localize('folder.error.libraryClosed'));
    return this.library;
  }
  getSession() {
    return this.session;
  }
  async open() {
    const files = this.host.files;
    const source = await inspectFolderLibrary('libraries/' + this.entry.libraryId, files);
    if (source.scope !== this.entry.scope) throw new Error(localize('folder.error.markerMismatch'));
    const replica = 'replicas/' + this.entry.libraryId;
    this.library = await FolderLibrary.open(
      source,
      folderReplicaStorage(files, replica, () => files.size(replica)),
      (scope) => {
        if (scope) this.documents.fire(scope);
        this.changes.fire();
      },
      (callback) => {
        const timer = setInterval(callback, 60_000);
        return () => clearInterval(timer);
      },
      mobileS3Transport(this.host),
      this.host.searchIndex?.bind(this.host, this.entry.libraryId),
    );
    this.session = { libraryScope: this.library.scope, webpages: this.library.documents };
    return this.session;
  }
  async size() {
    const [library, replica] = await Promise.all([
      this.host.files.size('libraries/' + this.entry.libraryId),
      this.instance.cacheBytes(),
    ]);
    return library + replica;
  }
  async estimateLocalCacheBytes() {
    return this.instance.cacheBytes();
  }
  sync() {
    return this.library?.sync() ?? Promise.resolve();
  }
  setBackgroundDownload(enabled: boolean) {
    return this.instance.setBackgroundDownload(enabled);
  }
  async renameLibrary(name: string) {
    await this.instance.renameLocal(name);
    await this.onRenamed?.(this.instance.info.name);
    this.changes.fire();
  }
  async reauthorizeGoogleDrive(signal?: AbortSignal) {
    const transport = mobileS3Transport(this.host);
    const tokens = await authorizeGoogleDrive({
      fetch: transport.fetch,
      openExternal: (url) => this.host.openExternal(url),
      signal,
    });
    await this.instance.reauthorizeGoogleDrive(tokens);
    this.changes.fire();
  }
  flushPreferences() {
    return this.instance.flushPreferences();
  }
  async confirmDeletion() {
    // 同时核对登记与磁盘，配置损坏或缺失时也不能当作纯本地库静默删除。
    if (
      this.synced ||
      this.instance.info.syncTarget ||
      this.instance.info.googleDriveTarget ||
      this.instance.syncState.status === 'error'
    )
      await this.instance.confirmUploaded();
  }
  pauseAndAbortCloud() {
    return this.library?.pauseAndAbortCloud();
  }
  async close() {
    this.session = undefined;
    await this.library?.close();
    this.library = undefined;
  }
}
