import { libraryId } from '@hamsterbase/domain';
import { Emitter } from '@hamsterbase/foundation/event';
import { localize } from '@/base/locales/nls';
import { type StorageConnection, parseRecoveryPhrase } from '@hamsterbase/library';
import { ISynapseService, type SynapseService } from '@/services/synapse/common/synapseService';
import type {
  CreateLibraryRequest,
  LibraryService,
  LibrarySession,
  LibraryState,
  LibrarySummary,
  LibrarySyncStateUpdate,
  OpenLibraryRequest,
  RestoreLibraryRequest,
} from '../common/libraryService';

export class BrowserLibraryService implements LibraryService {
  readonly _serviceBrand = undefined;
  private readonly changeEmitter = new Emitter<void>();
  readonly onDidChange = this.changeEmitter.event;
  private state: LibraryState = initialState();
  private session: LibrarySession | undefined;
  private operationInProgress = false;
  private documentsSync: LibrarySyncStateUpdate = { status: 'idle' };
  private viewError?: string;

  constructor(@ISynapseService private readonly synapseService: SynapseService) {}

  getState(): LibraryState {
    return this.state;
  }

  getSession(): LibrarySession | undefined {
    return this.session;
  }

  openLibrary(request: OpenLibraryRequest): Promise<LibrarySession> {
    return this.runOperation('restoring', async () => {
      const active = await this.synapseService.open(request);
      if (active.libraryScope !== request.libraryScope) {
        throw new Error(localize('error.libraryScopeMismatch'));
      }
      return this.activate(
        summaryFrom(active.libraryScope, request.createdAt, request.storage, request.name),
      );
    });
  }

  createLibrary(request: CreateLibraryRequest): Promise<LibrarySession> {
    return this.runOperation('creating', async () => {
      if (!this.synapseService.create) throw new Error(localize('error.folderWindowRequired'));
      const created = await this.synapseService.create({ storage: request.storage });
      const active = await this.synapseService.open({
        storage: request.storage,
        recoveryPhrase: created.recoveryPhrase,
      });
      if (active.libraryScope !== created.libraryScope) {
        throw new Error(localize('error.libraryScopeMismatch'));
      }
      return this.activate(
        summaryFrom(
          active.libraryScope,
          request.createdAt ?? Date.now(),
          request.storage,
          request.name,
        ),
        created.recoveryPhrase,
      );
    });
  }

  restoreLibrary(request: RestoreLibraryRequest): Promise<LibrarySession> {
    return this.runOperation('restoring', async () => {
      const recoveryPhrase = parseRecoveryPhrase(request.recoveryPhrase);
      if (!recoveryPhrase) throw new Error(localize('error.invalidRecoveryPhrase'));
      const active = await this.synapseService.open({
        storage: request.storage,
        recoveryPhrase,
      });
      return this.activate(
        summaryFrom(active.libraryScope, Date.now(), request.storage, request.name),
      );
    });
  }

  updateSyncState(
    update: LibrarySyncStateUpdate,
    source: 'documents' | 'smart-view' = 'documents',
  ): void {
    if (this.state.phase !== 'ready' || !this.state.current) return;
    if (source === 'smart-view') this.viewError = update.error;
    else this.documentsSync = update;
    // 局部读取恢复时不能把仍存在的库同步错误一并清除。
    const active =
      this.documentsSync.status === 'error' || !this.viewError
        ? this.documentsSync
        : { status: 'error', error: this.viewError };
    if (this.state.syncStatus === active.status && this.state.error === active.error) return;
    Object.assign(this.state, { syncStatus: active.status, error: active.error });
    this.changeEmitter.fire();
  }

  updateLibraryName(name: string): void {
    if (this.state.phase !== 'ready' || !this.state.current) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    const nextSummary: LibrarySummary = { ...this.state.current, name: trimmed };
    this.state = { ...this.state, current: nextSummary };
    if (this.session) {
      this.session = { ...this.session, summary: nextSummary };
    }
    this.changeEmitter.fire();
  }

  async closeLibrary(): Promise<void> {
    if (this.operationInProgress) throw new Error(localize('error.libraryBusyCannotClose'));
    await this.synapseService.close();
    this.session = undefined;
    this.setState(initialState());
  }

  private activate(summary: LibrarySummary, recoveryPhrase?: string): LibrarySession {
    this.documentsSync = { status: 'idle' };
    this.viewError = undefined;
    const session: LibrarySession = {
      libraryId: summary.id,
      summary,
      openedAt: Date.now(),
      readOnly: false,
      ...(recoveryPhrase ? { recoveryPhrase } : {}),
    };
    this.session = session;
    this.setState({
      phase: 'ready',
      readOnly: false,
      libraryId: summary.id,
      current: summary,
      syncStatus: 'idle',
    });
    return session;
  }

  private async runOperation(
    phase: 'creating' | 'restoring',
    operation: () => Promise<LibrarySession>,
  ): Promise<LibrarySession> {
    if (this.operationInProgress) throw new Error(localize('error.libraryOperationInProgress'));
    this.operationInProgress = true;
    this.session = undefined;
    this.setState({ phase, readOnly: true, syncStatus: 'idle' });
    try {
      return await operation();
    } catch (error) {
      this.setState({
        phase: 'error',
        readOnly: true,
        syncStatus: 'error',
        error: toError(error).message,
      });
      throw error;
    } finally {
      this.operationInProgress = false;
    }
  }

  private setState(state: LibraryState): void {
    this.state = state;
    this.changeEmitter.fire();
  }
}

function summaryFrom(
  scope: string,
  createdAt: number,
  storage: StorageConnection,
  name: string | undefined,
): LibrarySummary {
  return {
    id: libraryId(`library-${scope}`),
    name,
    createdAt,
    adapterId: storage.kind,
    storageName: storage.displayName,
  };
}

function initialState(): LibraryState {
  return { phase: 'unconfigured', readOnly: true, syncStatus: 'idle' };
}

function toError(value: unknown): Error {
  return value instanceof Error
    ? value
    : new Error(localize('error.unknown', { reason: String(value) }));
}
