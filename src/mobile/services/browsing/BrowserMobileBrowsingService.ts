import { RunOnceScheduler } from '@hamsterbase/foundation/async';
import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import type { CatalogEntry } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import { evaluateSmartView, type ViewMatches } from '@/core/filter/evaluateSmartView';
import { ToReadSnapshot } from '@/core/filter/toReadSnapshot';
import { isToRead } from '@/core/filter/webpageRules';
import { SMART_VIEW_SCHEMA_VERSION, type SmartView } from '@/core/smartViewModels';
import {
  DEFAULT_WEBPAGE_SORT,
  normalizeWebpageSort,
  sortCatalogEntries,
  webpageSortKey,
  type WebpageListScope,
  type WebpageSort,
} from '@/core/webpageSort';
import { parseHttpUrl } from '@/core/webpageUrl';
import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import {
  ISmartViewService,
  type SmartViewService,
  type SmartViewState,
} from '@/services/smart-view/common/smartViewService';
import {
  IWebpageService,
  type WebpageService,
  type WebpageServiceState,
} from '@/services/webpage/common/webpageService';
import { IMobileHostService, type MobileHostService } from '../host/mobileHostService';
import { IMobileRouterService, type MobileRouterService } from '../router/mobileRouterService';
import {
  MOBILE_INBOX_PATH,
  MOBILE_LIBRARY_PATH,
  parseMobileReaderWebpageId,
  parseMobileViewEditId,
  parseMobileViewId,
  type MobileCollectionId,
} from '../routes/mobileRoutes';
import { IMobileToastService, type MobileToastService } from '../toast/mobileToastService';
import type {
  MobileBrowsingService,
  MobileCollectionCounts,
  MobileViewPageState,
} from './mobileBrowsingService';

export class BrowserMobileBrowsingService extends Disposable implements MobileBrowsingService {
  declare readonly _serviceBrand: undefined;
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  private readonly matchTimer = this._register(
    new RunOnceScheduler(() => {
      this.sync(true);
      this.changeEmitter.fire();
    }, 0),
  );
  private inbox?: ToReadSnapshot;
  private inboxWebpages: readonly CatalogEntry[] = [];
  private cachedItems?: WebpageServiceState['items'];
  private cachedViews?: SmartViewState;
  private viewMatches = new Map<string, ViewMatches>();
  private nextRefreshAt = Infinity;
  private viewsEditing = false;
  private lockedView?: {
    readonly viewId: string;
    readonly rule: string;
    sortKey: string;
    order: WebpageId[];
    readonly retained: Set<WebpageId>;
  };

  constructor(
    @IMobileHostService private readonly host: MobileHostService,
    @IWebpageService private readonly webpageService: WebpageService,
    @ISmartViewService private readonly smartViewService: SmartViewService,
    @IClipboardService private readonly clipboardService: ClipboardService,
    @IMobileToastService private readonly toastService: MobileToastService,
    @IMobileRouterService private readonly routerService: MobileRouterService,
  ) {
    super();
    const handleChange = () => {
      this.sync();
      this.changeEmitter.fire();
    };
    this._register(routerService.onDidChangeLocation(() => this.sync()));
    this._register(webpageService.onDidChange(handleChange));
    this._register(smartViewService.onDidChange(handleChange));
    this.sync();
  }

  getCollectionCounts(): MobileCollectionCounts {
    const { items } = this.webpageService.getState();
    let unread = 0;
    let favorites = 0;
    for (const item of items) {
      if (isToRead(item)) unread += 1;
      if (item.isFavorite) favorites += 1;
    }
    return { all: items.length, unread, favorites };
  }

  getInboxWebpages(): readonly CatalogEntry[] {
    return this.inboxWebpages;
  }

  private sync(clockTick = false): void {
    const path = this.routerService.location.pathname;
    const normalizedPath = path.replace(/\/+$/, '').toLowerCase();
    if (normalizedPath !== MOBILE_LIBRARY_PATH && parseMobileViewEditId(path) === undefined) {
      this.viewsEditing = false;
    }
    this.updateInbox(path);
    this.updateLockedViewRoute(path);
    const onViewsPage =
      normalizedPath === MOBILE_LIBRARY_PATH || parseMobileViewId(path) !== undefined;
    if (onViewsPage) {
      this.refreshViewMatches(clockTick);
    } else {
      this.matchTimer.cancel();
    }
  }

  private updateInbox(path: string): void {
    if (path !== MOBILE_INBOX_PATH && !parseMobileReaderWebpageId(path)) {
      this.inbox = undefined;
      this.inboxWebpages = [];
      return;
    }
    const { items, catalogReady } = this.webpageService.getState();
    const sort = this.getSort({ kind: 'builtin', filter: 'unread' });
    if (!this.inbox && path === MOBILE_INBOX_PATH && catalogReady) {
      this.inbox = new ToReadSnapshot(items, sort);
    }
    if (this.inbox) this.inboxWebpages = this.inbox.update(items, sort, true);
  }

  private updateLockedViewRoute(path: string): void {
    const routeViewId = parseMobileViewId(path);
    if (!routeViewId && !parseMobileReaderWebpageId(path)) {
      this.lockedView = undefined;
      return;
    }
    if (routeViewId && this.lockedView && this.lockedView.viewId !== routeViewId) {
      this.lockedView = undefined;
    }
  }

  private refreshViewMatches(clockTick = false): void {
    const items = this.webpageService.getState().items;
    const viewsState = this.smartViewService.getState();
    const now = Date.now();
    const catalogChanged = items !== this.cachedItems || viewsState !== this.cachedViews;
    const expired = this.nextRefreshAt <= now;
    if (!catalogChanged && !clockTick && !expired) {
      this.scheduleMatchTimer(now);
      return;
    }
    this.cachedItems = items;
    this.cachedViews = viewsState;

    const nextMatches = new Map<string, ViewMatches>();
    let refreshAt = Infinity;
    for (const view of viewsState.views) {
      const previous = this.viewMatches.get(view.id);
      const viewExpired = previous?.refreshAt !== undefined && previous.refreshAt <= now;
      const next =
        !previous || catalogChanged || viewExpired ? evaluateSmartView(view, items, now) : previous;
      nextMatches.set(view.id, next);
      refreshAt = Math.min(refreshAt, next.refreshAt ?? Infinity);
    }
    this.viewMatches = nextMatches;
    this.nextRefreshAt = refreshAt;
    this.scheduleMatchTimer(now);
  }

  private scheduleMatchTimer(now = Date.now()): void {
    const path = this.routerService.location.pathname;
    const onViewsPage =
      path.replace(/\/+$/, '').toLowerCase() === MOBILE_LIBRARY_PATH ||
      parseMobileViewId(path) !== undefined;
    if (onViewsPage && Number.isFinite(this.nextRefreshAt)) {
      this.matchTimer.schedule(Math.max(0, this.nextRefreshAt - now));
    } else {
      this.matchTimer.cancel();
    }
  }

  isViewsEditing(): boolean {
    return this.viewsEditing;
  }

  setViewsEditing(editing: boolean): void {
    if (this.viewsEditing === editing) return;
    this.viewsEditing = editing;
    this.changeEmitter.fire();
  }

  getViewMatches(): ReadonlyMap<string, ViewMatches> {
    this.refreshViewMatches();
    return this.viewMatches;
  }

  getViewPageState(viewId: string): MobileViewPageState {
    this.refreshViewMatches();
    const webpageState = this.webpageService.getState();
    const viewsState = this.smartViewService.getState();
    const view = viewsState.views.find((candidate) => candidate.id === viewId);
    const sort = this.getSort({ kind: 'view', viewId });
    if (!view) {
      if (this.lockedView?.viewId === viewId) this.lockedView = undefined;
      return { status: 'not-found', webpages: [], sort };
    }
    const matches = this.viewMatches.get(view.id) ?? evaluateSmartView(view, webpageState.items);
    if (matches.status !== 'ok') {
      if (this.lockedView?.viewId === viewId) this.lockedView = undefined;
      return {
        view,
        status: matches.status,
        ruleError: matches.ruleError,
        webpages: [],
        sort,
      };
    }
    const webpages = this.resolveLockedViewItems(
      view,
      matches.items,
      webpageState,
      viewsState.ready,
      sort,
    );
    return { view, status: 'ok', webpages, sort };
  }

  /** 在视图页与阅读器之间往返时保留已命中的网页顺序，避免已读/取消收藏导致返回时列表跳动。 */
  private resolveLockedViewItems(
    view: SmartView,
    matchedItems: readonly CatalogEntry[],
    webpageState: WebpageServiceState,
    viewsReady: boolean,
    sort: WebpageSort,
  ): readonly CatalogEntry[] {
    const pathname = this.routerService.location.pathname;
    const onViewRoute =
      parseMobileViewId(pathname) === view.id ||
      (parseMobileReaderWebpageId(pathname) !== undefined && this.lockedView?.viewId === view.id);
    if (!onViewRoute || !viewsReady || webpageState.phase === 'loading') {
      if (!onViewRoute && this.lockedView?.viewId === view.id) this.lockedView = undefined;
      return sortCatalogEntries(matchedItems, sort);
    }
    const sortKey = webpageSortKey(sort);
    if (
      !this.lockedView ||
      this.lockedView.viewId !== view.id ||
      this.lockedView.rule !== view.rule
    ) {
      const sorted = sortCatalogEntries(matchedItems, sort);
      const order = sorted.map((item) => item.id);
      this.lockedView = {
        viewId: view.id,
        rule: view.rule,
        sortKey,
        order,
        retained: new Set(order),
      };
      return sorted;
    }
    const newIds: WebpageId[] = [];
    for (const item of matchedItems) {
      if (!this.lockedView.retained.has(item.id)) {
        this.lockedView.retained.add(item.id);
        newIds.push(item.id);
      }
    }
    const byId = new Map(webpageState.items.map((item) => [item.id, item]));
    if (this.lockedView.sortKey !== sortKey) {
      this.lockedView.order.unshift(...newIds);
      const visible = this.lockedView.order.flatMap((id) => {
        const entry = byId.get(id);
        return entry ? [entry] : [];
      });
      const sorted = sortCatalogEntries(visible, sort);
      this.lockedView.sortKey = sortKey;
      this.lockedView.order = sorted.map((item) => item.id);
      return sorted;
    }
    if (newIds.length > 0) {
      const newSet = new Set(newIds);
      const existingIds = new Set(this.lockedView.order);
      const sortedCandidates = sortCatalogEntries(
        webpageState.items.filter((item) => existingIds.has(item.id) || newSet.has(item.id)),
        sort,
      );
      // 按新成员在当前排序中的后继位置插入，不打乱既有暂留成员的相对顺序。
      for (let i = sortedCandidates.length - 1; i >= 0; i -= 1) {
        const id = sortedCandidates[i]!.id;
        if (!newSet.has(id)) continue;
        let anchorIndex = Infinity;
        for (let j = i + 1; j < sortedCandidates.length; j += 1) {
          const idx = this.lockedView.order.indexOf(sortedCandidates[j]!.id);
          if (idx >= 0 && idx < anchorIndex) anchorIndex = idx;
        }
        if (Number.isFinite(anchorIndex)) this.lockedView.order.splice(anchorIndex, 0, id);
        else this.lockedView.order.push(id);
      }
    }
    const visible: CatalogEntry[] = [];
    for (const id of this.lockedView.order) {
      const entry = byId.get(id);
      if (entry) visible.push(entry);
    }
    return visible;
  }

  getCollectionWebpages(collectionId: MobileCollectionId): readonly CatalogEntry[] {
    const { items } = this.webpageService.getState();
    const filtered = collectionId === 'favorites' ? items.filter((item) => item.isFavorite) : items;
    const sort = this.getSort({ kind: 'builtin', filter: collectionId });
    return sortCatalogEntries(filtered, sort);
  }

  getSort(scope: WebpageListScope): WebpageSort {
    if (scope.kind === 'view') {
      const view = this.smartViewService
        .getState()
        .views.find((candidate) => candidate.id === scope.viewId);
      return normalizeWebpageSort(
        view ? { field: view.sortBy, direction: view.sortOrder } : undefined,
      );
    }
    return this.smartViewService.getState().builtinSorts[scope.filter] ?? DEFAULT_WEBPAGE_SORT;
  }

  async setSort(scope: WebpageListScope, change: Partial<WebpageSort>): Promise<void> {
    if (scope.kind === 'view') {
      const view = this.smartViewService
        .getState()
        .views.find((candidate) => candidate.id === scope.viewId);
      if (!view || view.schemaVersion > SMART_VIEW_SCHEMA_VERSION) return;
    }
    try {
      await this.smartViewService.setSort(scope, change);
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  }

  async moveView(id: string, toIndex: number): Promise<void> {
    try {
      await this.smartViewService.moveView(id, toIndex);
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  }

  async deleteView(id: string): Promise<boolean> {
    try {
      await this.smartViewService.deleteView(id);
      return true;
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
      return false;
    }
  }

  search(query: string): readonly CatalogEntry[] {
    return this.webpageService.search(query).items;
  }

  async toggleRead(webpage: CatalogEntry): Promise<void> {
    try {
      await this.webpageService.updateReadState(!webpage.isRead, webpage.id);
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
      throw cause;
    }
  }

  async toggleFavorite(webpage: CatalogEntry): Promise<void> {
    const next = !webpage.isFavorite;
    try {
      await this.webpageService.updateFavorite(next, webpage.id);
      this.toastService.show({
        message: localize(next ? 'mobile.favorited' : 'mobile.unfavorited'),
        variant: 'success',
      });
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
      throw cause;
    }
  }

  async copyOriginalLink(url: string): Promise<void> {
    const parsed = parseHttpUrl(url);
    if (!parsed) return;
    try {
      await this.clipboardService.writeText(parsed);
      this.toastService.show({ message: localize('webpage.urlCopied'), variant: 'success' });
    } catch (cause) {
      this.toastService.show({
        message: `${localize('webpage.copyUrlFailed')}：${errorMessage(cause)}`,
        variant: 'error',
      });
    }
  }

  openOriginal(url: string): void {
    const parsed = parseHttpUrl(url);
    if (!parsed) return;
    this.host.openExternal(parsed);
  }

  async deleteWebpage(webpageId: WebpageId): Promise<void> {
    try {
      const undo = await this.webpageService.deleteWebpage(webpageId);
      this.toastService.show({
        message: localize('webpage.deleted'),
        variant: 'info',
        action: {
          label: localize('common.undo'),
          run: async () => {
            await undo();
            this.toastService.show({ message: localize('webpage.restored'), variant: 'success' });
          },
        },
      });
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
      throw cause;
    }
  }

  async syncNow(): Promise<void> {
    try {
      await this.webpageService.sync();
      this.toastService.show({ message: localize('mobile.syncSuccess'), variant: 'success' });
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  }
}
