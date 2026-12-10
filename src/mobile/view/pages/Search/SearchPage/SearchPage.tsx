import { CircleAlert, LoaderCircle, Search } from 'lucide-react';
import { useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import {
  MOBILE_SEARCH_QUERY_PARAM,
  mobileSearchPath,
  type MobileReaderLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { searchHighlightTerms } from '@/mobile/view/shared/components/MobileSearchHighlight/searchHighlight';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileWebpageRow } from '@/mobile/view/shared/components/MobileWebpageRow/MobileWebpageRow';

/**
 * 移动端搜索页：搜索框位于底栏，关键词写入 URL。页面按 URL 中的关键词显示目录和本地正文的匹配结果，
 * 从阅读器返回时据此恢复。
 */
export function SearchPage() {
  const analytics = useService(IAnalyticsService);
  const webpageService = useService(IWebpageService);
  const scrollRestorationService = useService(IMobileScrollRestorationService);

  useWatchEvent(webpageService.onDidChange);
  useWatchEvent(webpageService.onDidChangeSearch);

  const [searchParams] = useSearchParams();
  const query = searchParams.get(MOBILE_SEARCH_QUERY_PARAM) ?? '';
  const highlightTerms = useMemo(() => searchHighlightTerms(query), [query]);

  const locale = getCurrentLocale();
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }),
    [locale],
  );

  const webpageState = webpageService.getState();
  const searching = query.trim().length > 0;
  const { items: results, pending, partial, supportsBody } = webpageService.search(query);
  const status = pending ? 'search.localPending' : partial ? 'search.localPartial' : undefined;

  const sessionRef = useRef({
    searched: false,
    reported: false,
    supportsBody: false,
    hasResult: false,
  });
  if (searching) {
    sessionRef.current.searched = true;
    sessionRef.current.supportsBody = supportsBody;
    sessionRef.current.hasResult = results.length > 0;
  }

  const bindContainer = useCallback(
    (node: HTMLElement | null) => {
      scrollRestorationService.bindScrollContainer(node);
      if (node !== null) return;
      const session = sessionRef.current;
      if (session.searched && !session.reported) {
        session.reported = true;
        analytics.track(ANALYTICS_EVENTS.SEARCH_USED, {
          scope: session.supportsBody ? 'fulltext' : 'metadata',
          has_result: session.hasResult,
          clicked_result: false,
        });
      }
    },
    [analytics, scrollRestorationService],
  );

  const reportSearchOpen = () => {
    const session = sessionRef.current;
    if (session.reported || !searching) return;
    session.reported = true;
    analytics.track(ANALYTICS_EVENTS.SEARCH_USED, {
      scope: supportsBody ? 'fulltext' : 'metadata',
      has_result: true,
      clicked_result: true,
    });
  };

  const readerState: MobileReaderLocationState = { backTo: mobileSearchPath(query) };
  const hasEmpty =
    !searching || (webpageState.phase !== 'loading' && results.length === 0 && !pending);

  return (
    <main
      ref={bindContainer}
      className={hasEmpty ? 'm-page has-empty' : 'm-page'}
      data-testid="mobile-search-page"
      onTouchMove={() => {
        // 拖动结果列表时收起键盘，与系统搜索列表一致。
        const focused = document.activeElement;
        if (focused instanceof HTMLInputElement) focused.blur();
      }}
    >
      <div className="m-page-header">
        <h1 className="m-page-title">{localize('mobile.search')}</h1>
      </div>

      {!searching ? (
        <MobileEmptyState
          icon={<Search size={18} strokeWidth={1.75} />}
          title={localize('search.title')}
          description={localize(supportsBody ? 'mobile.searchLocalHint' : 'mobile.searchHint')}
        />
      ) : webpageState.phase === 'loading' ? (
        <MobileSkeleton rows={4} />
      ) : results.length === 0 && !pending ? (
        <MobileEmptyState title={localize(status ?? 'search.noResults')} />
      ) : (
        <>
          {results.length > 0 ? (
            <section className="m-section m-section-list m-section-articles">
              <ul
                className="m-list m-article-list m-search-results"
                data-testid="mobile-search-results"
              >
                {results.map((webpage) => (
                  <MobileWebpageRow
                    key={webpage.id}
                    webpage={webpage}
                    snippet={webpage.snippet}
                    dateFormatter={dateFormatter}
                    readerState={readerState}
                    highlightTerms={highlightTerms}
                    onOpen={reportSearchOpen}
                  />
                ))}
              </ul>
            </section>
          ) : null}
          {/* 标题命中先显示，本地正文仍在搜索时在结果下方提示；尚无结果时提示位于顶部，避免结果出现后页面跳动。 */}
          {status ? (
            <p className="m-search-status" role="status" data-testid="mobile-search-status">
              {pending ? (
                <LoaderCircle aria-hidden className="m-spin" size={14} strokeWidth={2} />
              ) : (
                <CircleAlert aria-hidden size={14} strokeWidth={2} />
              )}
              {localize(status)}
            </p>
          ) : null}
        </>
      )}
    </main>
  );
}
