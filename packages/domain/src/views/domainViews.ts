import { OperationQueue, type SyncLifecycle } from '@hamsterbase-modules/synapse/runtime';
import { defaultTranslate, type DomainTranslatePort } from '../ports';
import type { EbookDomain, SavedEbook } from '../core/ebookCore';
import type { WebpageDomain, WebpageRepositoryPort } from '../core/webpageCore';
import {
  ebookCatalogEntry,
  sortEbookShelf,
  type EbookCatalogEntry,
  type EbookShelfSort,
} from '../model/ebook';
import { toDomainSyncError } from '../model/errors';
import type { EbookId, WebpageId } from '../model/ids';
import {
  DEFAULT_WEBPAGE_SORT,
  normalizeWebpageSort,
  sortCatalogEntries,
  webpageSortKey,
  type BuiltinWebpageFilter,
  type BuiltinWebpageSorts,
  type SmartView,
  type SmartViewInput,
  type ViewEdit,
  type WebpageListScope,
  type WebpageSort,
} from '../model/smartView';
import { catalogEntry, type CatalogEntry, type DocumentChangeScope } from '../model/webpage';
import { evaluateSmartView, ToReadSnapshot, type ViewMatches, type ViewStatus } from './ruleEngine';

export interface DomainReadonlyView<TSnapshot> {
  getSnapshot(): TSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface SmartViewStoreSnapshot {
  readonly ready: boolean;
  readonly syncing?: boolean;
  readonly error?: string;
  readonly views: readonly SmartView[];
  readonly builtinSorts: BuiltinWebpageSorts;
}

export interface SmartViewStore extends DomainReadonlyView<SmartViewStoreSnapshot> {
  refresh(): Promise<void>;
  createView(input: SmartViewInput): Promise<string>;
  updateView(id: string, patch: Partial<SmartViewInput>): Promise<void>;
  deleteView(id: string): Promise<void>;
  moveView(id: string, index: number): Promise<void>;
  setSort(scope: WebpageListScope, change: Partial<WebpageSort>): Promise<void>;
}

export function createSmartViewStore(options: {
  readonly webpages: Pick<WebpageRepositoryPort, 'views' | 'editView'> & {
    readonly onAnyChange?: WebpageDomain['onAnyChange'];
    readonly onDocumentsChanged: WebpageDomain['onDocumentsChanged'];
  };
  readonly lifecycle?: SyncLifecycle;
  readonly onErrorChange?: (error?: string) => void;
}): SmartViewStore {
  const listeners = new Set<() => void>();
  const operations = new OperationQueue();
  let disposed = false;
  let state: SmartViewStoreSnapshot = {
    ready: false,
    views: [],
    builtinSorts: {},
  };

  const assertNotDisposed = () => {
    if (disposed) {
      throw new Error('SmartViewStore has been disposed.');
    }
  };

  const emit = () => {
    if (disposed) return;
    for (const listener of listeners) listener();
  };

  const unbindLifecycle = options.lifecycle?.register(operations);
  const handleChange = (scope: DocumentChangeScope, source?: 'local' | 'sync') => {
    if (source === 'local') return;
    if (scope.kind === 'global' || scope.kind === 'full') {
      void refresh().catch(() => undefined);
    }
  };
  const unbindChanges = options.webpages.onAnyChange
    ? options.webpages.onAnyChange(handleChange)
    : options.webpages.onDocumentsChanged((scope) => handleChange(scope));

  async function refresh(): Promise<void> {
    if (disposed) return;
    state = { ...state, syncing: true };
    try {
      await operations.refresh(async () => {
        if (disposed) return;
        const data = await options.webpages.views();
        if (disposed) return;
        if (state.error) options.onErrorChange?.(undefined);
        state = { ready: true, syncing: false, ...data };
        emit();
      });
    } catch (error) {
      if (disposed) return;
      const message = error instanceof Error ? error.message : String(error);
      state = { ...state, syncing: false, error: message };
      emit();
      options.onErrorChange?.(message);
      throw error;
    }
  }

  async function mutate(edit: ViewEdit): Promise<string | undefined> {
    assertNotDisposed();
    return operations.enqueue(async () => {
      // 入队后切库属于正常取消，不能再写入旧资料库。
      if (disposed) throw new DOMException('Smart view edit cancelled.', 'AbortError');
      const result = await options.webpages.editView(edit);
      if (result.changed && !disposed) {
        if (state.error) options.onErrorChange?.(undefined);
        state = { ready: true, ...result.data };
        emit();
      }
      return result.created;
    });
  }

  void refresh().catch(() => undefined);

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    async createView(input) {
      return (await mutate({ kind: 'create', input }))!;
    },
    async updateView(id, patch) {
      await mutate({ kind: 'update', id, patch });
    },
    async deleteView(id) {
      await mutate({ kind: 'delete', id });
    },
    async moveView(id, index) {
      await mutate({ kind: 'move', id, index });
    },
    async setSort(scope, change) {
      await mutate({ kind: 'sort', scope, change });
    },
    dispose() {
      disposed = true;
      unbindChanges();
      unbindLifecycle?.();
      listeners.clear();
    },
  };
}

export interface EbookShelfSnapshot {
  readonly phase: 'loading' | 'ready' | 'error';
  readonly items: readonly EbookCatalogEntry[];
  readonly error?: string;
}

export interface EbookShelfView extends DomainReadonlyView<EbookShelfSnapshot> {
  readonly operations: OperationQueue;
  refresh(ready?: boolean): Promise<void>;
  applySaved(saved: SavedEbook): void;
  onDidChangeAnnotations(listener: (id: EbookId) => void): () => void;
  onDidManualSync(listener: () => void): () => void;
}

export function createEbookShelfView(options: {
  readonly ebooks: EbookDomain;
  readonly lifecycle: SyncLifecycle;
  readonly sort?: EbookShelfSort;
  readonly translate?: DomainTranslatePort;
  readonly onUnexpectedError?: (error: unknown) => void;
}): EbookShelfView {
  const translate = options.translate ?? defaultTranslate;
  const listeners = new Set<() => void>();
  const annotationListeners = new Set<(id: EbookId) => void>();
  const manualSyncListeners = new Set<() => void>();
  const annotationVersions = new Map<EbookId, string>();
  const operations = new OperationQueue();
  let disposed = false;
  let catalogReady = false;
  let state: EbookShelfSnapshot = { phase: 'loading', items: [] };

  const emit = () => {
    if (disposed) return;
    for (const listener of listeners) listener();
  };

  const overlayAndSort = (rawItems: readonly EbookCatalogEntry[]): EbookCatalogEntry[] => {
    const overlaid = rawItems.map((entry) => {
      const pending = options.ebooks.pendingReadingProgress(entry.id);
      if (!pending || pending.updatedAt <= (entry.lastReadAt ?? 0)) return entry;
      return { ...entry, ratio: pending.anchor.ratio, lastReadAt: pending.updatedAt };
    });
    return sortEbookShelf(overlaid, options.sort);
  };

  const update = (change: Partial<EbookShelfSnapshot>) => {
    if (disposed) return;
    state = {
      ...state,
      ...change,
      ...(change.items ? { items: overlayAndSort(change.items) } : {}),
    };
    emit();
  };

  const refresh = (ready = false): Promise<void> => {
    catalogReady ||= ready;
    return operations.refresh(async () => {
      if (disposed) return;
      const entries = await options.ebooks.entries();
      if (disposed) return;
      const items = entries
        .map((entry) => ebookCatalogEntry(entry, translate))
        .filter((entry) => !entry.isDeleted);
      const changed: EbookId[] = [];
      for (const entry of entries) {
        const id = entry.id as EbookId;
        const previous = annotationVersions.get(id);
        const version = entry.summaryVersion ?? String(entry.counter);
        if (previous !== undefined && previous !== version) changed.push(id);
        annotationVersions.set(id, version);
      }
      if (catalogReady || items.length) {
        update({ phase: 'ready', items, error: undefined });
      } else {
        update({ items });
      }
      for (const id of changed) {
        for (const listener of annotationListeners) listener(id);
      }
    });
  };

  const unregisterLifecycle = options.lifecycle.register({
    flush: () => operations.flush(),
    afterSync: async () => {
      if (disposed) return;
      await refresh(true);
      if (!disposed) {
        for (const listener of manualSyncListeners) listener();
      }
    },
  });
  const stopChanges = options.ebooks.onAnyChange
    ? options.ebooks.onAnyChange((_source, ready) => {
        if (!disposed) void refresh(Boolean(ready)).catch(() => undefined);
      })
    : options.ebooks.onDidChange((ready) => {
        if (!disposed) void refresh(ready).catch(() => undefined);
      });
  const stopProgressCache = options.ebooks.onDidCacheReadingProgress(() => {
    if (!disposed) update({ items: state.items });
  });

  void refresh()
    .then(async () => {
      if (disposed) return;
      await operations.flush();
      if (disposed) return;
      await options.ebooks.ready();
      if (!disposed) await refresh(true);
    })
    .catch((error: unknown) => {
      if (disposed) return;
      if (state.phase !== 'ready' && !state.items.length) {
        const localized = toDomainSyncError(error, translate, options.onUnexpectedError);
        update({ phase: 'error', error: localized.message });
      }
    });

  return {
    operations,
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    applySaved(saved) {
      if (disposed) {
        throw new Error('EbookShelfView has been disposed.');
      }
      const entry = ebookCatalogEntry(saved, translate);
      const items = state.items.filter((item) => item.id !== saved.id);
      if (!entry.isDeleted) items.push(entry);
      update({ items });
    },
    onDidChangeAnnotations(listener) {
      annotationListeners.add(listener);
      return () => {
        annotationListeners.delete(listener);
      };
    },
    onDidManualSync(listener) {
      manualSyncListeners.add(listener);
      return () => {
        manualSyncListeners.delete(listener);
      };
    },
    dispose() {
      disposed = true;
      stopProgressCache();
      stopChanges();
      unregisterLifecycle();
      listeners.clear();
      annotationListeners.clear();
      manualSyncListeners.clear();
    },
  };
}

/** 智能视图在浏览会话期间保留已命中成员，同时头部插入新匹配项，并在排序变更时对保留集重排。 */
export class SmartViewMemberLock {
  private locked?: {
    readonly viewId: string;
    readonly rule: string;
    sortKey: string;
    order: WebpageId[];
    readonly retained: Set<WebpageId>;
  };

  get isLocked(): boolean {
    return this.locked !== undefined;
  }

  reset(): void {
    this.locked = undefined;
  }

  resolve(options: {
    readonly source:
      | { readonly id: string; readonly rule: string; readonly items: readonly CatalogEntry[] }
      | undefined;
    readonly allItems: readonly CatalogEntry[];
    readonly sort: WebpageSort;
    readonly lockEnabled: boolean;
    readonly resetLock?: boolean;
    readonly activeReadingId?: WebpageId;
  }): readonly CatalogEntry[] {
    const { source, allItems, sort, lockEnabled, resetLock = false, activeReadingId } = options;
    if (!source) {
      this.locked = undefined;
      return [];
    }
    const sortKey = webpageSortKey(sort);
    if (!lockEnabled) {
      this.locked = undefined;
      return sortCatalogEntries(source.items, sort);
    }
    if (
      resetLock ||
      !this.locked ||
      this.locked.viewId !== source.id ||
      this.locked.rule !== source.rule
    ) {
      const sorted = sortCatalogEntries(source.items, sort);
      const order = sorted.map((item) => item.id);
      const retained = new Set<WebpageId>(order);
      if (activeReadingId) {
        retained.add(activeReadingId);
        if (!order.includes(activeReadingId)) order.push(activeReadingId);
      }
      this.locked = {
        viewId: source.id,
        rule: source.rule,
        sortKey,
        order,
        retained,
      };
      const byId = new Map(allItems.map((item) => [item.id, item]));
      return order.flatMap((id) => {
        const entry = byId.get(id);
        return entry ? [entry] : [];
      });
    }
    if (activeReadingId && !this.locked.retained.has(activeReadingId)) {
      this.locked.retained.add(activeReadingId);
      if (!this.locked.order.includes(activeReadingId)) {
        this.locked.order.push(activeReadingId);
      }
    }
    const newIds: WebpageId[] = [];
    for (const item of source.items) {
      if (!this.locked.retained.has(item.id)) {
        this.locked.retained.add(item.id);
        newIds.push(item.id);
      }
    }
    if (newIds.length > 0) this.locked.order.unshift(...newIds);
    const byId = new Map(allItems.map((item) => [item.id, item]));
    const visible: CatalogEntry[] = [];
    for (const id of this.locked.order) {
      const entry = byId.get(id);
      if (entry) visible.push(entry);
    }
    if (this.locked.sortKey !== sortKey) {
      const sorted = sortCatalogEntries(visible, sort);
      this.locked.sortKey = sortKey;
      this.locked.order = sorted.map((item) => item.id);
      return sorted;
    }
    return visible;
  }
}

export interface WebpageShelfViewSnapshot {
  readonly ready: boolean;
  readonly filter: BuiltinWebpageFilter;
  readonly scope: WebpageListScope;
  readonly viewStatus: ViewStatus;
  readonly viewRuleError?: string;
  readonly sort: WebpageSort;
  readonly items: readonly CatalogEntry[];
  readonly visibleItems: readonly CatalogEntry[];
  readonly viewMatches: ReadonlyMap<string, ViewMatches>;
}

export interface WebpageShelfView extends DomainReadonlyView<WebpageShelfViewSnapshot> {
  refresh(): Promise<void>;
  setScope(scope: WebpageListScope, activeReadingId?: WebpageId): void;
  setActiveReadingId(id: WebpageId | undefined): void;
}

export function createWebpageShelfView(options: {
  readonly webpages: Pick<WebpageRepositoryPort, 'entries'> & {
    readonly onAnyChange?: WebpageDomain['onAnyChange'];
    readonly onDocumentsChanged: WebpageDomain['onDocumentsChanged'];
  };
  readonly smartViews?: SmartViewStore;
  readonly lifecycle?: SyncLifecycle;
  readonly now?: () => number;
  readonly translate?: DomainTranslatePort;
}): WebpageShelfView {
  const translate = options.translate ?? defaultTranslate;
  const now = options.now ?? Date.now;
  const listeners = new Set<() => void>();
  const operations = new OperationQueue();
  const memberLock = new SmartViewMemberLock();
  let disposed = false;
  let allItems: readonly CatalogEntry[] = [];
  let catalogReady = false;
  let currentScope: WebpageListScope = { kind: 'builtin', filter: 'all' };
  let activeReadingId: WebpageId | undefined;
  let inbox: ToReadSnapshot | undefined;

  const assertNotDisposed = () => {
    if (disposed) {
      throw new Error('WebpageShelfView has been disposed.');
    }
  };

  let snapshot: WebpageShelfViewSnapshot = {
    ready: false,
    filter: 'all',
    scope: currentScope,
    viewStatus: 'ok',
    sort: DEFAULT_WEBPAGE_SORT,
    items: [],
    visibleItems: [],
    viewMatches: new Map(),
  };

  const emit = () => {
    if (disposed) return;
    for (const listener of listeners) listener();
  };

  const recompute = (scopeChanged = false) => {
    const viewState = options.smartViews?.getSnapshot();
    const views = viewState?.views ?? [];
    const viewsReady = viewState ? viewState.ready : true;
    const builtinSorts = viewState?.builtinSorts ?? {};
    const currentNow = now();
    const matches = new Map<string, ViewMatches>();
    for (const view of views) {
      matches.set(view.id, evaluateSmartView(view, allItems, currentNow, translate));
    }

    let filter: BuiltinWebpageFilter = 'all';
    let sort: WebpageSort = DEFAULT_WEBPAGE_SORT;
    let viewStatus: ViewStatus = 'ok';
    let viewRuleError: string | undefined;
    let visibleItems: readonly CatalogEntry[] = [];

    const scope = currentScope;
    if (scope.kind === 'builtin') {
      filter = scope.filter;
      memberLock.reset();
      sort = normalizeWebpageSort(builtinSorts[filter]);
      if (filter === 'unread') {
        if (scopeChanged || !inbox) {
          inbox = new ToReadSnapshot(allItems, sort, activeReadingId, currentNow);
        }
        visibleItems = inbox.update(allItems, sort);
      } else {
        inbox = undefined;
        const base = filter === 'favorites' ? allItems.filter((item) => item.isFavorite) : allItems;
        visibleItems = sortCatalogEntries(base, sort);
      }
    } else {
      inbox = undefined;
      const view = views.find((item) => item.id === scope.viewId);
      if (!view) {
        viewStatus = 'not-found';
        memberLock.reset();
      } else {
        sort = normalizeWebpageSort({ field: view.sortBy, direction: view.sortOrder });
        const matched = matches.get(view.id)!;
        viewStatus = matched.status;
        viewRuleError = matched.ruleError;
        if (matched.status === 'ok') {
          visibleItems = memberLock.resolve({
            source: { id: view.id, rule: view.rule, items: matched.items },
            allItems,
            sort,
            lockEnabled: catalogReady && viewsReady,
            resetLock: scopeChanged,
            activeReadingId,
          });
        } else {
          memberLock.reset();
        }
      }
    }

    snapshot = {
      ready: catalogReady,
      filter,
      scope: currentScope,
      viewStatus,
      viewRuleError,
      sort,
      items: allItems,
      visibleItems,
      viewMatches: matches,
    };
    emit();
  };

  async function refresh(): Promise<void> {
    await operations.refresh(async () => {
      if (disposed) return;
      const entries = await options.webpages.entries();
      if (disposed) return;
      allItems = entries
        .filter(({ summary }) => summary.isDeleted !== 1)
        .map((entry) => catalogEntry(entry, translate));
      catalogReady = true;
      recompute(false);
    });
  }

  const unbindLifecycle = options.lifecycle?.register({
    flush: () => operations.flush(),
    afterSync: () => refresh(),
  });
  const unbindDocs = options.webpages.onAnyChange
    ? options.webpages.onAnyChange(() => {
        void refresh().catch(() => undefined);
      })
    : options.webpages.onDocumentsChanged(() => {
        void refresh().catch(() => undefined);
      });
  const unbindViews = options.smartViews?.subscribe(() => recompute(false));

  void refresh().catch(() => undefined);

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    setScope(scope, nextReadingId) {
      assertNotDisposed();
      currentScope = scope;
      if (nextReadingId !== undefined) activeReadingId = nextReadingId;
      recompute(true);
    },
    setActiveReadingId(id) {
      assertNotDisposed();
      activeReadingId = id;
      recompute(false);
    },
    dispose() {
      disposed = true;
      unbindViews?.();
      unbindDocs();
      unbindLifecycle?.();
      listeners.clear();
    },
  };
}
