import type { Event } from '@hamsterbase/foundation/event';
import type { CatalogEntry } from '@/core/documentModels';
import type { SmartView } from '@/core/smartViewModels';
import type { ViewMatches, ViewStatus } from '@/core/filter/evaluateSmartView';
import type { WebpageSort } from '@/core/webpageSort';
import type {
  DesktopWebpageFilter,
  DesktopWebpageScope,
} from '@/library/services/desktop-routes/desktopRoutes';
import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface WebpageBrowsingState {
  filter: DesktopWebpageFilter;
  scope: DesktopWebpageScope;
  activeView?: SmartView;
  viewStatus: ViewStatus;
  ruleError?: string;
  /** 当前列表生效的排序方式。 */
  sort: WebpageSort;
  viewMatches: ReadonlyMap<string, ViewMatches>;
  /** 当前筛选下可见的网页，按列表顺序。 */
  webpages: readonly CatalogEntry[];
  /** 已选中的网页。已打开的网页经同步删除后仍保留其摘要，供阅读和编辑。 */
  selected?: CatalogEntry;
  /** 当前打开的网页是否已被同步删除（已从列表移除，但保留阅读视图与恢复入口）。 */
  selectedDeleted: boolean;
}

/**
 * 网页浏览：根据路由决定筛选、排序与选中的网页，把可见顺序交给列表导航，
 * 并执行列表的打开请求。只在网页库路由上生效。
 */
export interface WebpageBrowsingService {
  readonly state: Readonly<WebpageBrowsingState>;
  readonly onDidChange: Event<void>;
  setSort(change: Partial<WebpageSort>): Promise<void>;
  readonly _serviceBrand: undefined;
}

export const IWebpageBrowsingService = createDecorator<WebpageBrowsingService>(
  'hamsterbase.webpageBrowsingService',
);
