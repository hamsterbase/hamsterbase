import { Disposable } from '@hamsterbase/foundation/lifecycle';
import { IMobileHostService, type MobileHostService } from '../host/mobileHostService';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import type { CatalogEntry } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import { isToRead } from '@/core/filter/webpageRules';
import { ToReadSnapshot } from '@/core/filter/toReadSnapshot';
import { DEFAULT_WEBPAGE_SORT, sortCatalogEntries, type WebpageSort } from '@/core/webpageSort';
import { parseHttpUrl } from '@/core/webpageUrl';
import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import {
  ISmartViewService,
  type SmartViewService,
} from '@/services/smart-view/common/smartViewService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import { IMobileRouterService, type MobileRouterService } from '../router/mobileRouterService';
import {
  MOBILE_INBOX_PATH,
  parseMobileReaderWebpageId,
  type MobileCollectionId,
} from '../routes/mobileRoutes';
import { IMobileToastService, type MobileToastService } from '../toast/mobileToastService';
import type {
  MobileBrowsingService,
  MobileCollectionCounts,
  MobileSortScope,
} from './mobileBrowsingService';

export class BrowserMobileBrowsingService extends Disposable implements MobileBrowsingService {
  declare readonly _serviceBrand: undefined;
  private inbox?: ToReadSnapshot;
  private inboxWebpages: readonly CatalogEntry[] = [];

  constructor(
    @IMobileHostService private readonly host: MobileHostService,
    @IWebpageService private readonly webpageService: WebpageService,
    @ISmartViewService private readonly smartViewService: SmartViewService,
    @IClipboardService private readonly clipboardService: ClipboardService,
    @IMobileToastService private readonly toastService: MobileToastService,
    @IMobileRouterService routerService: MobileRouterService,
  ) {
    super();
    const update = () => this.updateInbox(routerService.location.pathname);
    this._register(routerService.onDidChangeLocation(update));
    this._register(webpageService.onDidChange(update));
    this._register(smartViewService.onDidChange(update));
    update();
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

  getCollectionWebpages(collectionId: MobileCollectionId): readonly CatalogEntry[] {
    const { items } = this.webpageService.getState();
    const filtered = collectionId === 'favorites' ? items.filter((item) => item.isFavorite) : items;
    const sort = this.getSort({ kind: 'builtin', filter: collectionId });
    return sortCatalogEntries(filtered, sort);
  }

  getSort(scope: MobileSortScope): WebpageSort {
    return this.smartViewService.getState().builtinSorts[scope.filter] ?? DEFAULT_WEBPAGE_SORT;
  }

  async setSort(scope: MobileSortScope, change: Partial<WebpageSort>): Promise<void> {
    try {
      await this.smartViewService.setSort(scope, change);
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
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
