import type { Event } from '@hamsterbase/foundation/event';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { CatalogEntry } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import type { ViewMatches, ViewStatus } from '@/core/filter/evaluateSmartView';
import type { SmartView } from '@/core/smartViewModels';
import type { WebpageListScope, WebpageSort } from '@/core/webpageSort';
import type { MobileCollectionId } from '../routes/mobileRoutes';

export interface MobileCollectionCounts {
  readonly all: number;
  readonly unread: number;
  readonly favorites: number;
}

export interface MobileViewPageState {
  readonly view?: SmartView;
  readonly status: ViewStatus;
  readonly ruleError?: string;
  readonly webpages: readonly CatalogEntry[];
  readonly sort: WebpageSort;
}

export interface MobileBrowsingService {
  readonly _serviceBrand: undefined;
  readonly onDidChange: Event<void>;
  getCollectionCounts(): MobileCollectionCounts;
  getInboxWebpages(): readonly CatalogEntry[];
  getCollectionWebpages(collectionId: MobileCollectionId): readonly CatalogEntry[];
  getViewMatches(): ReadonlyMap<string, ViewMatches>;
  getViewPageState(viewId: string): MobileViewPageState;
  isViewsEditing(): boolean;
  setViewsEditing(editing: boolean): void;
  getSort(scope: WebpageListScope): WebpageSort;
  setSort(scope: WebpageListScope, change: Partial<WebpageSort>): Promise<void>;
  moveView(id: string, toIndex: number): Promise<void>;
  deleteView(id: string): Promise<boolean>;
  /** 按标题、标签、域名和链接即时匹配本地目录；关键词为空时返回空列表。 */
  search(query: string): readonly CatalogEntry[];
  toggleRead(webpage: CatalogEntry): Promise<void>;
  toggleFavorite(webpage: CatalogEntry): Promise<void>;
  copyOriginalLink(url: string): Promise<void>;
  openOriginal(url: string): void;
  deleteWebpage(webpageId: WebpageId): Promise<void>;
  syncNow(): Promise<void>;
}

export const IMobileBrowsingService = createDecorator<MobileBrowsingService>(
  'hamsterbase.mobile.browsingService',
);
