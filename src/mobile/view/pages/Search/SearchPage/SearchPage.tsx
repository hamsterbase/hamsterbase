import { Search, X } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import {
  MOBILE_SEARCH_QUERY_PARAM,
  mobileSearchPath,
  type MobileReaderLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileWebpageRow } from '@/mobile/view/shared/components/MobileWebpageRow/MobileWebpageRow';

/** 移动端搜索页：关键词写入 URL，从阅读器返回时恢复目录和本地正文的匹配结果。 */
export function SearchPage() {
  const webpageService = useService(IWebpageService);
  const scrollRestorationService = useService(IMobileScrollRestorationService);

  useWatchEvent(webpageService.onDidChange);
  useWatchEvent(webpageService.onDidChangeSearch);

  const [searchParams, setSearchParams] = useSearchParams();
  // 输入框使用本地状态，避免路由异步更新打断输入法组字；URL 只用于恢复。
  const [query, setQuery] = useState(() => searchParams.get(MOBILE_SEARCH_QUERY_PARAM) ?? '');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const locale = getCurrentLocale();
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }),
    [locale],
  );

  const webpageState = webpageService.getState();
  const searching = query.trim().length > 0;
  const { items: results, pending, partial, supportsBody } = webpageService.search(query);
  const status = pending ? 'search.localPending' : partial ? 'search.localPartial' : undefined;

  const readerState: MobileReaderLocationState = { backTo: mobileSearchPath(query) };

  // 新进入搜索页时直接聚焦输入框；从阅读器带着关键词返回时不弹出键盘。
  const attachInput = useCallback((input: HTMLInputElement | null) => {
    inputRef.current = input;
    if (input && !input.value) input.focus({ preventScroll: true });
  }, []);

  const updateQuery = (next: string) => {
    setQuery(next);
    setSearchParams(next.trim() ? { [MOBILE_SEARCH_QUERY_PARAM]: next } : {}, { replace: true });
  };

  return (
    <main
      ref={scrollRestorationService.bindScrollContainer}
      className="m-page"
      data-testid="mobile-search-page"
    >
      <div className="m-page-header">
        <h1 className="m-page-title">{localize('mobile.search')}</h1>
      </div>

      <div className="m-section">
        <div className="m-search-field">
          <Search aria-hidden size={17} strokeWidth={2} />
          <input
            ref={attachInput}
            className="m-search-input"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label={localize('search.title')}
            placeholder={localize(supportsBody ? 'search.localPlaceholder' : 'search.placeholder')}
            value={query}
            data-testid="mobile-search-input"
            onChange={(event) => updateQuery(event.target.value)}
            onKeyDown={(event) => {
              // 按下键盘上的搜索键后收起键盘，便于浏览结果。
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.currentTarget.blur();
              }
            }}
          />
          {query ? (
            <button
              type="button"
              className="m-search-clear"
              aria-label={localize('mobile.searchClear')}
              data-testid="mobile-search-clear"
              onClick={() => {
                updateQuery('');
                inputRef.current?.focus({ preventScroll: true });
              }}
            >
              <X aria-hidden size={16} strokeWidth={2.2} />
            </button>
          ) : null}
        </div>
      </div>

      {!searching ? null : webpageState.phase === 'loading' ? (
        <MobileSkeleton rows={4} />
      ) : results.length === 0 ? (
        <MobileEmptyState title={localize(status ?? 'search.noResults')} />
      ) : (
        <section className="m-section">
          <ul className="m-list m-article-list" data-testid="mobile-search-results">
            {results.map((webpage) => (
              <MobileWebpageRow
                key={webpage.id}
                webpage={webpage}
                snippet={webpage.snippet}
                dateFormatter={dateFormatter}
                readerState={readerState}
              />
            ))}
          </ul>
          {status && (
            <p className="m-info-muted" role="status">
              {localize(status)}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
