import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { ArrowLeft, ArrowRight, List, Search, X } from 'lucide-react';
import { useCallback, useRef, type Ref } from 'react';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import type { EbookSearchViewModel } from '@/services/ebook/common/EbookSearchViewModel';
import './ebookSearch.css';

function focus(element: HTMLElement | null) {
  element?.setAttribute('autofocus', '');
}

export function EbookSearch({
  search,
  chapter,
  pageLabel,
  editorRef,
  resultsOpen,
  hidden,
  openToc,
  openResults,
  closeResults,
  close,
}: {
  search: EbookSearchViewModel;
  chapter?: string;
  pageLabel: string;
  editorRef: Ref<HTMLDivElement>;
  resultsOpen: boolean;
  hidden: boolean;
  openToc(): void;
  openResults(): void;
  closeResults(): void;
  close(): void;
}) {
  useWatchEvent(search.onDidChange);
  const { query, hits, searching, truncated, failed, activeIndex, session } = search;
  const scroll = useRef(0);
  const placeBars = useCallback(
    (layer: HTMLDivElement | null) => {
      if (!layer) return;
      const header = layer.querySelector('header')!;
      const footer = layer.querySelector('nav')!;
      let frame = 0;
      const place = () => {
        frame = 0;
        const hit = session.searchHitRect;
        const box = layer.getBoundingClientRect();
        const bottom = hit && hit.top + hit.height;
        const limit = Math.max(0, box.height - header.offsetHeight - footer.offsetHeight - 6);
        const above = hit && hit.top < box.top + header.offsetHeight + 4;
        const below = bottom && bottom > box.bottom - footer.offsetHeight - 4;
        header.style.transform =
          above && bottom ? 'translateY(' + Math.min(limit, bottom - box.top + 6) + 'px)' : '';
        footer.style.transform =
          below && hit && !above
            ? 'translateY(-' + Math.min(limit, box.bottom - hit.top + 6) + 'px)'
            : '';
      };
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(place);
      };
      const subscription = session.onDidChange(schedule);
      const observer = new ResizeObserver(schedule);
      observer.observe(layer);
      schedule();
      return () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        subscription.dispose();
      };
    },
    [session],
  );
  const restore = useCallback((list: HTMLDivElement | null) => {
    if (!list) return;
    const frame = requestAnimationFrame(() => {
      list.scrollTop = scroll.current;
      list.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const jump = (index: number) => {
    if (!hits[index]) return;
    search.jumpTo(index);
    closeResults();
  };
  if (!resultsOpen) {
    if (hidden) return null;
    const { current, previous, next } = search.navigation;
    const total = hits.length + (truncated ? '+' : searching ? '…' : '');
    const count =
      current < 0
        ? localize('ebook.hitTotal', { count: total })
        : localize('ebook.pageOf', { current: current + 1, total });
    return (
      <div className="m-book-match-layer" ref={placeBars}>
        <header
          className="m-book-match-bar m-book-match-header"
          data-testid="mobile-ebook-search-header"
        >
          <button type="button" aria-label={localize('ebook.toc')} onClick={openToc}>
            <List size={20} strokeWidth={1.75} />
          </button>
          <div>
            <q>
              <strong>{query.trim()}</strong>
            </q>
            <small>
              {chapter && <span>{chapter}</span>}
              {pageLabel && <span>{pageLabel}</span>}
            </small>
          </div>
          <button type="button" aria-label={localize('common.close')} onClick={close}>
            <X size={19} strokeWidth={1.75} />
          </button>
        </header>
        <nav
          className="m-book-match-bar m-book-match-footer"
          data-testid="mobile-ebook-search-dock"
        >
          <button
            type="button"
            onClick={openResults}
            aria-label={localize('ebook.allResults')}
            aria-description={count}
            aria-haspopup="dialog"
          >
            <Search size={18} strokeWidth={1.8} />
            <span>{count}</span>
          </button>
          <button type="button" onClick={() => jump(previous)} disabled={!hits[previous]}>
            <ArrowLeft size={18} strokeWidth={1.75} />
            <span>{localize('ebook.previousHit')}</span>
          </button>
          <button type="button" onClick={() => jump(next)} disabled={!hits[next]}>
            <ArrowRight size={18} strokeWidth={1.75} />
            <span>{localize('ebook.nextHit')}</span>
          </button>
        </nav>
      </div>
    );
  }
  const back = activeIndex >= 0 ? closeResults : close;
  return (
    <Sheet
      open
      placement="center"
      aria-label={localize('ebook.search')}
      onClose={back}
      className="m-book-search-layer"
      panelClassName="m-book-search-panel"
      data-testid="mobile-ebook-search"
    >
      <div ref={editorRef} className="m-book-search">
        <div className="m-book-search-field">
          <div className="m-input-box">
            <Search size={18} strokeWidth={1.65} aria-hidden />
            <input
              className="m-input"
              ref={activeIndex < 0 ? focus : undefined}
              value={query}
              placeholder={localize('ebook.searchPlaceholder')}
              aria-label={localize('ebook.search')}
              enterKeyHint="search"
              onChange={(event) => search.setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) jump(0);
              }}
            />
            {query && (
              <button
                type="button"
                className="m-dock-search-clear"
                aria-label={localize('ebook.searchClear')}
                onClick={() => search.setQuery('')}
              >
                <span className="m-dock-search-clear-dot" aria-hidden>
                  <X size={11} strokeWidth={3} />
                </span>
              </button>
            )}
          </div>
          <button
            type="button"
            className="m-top-action m-book-search-close"
            ref={activeIndex >= 0 ? focus : undefined}
            aria-label={localize('common.cancel')}
            onClick={back}
          >
            <X size={18} strokeWidth={1.8} aria-hidden />
          </button>
        </div>
        <div role="status">
          {!query.trim() ? (
            localize('ebook.searchHint')
          ) : failed ? (
            <>
              {localize('ebook.searchIncomplete')}{' '}
              <button type="button" className="m-link-button" onClick={() => search.refresh()}>
                {localize('common.retry')}
              </button>
            </>
          ) : !hits.length ? (
            localize(searching ? 'common.loading' : 'ebook.searchEmpty')
          ) : (
            localize(truncated ? 'ebook.searchLimitReached' : 'ebook.searchCount', {
              count: hits.length,
            })
          )}
        </div>
        <div
          className="m-book-hits"
          ref={restore}
          data-testid="mobile-ebook-search-results"
          onScroll={(event) => {
            scroll.current = event.currentTarget.scrollTop;
          }}
        >
          {hits.map((hit, index) => {
            const page = session.pageOf(hit.location);
            const hitChapter = session.hasPageToc
              ? undefined
              : session.chapterOf(hit.location)?.title;
            const end = hit.matchOffset + hit.matchLength;
            return (
              <button
                type="button"
                className="m-book-hit"
                data-testid="mobile-ebook-search-hit"
                key={index}
                aria-current={activeIndex === index}
                onClick={() => jump(index)}
              >
                <small>
                  {hitChapter} {page && localize('ebook.pageLabel', { page })}
                </small>
                {hit.excerpt.slice(0, hit.matchOffset)}
                <mark>{hit.excerpt.slice(hit.matchOffset, end)}</mark>
                {hit.excerpt.slice(end)}
              </button>
            );
          })}
        </div>
      </div>
    </Sheet>
  );
}
