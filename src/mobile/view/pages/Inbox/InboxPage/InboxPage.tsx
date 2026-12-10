import { MobileImportButton } from '@/mobile/view/shared/components/MobileImportButton/MobileImportButton';
import { useMemo } from 'react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import {
  MOBILE_INBOX_PATH,
  type MobileReaderLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileSortControl } from '@/mobile/view/shared/components/MobileSortControl/MobileSortControl';
import { MobileWebpageRow } from '@/mobile/view/shared/components/MobileWebpageRow/MobileWebpageRow';

/** 移动端默认首页「待读」：最近添加、还没打开过的网页。 */
export function InboxPage({ onImport }: { onImport(): void }) {
  const webpageService = useService(IWebpageService);
  const smartViewService = useService(ISmartViewService);
  const browsingService = useService(IMobileBrowsingService);
  const scrollRestorationService = useService(IMobileScrollRestorationService);

  useWatchEvent(webpageService.onDidChange);
  useWatchEvent(smartViewService.onDidChange);

  const webpageState = webpageService.getState();
  const counts = browsingService.getCollectionCounts();
  const unreadWebpages = browsingService.getInboxWebpages();
  const scope = { kind: 'builtin', filter: 'unread' } as const;
  const sort = browsingService.getSort(scope);

  const locale = getCurrentLocale();
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
      }),
    [locale],
  );

  const readerState: MobileReaderLocationState = { backTo: MOBILE_INBOX_PATH };
  const hasEmpty =
    webpageState.phase === 'error' ||
    (webpageState.phase !== 'loading' && unreadWebpages.length === 0);

  return (
    <main
      ref={scrollRestorationService.bindScrollContainer}
      className={hasEmpty ? 'm-page has-empty' : 'm-page'}
      data-testid="mobile-inbox-page"
    >
      <div className="m-page-header">
        <h1 className="m-page-title">{localize('mobile.inboxTitle')}</h1>
        <div className="m-page-header-actions">
          <MobileImportButton onClick={onImport} />
          <MobileSortControl
            value={sort}
            onChange={(change) => void browsingService.setSort(scope, change)}
          />
        </div>
      </div>

      {webpageState.phase === 'loading' ? (
        <MobileSkeleton rows={5} />
      ) : webpageState.phase === 'error' ? (
        <MobileEmptyState
          title={localize('library.webpageLoadFailed')}
          description={webpageState.error}
          action={
            <button
              type="button"
              className="m-button"
              onClick={() => void browsingService.syncNow()}
            >
              {localize('common.retry')}
            </button>
          }
        />
      ) : unreadWebpages.length === 0 ? (
        <MobileEmptyState
          title={localize(counts.all > 0 ? 'library.emptyUnread' : 'library.empty')}
        />
      ) : (
        <section className="m-section m-section-list m-section-articles">
          <ul className="m-list m-article-list" data-testid="mobile-webpage-list">
            {unreadWebpages.map((webpage) => (
              <MobileWebpageRow
                key={webpage.id}
                webpage={webpage}
                dateFormatter={dateFormatter}
                readerState={readerState}
              />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
