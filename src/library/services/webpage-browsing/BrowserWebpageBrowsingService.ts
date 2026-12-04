import {
  ISmartViewService,
  type SmartViewService,
} from '@/services/smart-view/common/smartViewService';
import { evaluateSmartView, type ViewMatches } from '@/core/filter/evaluateSmartView';
import { ToReadSnapshot } from '@/core/filter/toReadSnapshot';
import { SMART_VIEW_SCHEMA_VERSION, type SmartView } from '@/core/smartViewModels';
import {
  DEFAULT_WEBPAGE_SORT,
  normalizeWebpageSort,
  sortCatalogEntries,
  webpageSortKey,
  type WebpageSort,
} from '@/core/webpageSort';
import { Emitter } from '@hamsterbase/foundation/event';
import { RunOnceScheduler } from '@hamsterbase/foundation/async';
import type { CatalogEntry } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import {
  IWebpageService,
  type WebpageService,
  type WebpageServiceState,
} from '@/services/webpage/common/webpageService';
import { Disposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import {
  IWebpageListNavigationService,
  type WebpageListNavigationService,
} from '@/library/services/webpage-list/common/webpageListNavigationService';
import {
  DESKTOP_WEBPAGES_LIBRARY_PATH,
  desktopWebpageListPath,
  desktopWebpagePath,
  getDesktopWebpageScope,
} from '@/library/services/desktop-routes/desktopRoutes';
import { ILayoutService, type LayoutService } from '@/library/workbench/layout/layoutService';
import {
  INavigationService,
  type NavigationLocation,
  type NavigationService,
} from '@/library/workbench/navigation/navigationService';
import type { WebpageBrowsingService, WebpageBrowsingState } from './webpageBrowsingService';

export class BrowserWebpageBrowsingService extends Disposable implements WebpageBrowsingService {
  declare readonly _serviceBrand: undefined;
  private readonly current: WebpageBrowsingState = {
    filter: 'all',
    scope: { kind: 'builtin', filter: 'all' },
    viewStatus: 'ok',
    sort: DEFAULT_WEBPAGE_SORT,
    viewMatches: new Map(),
    webpages: [],
    selectedDeleted: false,
  };
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  get state(): Readonly<WebpageBrowsingState> {
    return this.current;
  }
  private views?: ReturnType<SmartViewService['getState']>;
  private readonly matchTimer = this._register(new RunOnceScheduler(() => this.sync(true), 0));
  private scopeChanged = true;
  private onRoute = false;
  private routeWebpageId: string | undefined;
  private routeNeedsOpen = false;
  private inbox?: ToReadSnapshot;
  private reportedIds: readonly string[] = [];
  private reportedSelectedId: string | undefined;
  private items: WebpageServiceState['items'] | undefined;
  private lockedView?: {
    readonly viewId: string;
    readonly rule: string;
    sortKey: string;
    order: WebpageId[];
    readonly retained: Set<WebpageId>;
  };

  constructor(
    @ISmartViewService private readonly smartViews: SmartViewService,
    @IWebpageService private readonly webpageService: WebpageService,
    @INavigationService private readonly navigationService: NavigationService,
    @IWebpageListNavigationService
    private readonly listNavigation: WebpageListNavigationService,
    @ILayoutService private readonly layoutService: LayoutService,
  ) {
    super();
    this._register(
      navigationService.onDidChangeLocation(() => this.route(navigationService.location)),
    );
    this._register(smartViews.onDidChange(() => this.sync()));
    this._register(webpageService.onDidChange(() => this.sync()));
    this._register(
      toDisposable(
        listNavigation.onDidRequestOpen((webpageId) => {
          if (this.onRoute) {
            this.navigationService.navigate(desktopWebpagePath(webpageId, this.current.scope));
          }
        }),
      ),
    );
    this.route(navigationService.location);
  }

  private route(location: NavigationLocation): void {
    const onRoute =
      location.pathname === DESKTOP_WEBPAGES_LIBRARY_PATH ||
      location.pathname.startsWith(`${DESKTOP_WEBPAGES_LIBRARY_PATH}/`);
    const leaving = this.onRoute && !onRoute;
    this.onRoute = onRoute;
    if (leaving) this.leave();
    const segment = location.pathname.slice(DESKTOP_WEBPAGES_LIBRARY_PATH.length + 1);
    const routeWebpageId = onRoute && segment ? decodeURIComponent(segment) : undefined;
    this.routeNeedsOpen = Boolean(routeWebpageId);
    const scope = getDesktopWebpageScope(location.search);
    if (desktopWebpageListPath(scope) !== desktopWebpageListPath(this.current.scope)) {
      this.scopeChanged = true;
      this.lockedView = undefined;
      this.inbox = undefined;
      this.current.scope = scope;
    }
    this.current.filter = scope.kind === 'builtin' ? scope.filter : 'all';
    if (onRoute && routeWebpageId !== this.routeWebpageId) {
      this.routeWebpageId = routeWebpageId;
      // 后退到已移出「待读」的网页时，重新计算列表把它包含进来。
      if (
        this.current.filter === 'unread' &&
        routeWebpageId &&
        !this.inbox?.contains(routeWebpageId)
      ) {
        this.inbox = undefined;
        this.scopeChanged = true;
      }
      this.listNavigation.setOpened(routeWebpageId);
    }
    this.sync();
  }

  /** 离开网页库：重置列表导航，并恢复页面内区域的默认状态。 */
  private leave(): void {
    const wasDeleted = this.current.selectedDeleted;
    this.lockedView = undefined;
    this.inbox = undefined;
    this.routeWebpageId = undefined;
    this.reportedIds = [];
    this.reportedSelectedId = undefined;
    this.listNavigation.reset();
    this.layoutService.reset([desktopParts.details, desktopParts.webpageList]);
    if (wasDeleted || this.webpageService.getState().info.phase === 'loading')
      void this.webpageService.select(undefined).catch(() => undefined);
  }

  async setSort(change: Partial<WebpageSort>): Promise<void> {
    const { scope, activeView } = this.current;
    if (
      scope.kind === 'view' &&
      (!activeView || activeView.schemaVersion > SMART_VIEW_SCHEMA_VERSION)
    )
      return;
    await this.smartViews.setSort(scope, change);
  }

  private resolveSort(active: SmartView | undefined): WebpageSort {
    const scope = this.current.scope;
    if (scope.kind === 'view') {
      return normalizeWebpageSort(
        active ? { field: active.sortBy, direction: active.sortOrder } : undefined,
      );
    }
    return this.smartViews.getState().builtinSorts[scope.filter] ?? DEFAULT_WEBPAGE_SORT;
  }

  private sync(clockTick = false): void {
    const state = this.webpageService.getState();
    const { filter } = this.current;
    const previousPages = this.current.webpages;
    const views = this.smartViews.getState();
    const catalogChanged = state.items !== this.items || views !== this.views;
    const needsLock =
      this.onRoute &&
      ((this.current.scope.kind === 'view' && !this.lockedView) ||
        (filter === 'unread' && !this.inbox && state.catalogReady)) &&
      views.ready &&
      state.phase !== 'loading';
    const enteringScope = this.scopeChanged || needsLock;
    const matchesChanged =
      (catalogChanged || enteringScope || clockTick) &&
      this.refreshViewMatches(views.views, state.items, catalogChanged, enteringScope);
    const itemsChanged = catalogChanged || enteringScope || matchesChanged;
    if (itemsChanged) {
      this.scopeChanged = false;
      this.views = views;
      this.items = state.items;
      const scope = this.current.scope;
      const active =
        scope.kind === 'view' ? views.views.find((view) => view.id === scope.viewId) : undefined;
      const matches = active && this.current.viewMatches.get(active.id);
      const sort = this.resolveSort(active);
      this.current.activeView = active;
      this.current.viewStatus = matches?.status ?? (scope.kind === 'view' ? 'not-found' : 'ok');
      this.current.ruleError = matches?.ruleError;
      this.current.sort = sort;
      let visible: readonly CatalogEntry[];
      if (scope.kind === 'view') {
        const source =
          active && matches?.status === 'ok'
            ? { id: active.id, rule: active.rule, items: matches.items }
            : undefined;
        visible = this.resolveLockedItems(source, state, views.ready, sort);
      } else if (filter === 'unread') {
        // 刷新页面或后退时，正在阅读的网页即使已打开过也留在列表中。
        const snapshot = this.inbox ?? new ToReadSnapshot(state.items, sort, this.routeWebpageId);
        if (this.onRoute && views.ready && state.catalogReady) this.inbox = snapshot;
        visible = snapshot.update(state.items, sort);
      } else {
        this.lockedView = undefined;
        visible = sortCatalogEntries(
          filter === 'favorites' ? state.items.filter((item) => item.isFavorite) : state.items,
          sort,
        );
      }
      this.current.webpages = visible;
    }
    const webpages = this.current.webpages;
    const listedSelected = webpages.find((webpage) => webpage.id === state.selectedId);
    const preservedDeleted =
      !listedSelected &&
      state.selectedId !== undefined &&
      state.deletedSelected?.id === state.selectedId &&
      (!this.onRoute || this.routeWebpageId === state.selectedId)
        ? state.deletedSelected
        : undefined;
    const draftSelected =
      !listedSelected &&
      !preservedDeleted &&
      state.draft !== undefined &&
      state.draft.id === state.selectedId
        ? state.draft.entry
        : undefined;
    const selected = listedSelected ?? preservedDeleted ?? draftSelected;
    const selectedDeleted = Boolean(preservedDeleted);
    if (
      itemsChanged ||
      selected !== this.current.selected ||
      selectedDeleted !== this.current.selectedDeleted
    ) {
      this.current.selected = selected;
      this.current.selectedDeleted = selectedDeleted;
      this.changeEmitter.fire();
    }
    if (!this.onRoute) return;
    const ids = webpages.map((webpage) => webpage.id);
    const listSelectedId = selectedDeleted ? undefined : state.selectedId;
    if (!this.sameIds(ids) || listSelectedId !== this.reportedSelectedId) {
      this.reportedIds = ids;
      this.reportedSelectedId = listSelectedId;
      this.listNavigation.setItems(ids, listSelectedId);
    }
    if (this.current.viewStatus === 'not-found') {
      if (views.ready && state.phase === 'ready')
        this.navigationService.navigate(desktopWebpageListPath(), { replace: true });
      return;
    }
    this.followRoute(state, webpages, previousPages);
  }

  private refreshViewMatches(
    views: readonly SmartView[],
    items: readonly CatalogEntry[],
    catalogChanged: boolean,
    enteringScope: boolean,
  ): boolean {
    const now = Date.now();
    const matches = new Map<string, ViewMatches>();
    let refreshAt = Infinity;
    let membershipChanged = false;
    for (const view of views) {
      const previous = this.current.viewMatches.get(view.id);
      const expired =
        previous?.refreshAt !== undefined && (enteringScope || previous.refreshAt <= now);
      const next =
        !previous || catalogChanged || expired ? evaluateSmartView(view, items, now) : previous;
      if (
        !catalogChanged &&
        expired &&
        (next.items.length !== previous.items.length ||
          next.items.some((item, index) => item !== previous.items[index]))
      ) {
        membershipChanged = true;
      }
      matches.set(view.id, next);
      refreshAt = Math.min(refreshAt, next.refreshAt ?? Infinity);
    }
    this.current.viewMatches = matches;
    if (Number.isFinite(refreshAt)) {
      this.matchTimer.schedule(Math.max(0, refreshAt - Date.now()));
    } else this.matchTimer.cancel();
    return membershipChanged;
  }

  /** 智能视图保留已命中的成员，同时接纳新匹配的网页。 */
  private resolveLockedItems(
    source:
      | { readonly id: string; readonly rule: string; readonly items: readonly CatalogEntry[] }
      | undefined,
    state: WebpageServiceState,
    viewsReady: boolean,
    sort: WebpageSort,
  ): readonly CatalogEntry[] {
    if (!source) {
      this.lockedView = undefined;
      return [];
    }
    const sortKey = webpageSortKey(sort);
    if (!this.onRoute || !viewsReady || state.phase === 'loading') {
      this.lockedView = undefined;
      return sortCatalogEntries(source.items, sort);
    }
    if (
      !this.lockedView ||
      this.lockedView.viewId !== source.id ||
      this.lockedView.rule !== source.rule
    ) {
      const sorted = sortCatalogEntries(source.items, sort);
      const order = sorted.map((item) => item.id);
      this.lockedView = {
        viewId: source.id,
        rule: source.rule,
        sortKey,
        order,
        retained: new Set(order),
      };
      return sorted;
    }
    const newIds: WebpageId[] = [];
    for (const item of source.items) {
      if (!this.lockedView.retained.has(item.id)) {
        this.lockedView.retained.add(item.id);
        newIds.push(item.id);
      }
    }
    if (newIds.length > 0) this.lockedView.order.unshift(...newIds);
    const byId = new Map(state.items.map((item) => [item.id, item]));
    const visible: CatalogEntry[] = [];
    for (const id of this.lockedView.order) {
      const entry = byId.get(id);
      if (entry) visible.push(entry);
    }
    if (this.lockedView.sortKey !== sortKey) {
      const sorted = sortCatalogEntries(visible, sort);
      this.lockedView.sortKey = sortKey;
      this.lockedView.order = sorted.map((item) => item.id);
      return sorted;
    }
    return visible;
  }

  /** 无指定网页时优先打开本地可读的第一条，避免只浏览清单就下载正文。 */
  private followRoute(
    state: WebpageServiceState,
    webpages: readonly CatalogEntry[],
    previousPages: readonly CatalogEntry[],
  ): void {
    if (!state.catalogReady || state.phase === 'loading' || state.phase === 'error') return;
    // 正在阅读尚未入库的临时剪藏草稿时保持当前阅读视图，直到用户保存或主动切换其他网页。
    if (state.draft && state.selectedId === state.draft.id && !this.routeWebpageId) return;
    // 已打开的网页经同步删除后仍保留当前路由和阅读位置。
    if (this.current.selectedDeleted && this.routeWebpageId === state.selectedId) return;
    const filter = this.current.scope;
    if (!this.routeWebpageId) {
      const next =
        webpages.find((page) => page.id === state.selectedId) ??
        webpages.find((page) => !page.remoteOnly);
      if (next) {
        this.navigationService.navigate(desktopWebpagePath(next.id, filter), {
          replace: true,
          state: 'auto',
        });
        return;
      }
    }
    const item = webpages.find((candidate) => candidate.id === this.routeWebpageId);
    if (this.routeWebpageId && !item) {
      const index = previousPages.findIndex((page) => page.id === this.routeWebpageId);
      const next = index >= 0 ? webpages[Math.min(index, webpages.length - 1)] : webpages[0];
      this.navigationService.navigate(
        next && !next.remoteOnly
          ? desktopWebpagePath(next.id, filter)
          : desktopWebpageListPath(filter),
        { replace: true, state: 'auto' },
      );
      return;
    }
    const entry = state.items.find((candidate) => candidate.id === item?.id);
    if (entry && (this.routeNeedsOpen || state.selectedId !== entry.id)) {
      this.routeNeedsOpen = false;
      this.webpageService.open(
        entry.id,
        this.navigationService.location.state === 'auto' ? 'auto' : 'user',
      );
    } else if (!entry && state.selectedId) {
      void this.webpageService.select(undefined).catch(() => undefined);
    }
  }

  private sameIds(ids: readonly string[]): boolean {
    return (
      ids.length === this.reportedIds.length && ids.every((id, i) => id === this.reportedIds[i])
    );
  }
}
