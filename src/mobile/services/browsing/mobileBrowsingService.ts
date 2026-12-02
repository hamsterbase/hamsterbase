import type { CatalogEntry } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import type { WebpageListScope, WebpageSort } from '@/core/webpageSort';
import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { MobileCollectionId } from '../routes/mobileRoutes';

export interface MobileCollectionCounts {
  readonly all: number;
  readonly unread: number;
  readonly favorites: number;
}

/** 移动端只浏览内置列表，排序作用域不包含智能视图。 */
export type MobileSortScope = Extract<WebpageListScope, { kind: 'builtin' }>;

export interface MobileBrowsingService {
  readonly _serviceBrand: undefined;
  getCollectionCounts(): MobileCollectionCounts;
  getInboxWebpages(): readonly CatalogEntry[];
  getCollectionWebpages(collectionId: MobileCollectionId): readonly CatalogEntry[];
  getSort(scope: MobileSortScope): WebpageSort;
  setSort(scope: MobileSortScope, change: Partial<WebpageSort>): Promise<void>;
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
