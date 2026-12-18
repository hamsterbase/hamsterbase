import { Spinner } from '@hamsterbase-modules/ui';
import { Search, X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { cx } from '@/base/styles/cx';
import { ebookReaderStyles as styles } from '@/library/view/modules/EbookReader/styles/ebookReaderStyles';
import type { EbookSearchViewModel } from '@/services/ebook/common/EbookSearchViewModel';

export function EbookSearchPanel({
  search,
  onReturnToReader,
  emptyContent,
}: {
  readonly search: EbookSearchViewModel;
  readonly onReturnToReader: () => void;
  readonly emptyContent?: ReactNode;
}) {
  useWatchEvent(search.onDidChange);
  const { session, query, hits, searching, truncated, failed, activeIndex } = search;
  const trimmed = query.trim();
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const jumpTo = (index: number) => {
    itemRefs.current[index]?.scrollIntoView({ block: 'nearest' });
    search.jumpTo(index);
  };

  return (
    <div
      className={styles.SearchPanel}
      data-testid="ebook-search-panel"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented)
          return;
        event.preventDefault();
        event.stopPropagation();
        if (query) {
          search.setQuery('');
          search.focus();
        } else onReturnToReader();
      }}
    >
      <div className={styles.SearchField}>
        <Search aria-hidden className={styles.SearchIcon} size={14} strokeWidth={1.6} />
        <input
          ref={search.attachInput}
          type="text"
          value={query}
          placeholder={localize('ebook.searchPlaceholder')}
          aria-label={localize('ebook.search')}
          data-testid="ebook-search-input"
          className={styles.SearchInput}
          onChange={(event) => search.setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && hits.length > 0) {
              event.preventDefault();
              const next = event.shiftKey
                ? (activeIndex <= 0 ? hits.length : activeIndex) - 1
                : (activeIndex + 1) % hits.length;
              jumpTo(next);
            }
          }}
        />
        {query ? (
          <button
            type="button"
            aria-label={localize('ebook.searchClear')}
            title={localize('ebook.searchClear')}
            className={styles.SearchClear}
            onClick={() => {
              search.setQuery('');
              search.focus();
            }}
          >
            <X aria-hidden size={13} strokeWidth={1.7} />
          </button>
        ) : null}
      </div>

      {trimmed ? (
        <div className={styles.SearchStatus} role="status">
          {failed ? (
            <>
              <span>{localize('ebook.searchIncomplete')}</span>
              <button type="button" className={styles.SearchRetry} onClick={() => search.refresh()}>
                {localize('common.retry')}
              </button>
            </>
          ) : (
            <span>
              {truncated
                ? localize('ebook.searchLimitReached', { count: hits.length })
                : localize('ebook.searchCount', { count: hits.length })}
            </span>
          )}
          {searching ? <Spinner className="size-3" strokeWidth={2} /> : null}
        </div>
      ) : null}

      <div className={styles.SearchScroll}>
        {!trimmed ? (
          (emptyContent ?? <p className="hb-ebook-panel-empty">{localize('ebook.searchHint')}</p>)
        ) : hits.length === 0 && !searching && !failed ? (
          <p className="hb-ebook-panel-empty">{localize('ebook.searchEmpty')}</p>
        ) : (
          <ul className={styles.SearchResults} data-testid="ebook-search-results">
            {hits.map((hit, index) => {
              const before = hit.excerpt.slice(0, hit.matchOffset);
              const match = hit.excerpt.slice(hit.matchOffset, hit.matchOffset + hit.matchLength);
              const after = hit.excerpt.slice(hit.matchOffset + hit.matchLength);
              const page = session.pageOf(hit.location);
              const chapter = session.hasPageToc ? undefined : session.chapterOf(hit.location);
              const selected = index === activeIndex;
              return (
                <li key={`${hit.page}-${hit.matchOffset}-${index}`}>
                  <button
                    ref={(element) => {
                      itemRefs.current[index] = element;
                    }}
                    type="button"
                    aria-current={selected ? 'true' : undefined}
                    data-testid="ebook-search-hit"
                    className={cx(
                      styles.SearchHit,
                      selected ? styles.SearchHitSelected : styles.SearchHitRest,
                    )}
                    onClick={() => jumpTo(index)}
                  >
                    <span className={styles.SearchHitMeta}>
                      <span className={styles.SearchHitChapter}>{chapter?.title ?? ''}</span>
                      {page ? (
                        <span className={styles.SearchHitPage}>
                          {localize('ebook.pageLabel', { page })}
                        </span>
                      ) : null}
                    </span>
                    <span className={styles.SearchHitExcerpt}>
                      {before}
                      <mark className={styles.SearchHitMark}>{match}</mark>
                      {after}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
