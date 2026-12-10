import { useMemo } from 'react';
import { Navigate, useParams } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { ISmartViewService } from '@/services/smart-view/common/smartViewService';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import {
  isMobileCollectionId,
  MOBILE_LIBRARY_PATH,
  mobileCollectionPath,
  type MobileReaderLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileSortControl } from '@/mobile/view/shared/components/MobileSortControl/MobileSortControl';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileWebpageRow } from '@/mobile/view/shared/components/MobileWebpageRow/MobileWebpageRow';

/** 移动端资料库内置集合二级页：全部文章 / 收藏。 */
export function CollectionPage() {
  const { collectionId } = useParams();
  const webpageService = useService(IWebpageService);
  const smartViewService = useService(ISmartViewService);
  const browsingService = useService(IMobileBrowsingService);
  const scrollRestorationService = useService(IMobileScrollRestorationService);

  useWatchEvent(webpageService.onDidChange);
  useWatchEvent(smartViewService.onDidChange);

  const locale = getCurrentLocale();
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }),
    [locale],
  );

  if (!isMobileCollectionId(collectionId)) {
    return <Navigate replace to={MOBILE_LIBRARY_PATH} />;
  }

  const webpageState = webpageService.getState();
  const webpages = browsingService.getCollectionWebpages(collectionId);
  const scope = { kind: 'builtin', filter: collectionId } as const;
  const sort = browsingService.getSort(scope);
  const title = localize(collectionId === 'all' ? 'mobile.libraryAll' : 'mobile.libraryFavorites');
  const readerState: MobileReaderLocationState = { backTo: mobileCollectionPath(collectionId) };
  const hasEmpty = webpageState.phase !== 'loading' && webpages.length === 0;

  return (
    <main
      ref={scrollRestorationService.bindScrollContainer}
      className={hasEmpty ? 'm-page has-empty' : 'm-page'}
      data-testid={`mobile-collection-page-${collectionId}`}
    >
      <MobileTopBar
        backTo={MOBILE_LIBRARY_PATH}
        title={title}
        trailing={
          <MobileSortControl
            value={sort}
            onChange={(change) => void browsingService.setSort(scope, change)}
          />
        }
      />

      {webpageState.phase === 'loading' ? (
        <MobileSkeleton rows={5} />
      ) : webpages.length === 0 ? (
        <MobileEmptyState
          title={localize(
            collectionId === 'favorites' ? 'library.emptyFavorites' : 'library.empty',
          )}
        />
      ) : (
        <section className="m-section m-section-list m-section-articles">
          <ul className="m-list m-article-list" data-testid="mobile-webpage-list">
            {webpages.map((webpage) => (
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
