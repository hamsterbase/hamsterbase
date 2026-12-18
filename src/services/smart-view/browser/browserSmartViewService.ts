import {
  createSmartViewStore,
  type SmartViewInput,
  type SmartViewStore,
  type WebpageListScope,
  type WebpageSort,
} from '@hamsterbase/domain';
import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import type { LibraryDocuments } from '@hamsterbase/library';
import { ISynapseService, type SynapseService } from '@/services/synapse/common/synapseService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import type { SmartViewService, SmartViewState } from '../common/smartViewService';

export class BrowserSmartViewService extends Disposable implements SmartViewService {
  declare readonly _serviceBrand: undefined;
  private readonly changed = this._register(new Emitter<void>());
  readonly onDidChange = this.changed.event;
  private state: SmartViewState = { ready: false, views: [], builtinSorts: {} };
  private namespace?: LibraryDocuments;
  private store?: SmartViewStore;

  constructor(
    @ILibraryService private readonly library: LibraryService,
    @ISynapseService private readonly synapse: SynapseService,
    @IWebpageService private readonly webpages: WebpageService,
  ) {
    super();
    this._register({ dispose: () => this.store?.dispose() });
    this._register(library.onDidChange(() => this.bindLibrary()));
    this.bindLibrary();
  }

  getState() {
    return this.state;
  }

  private requireStore(): SmartViewStore {
    if (!this.store) throw new Error(localize('error.synapseLibraryNotOpen'));
    return this.store;
  }

  private bindLibrary() {
    const session =
      this.library.getState().phase === 'ready' ? this.synapse.getSession() : undefined;
    const namespace = session?.webpages;
    if (namespace === this.namespace) return;
    this.store?.dispose();
    this.store = undefined;
    this.namespace = namespace;
    if (!session || !namespace) {
      this.state = { ready: false, views: [], builtinSorts: {} };
      this.changed.fire();
      return;
    }
    const store = createSmartViewStore({
      webpages: {
        views: () => namespace.views(),
        editView: (edit) => namespace.editView(edit),
        onDocumentsChanged: (listener) => {
          const sub = this.webpages.onDidSync(() => listener({ kind: 'full' }));
          return () => sub.dispose();
        },
      },
      lifecycle: session.lifecycle,
      onErrorChange: (error) => {
        if (this.store !== store) return;
        this.library.updateSyncState(
          error ? { status: 'error', error } : { status: 'idle' },
          'smart-view',
        );
      },
    });
    this.store = store;
    store.subscribe(() => {
      if (this.store !== store) return;
      this.state = store.getSnapshot();
      this.changed.fire();
    });
    this.state = store.getSnapshot();
    this.changed.fire();
  }

  async createView(input: SmartViewInput) {
    return this.requireStore().createView(input);
  }
  async setSort(scope: WebpageListScope, change: Partial<WebpageSort>) {
    await this.requireStore().setSort(scope, change);
  }
  async updateView(id: string, patch: Partial<SmartViewInput>) {
    await this.requireStore().updateView(id, patch);
  }
  async deleteView(id: string) {
    await this.requireStore().deleteView(id);
  }
  async moveView(id: string, index: number) {
    await this.requireStore().moveView(id, index);
  }
}
