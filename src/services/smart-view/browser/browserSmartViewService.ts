import type { LibraryDocuments, ViewEdit } from '@/services/synapse/common/libraryDocuments';
import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import type { SmartViewInput } from '@/core/smartViewModels';
import type { WebpageListScope, WebpageSort } from '@/core/webpageSort';
import { ILibraryService, type LibraryService } from '@/services/library/common/libraryService';
import { ISynapseService, type SynapseService } from '@/services/synapse/common/synapseService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import type { SmartViewService, SmartViewState } from '../common/smartViewService';

export class BrowserSmartViewService extends Disposable implements SmartViewService {
  declare readonly _serviceBrand: undefined;
  private readonly changed = this._register(new Emitter<void>());
  readonly onDidChange = this.changed.event;
  private state: SmartViewState = { ready: false, views: [], builtinSorts: {} };
  private namespace?: LibraryDocuments;
  private tail = Promise.resolve();
  private readonly publishing = new Map<LibraryDocuments, { again: boolean }>();
  constructor(
    @ILibraryService private readonly library: LibraryService,
    @ISynapseService private readonly synapse: SynapseService,
    @IWebpageService webpages: WebpageService,
  ) {
    super();
    this._register(library.onDidChange(() => this.bindLibrary()));
    this._register(webpages.onDidSync(() => this.refresh()));
    this.bindLibrary();
  }
  getState() {
    return this.state;
  }
  private bindLibrary() {
    const namespace =
      this.library.getState().phase === 'ready' ? this.synapse.getSession()?.webpages : undefined;
    if (namespace === this.namespace) return;
    this.namespace = namespace;
    this.state = { ready: false, views: [], builtinSorts: {} };
    this.changed.fire();
    this.refresh();
  }
  whenLocalWritesFinish() {
    return this.tail;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.tail.then(operation);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
  private refresh() {
    const ns = this.namespace;
    if (!ns) return;
    this.state = { ...this.state, syncing: true };
    void this.enqueue(async () => {
      const data = await ns.views();
      if (ns === this.namespace) {
        this.state = { ready: true, syncing: false, ...data };
        this.changed.fire();
      }
    }).catch((error) => this.report(ns, error));
  }
  private report(ns: LibraryDocuments, error: unknown) {
    if (ns !== this.namespace) return;
    this.state = { ...this.state, syncing: false, error: errorMessage(error) };
    this.changed.fire();
    this.library.updateSyncState({ status: 'error', error: this.state.error });
  }
  private mutate(edit: ViewEdit) {
    const ns = this.namespace;
    return this.enqueue(async () => {
      if (!ns || ns !== this.namespace) throw new Error(localize('error.synapseLibraryNotOpen'));
      const result = await ns.editView(edit);
      if (result.changed && ns === this.namespace) {
        this.state = { ready: true, ...result.data };
        this.changed.fire();
        this.publish(ns);
      }
      return result.created;
    });
  }
  private publish(ns: LibraryDocuments) {
    const running = this.publishing.get(ns);
    if (running) {
      running.again = true;
      return;
    }
    const job = { again: false };
    this.publishing.set(ns, job);
    void (async () => {
      try {
        do {
          job.again = false;
          try {
            await ns.sync({ kind: 'global' });
          } catch (error) {
            this.report(ns, error);
          }
        } while (job.again && ns === this.namespace);
      } finally {
        this.publishing.delete(ns);
        if (ns === this.namespace) this.refresh();
      }
    })();
  }
  async createView(input: SmartViewInput) {
    return (await this.mutate({ kind: 'create', input }))!;
  }
  async setSort(scope: WebpageListScope, change: Partial<WebpageSort>) {
    await this.mutate({ kind: 'sort', scope, change });
  }
  async updateView(id: string, patch: Partial<SmartViewInput>) {
    await this.mutate({ kind: 'update', id, patch });
  }
  async deleteView(id: string) {
    await this.mutate({ kind: 'delete', id });
  }
  async moveView(id: string, index: number) {
    await this.mutate({ kind: 'move', id, index });
  }
}
