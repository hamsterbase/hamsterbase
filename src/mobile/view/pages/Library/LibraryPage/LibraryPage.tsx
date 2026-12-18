import { MobileImportButton } from '@/mobile/view/shared/components/MobileImportButton/MobileImportButton';
import { BookOpen, BookMarked, ChevronRight, Star } from 'lucide-react';
import { Link } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { MOBILE_EBOOKS_PATH, mobileCollectionPath } from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { MobileLibraryViewsSection } from './components/MobileLibraryViewsSection/MobileLibraryViewsSection';

/** 移动端「资料库」目录页：汇总内置列表（全部/收藏）与智能视图。 */
export function LibraryPage({ onImport }: { onImport(): void }) {
  const webpageService = useService(IWebpageService);
  const browsingService = useService(IMobileBrowsingService);
  const scrollRestorationService = useService(IMobileScrollRestorationService);

  useWatchEvent(webpageService.onDidChange);

  const ebooks = useService(IEbookService);
  useWatchEvent(ebooks.onDidChange);
  const shelf = ebooks.getState();
  const counts = browsingService.getCollectionCounts();

  return (
    <main
      ref={scrollRestorationService.bindScrollContainer}
      className="m-page"
      data-testid="mobile-library-page"
    >
      <div className="m-page-header">
        <h1 className="m-page-title">{localize('mobile.tabLibrary')}</h1>
        <MobileImportButton onClick={onImport} />
      </div>

      <section className="m-section m-nav-section">
        <div className="m-nav-list" data-testid="mobile-library-collections">
          <Link
            to={mobileCollectionPath('all')}
            className="m-nav-row"
            data-testid="mobile-collection-all"
          >
            <span className="m-nav-row-icon" aria-hidden>
              <BookOpen size={18} strokeWidth={1.65} />
            </span>
            <div className="m-nav-row-body">
              <div className="m-nav-row-title">{localize('mobile.libraryAll')}</div>
            </div>
            <span className="m-nav-row-trailing">
              <span className="m-nav-row-count">{counts.all}</span>
              <ChevronRight
                aria-hidden
                size={16}
                strokeWidth={1.65}
                className="m-nav-row-chevron"
              />
            </span>
          </Link>

          <Link
            to={mobileCollectionPath('favorites')}
            className="m-nav-row"
            data-testid="mobile-collection-favorites"
          >
            <span className="m-nav-row-icon" aria-hidden>
              <Star size={18} strokeWidth={1.65} />
            </span>
            <div className="m-nav-row-body">
              <div className="m-nav-row-title">{localize('mobile.libraryFavorites')}</div>
            </div>
            <span className="m-nav-row-trailing">
              <span className="m-nav-row-count">{counts.favorites}</span>
              <ChevronRight
                aria-hidden
                size={16}
                strokeWidth={1.65}
                className="m-nav-row-chevron"
              />
            </span>
          </Link>
          {ebooks.available && (
            <Link
              to={MOBILE_EBOOKS_PATH}
              className="m-nav-row"
              data-testid="mobile-collection-ebooks"
            >
              <span className="m-nav-row-icon" aria-hidden>
                <BookMarked size={18} strokeWidth={1.65} />
              </span>
              <div className="m-nav-row-body">
                <div className="m-nav-row-title">{localize('ebook.title')}</div>
              </div>
              <span className="m-nav-row-trailing">
                {shelf.phase === 'ready' && (
                  <span className="m-nav-row-count">{shelf.items.length}</span>
                )}
                <ChevronRight
                  aria-hidden
                  size={16}
                  strokeWidth={1.65}
                  className="m-nav-row-chevron"
                />
              </span>
            </Link>
          )}
        </div>
      </section>

      <MobileLibraryViewsSection />
    </main>
  );
}
