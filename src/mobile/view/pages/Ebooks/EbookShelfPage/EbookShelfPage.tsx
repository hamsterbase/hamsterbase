import {
  DEFAULT_EBOOK_SHELF_SORT,
  normalizeEbookShelfSort,
  sortEbookShelf,
  type EbookCatalogEntry,
  type EbookId,
  type EbookShelfSort,
} from '@hamsterbase/domain';
import { ActionSheet } from '@hamsterbase-modules/ui-mobile';
import {
  ArrowDownUp,
  BookOpen,
  CircleAlert,
  Cloud,
  Ellipsis,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigationType } from 'react-router';
import { browserLocalStorage, mergeStoredPreferences } from '@/base/browser/browserPreferences';
import {
  ebookAuthorsLabel,
  ebookFileTypeLabel,
  ebookProgressLabel,
} from '@/base/ebook-reader/ebookLabels';
import { localize } from '@/base/locales/nls';
import { EbookCover } from '@/base/react/EbookCover/EbookCover';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { MOBILE_LIBRARY_PATH, mobileEbookPath } from '@/mobile/services/routes/mobileRoutes';
import { IMobileScrollRestorationService } from '@/mobile/services/scroll/mobileScrollRestorationService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { useMobileEbookImport } from '@/mobile/view/shared/ebook/useMobileEbookImport';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { ShelfSort } from './components/ShelfSort/ShelfSort';
import './ebookShelfPage.css';

const SORT_KEY = 'hamsterbase.ebookShelfSort.mobile';

function readSort(): EbookShelfSort {
  try {
    const raw = browserLocalStorage().getItem(SORT_KEY);
    return normalizeEbookShelfSort(raw && JSON.parse(raw));
  } catch {
    return DEFAULT_EBOOK_SHELF_SORT;
  }
}

export interface ShelfHistory {
  readonly key: string;
  readonly order: ReadonlyMap<EbookId, number>;
}

function revealRow(element: HTMLLIElement | null) {
  if (!element) return;
  const frame = requestAnimationFrame(() => element.scrollIntoView({ block: 'center' }));
  return () => cancelAnimationFrame(frame);
}

export function EbookShelfPage({
  history,
  remember,
}: {
  history?: ShelfHistory;
  remember(value: ShelfHistory): void;
}) {
  const ebooks = useService(IEbookService);
  const toast = useService(IMobileToastService);
  const scroll = useService(IMobileScrollRestorationService);
  const location = useLocation();
  const navigation = useNavigationType();
  useWatchEvent(ebooks.onDidChange);
  const { items, phase, error } = ebooks.getState();
  const [sort, setSort] = useState(readSort);
  const [sorting, setSorting] = useState(false);
  const [menu, setMenu] = useState<EbookId>();
  const [target, setTarget] = useState<EbookId | undefined>(() =>
    navigation === 'PUSH' ? location.state?.reveal : undefined,
  );
  const [order, setOrder] = useState(() =>
    history?.key === location.key ? history.order : undefined,
  );
  const [visibleCovers, setVisibleCovers] = useState<ReadonlySet<string>>(() => new Set());
  const [covers] = useState(
    () =>
      new IntersectionObserver(
        (entries, observer) => {
          const ids: string[] = [];
          for (const item of entries) {
            if (!item.isIntersecting) continue;
            observer.unobserve(item.target);
            const id = item.target.getAttribute('data-cover');
            if (id) ids.push(id);
          }
          if (ids.length) setVisibleCovers((previous) => new Set([...previous, ...ids]));
        },
        { rootMargin: '300px' },
      ),
  );
  const watchCover = useCallback(
    (element: HTMLAnchorElement | null) => {
      if (!element) return;
      covers.observe(element);
      return () => covers.unobserve(element);
    },
    [covers],
  );
  const importer = useMobileEbookImport({
    reveal: (id) => {
      setOrder(undefined);
      setTarget(id);
      if (target === id)
        document.getElementById('ebook-' + id)?.scrollIntoView({ block: 'center' });
    },
  });
  const rows = useMemo(() => {
    const sorted = sortEbookShelf(items, sort);
    // 从阅读页返回时沿用离开前的顺序，否则进度变化会让当前书跳出视口。
    if (order)
      sorted.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
    return sorted;
  }, [items, order, sort]);
  const rememberOrder = () => {
    if (toast.current?.variant === 'success') toast.dismiss();
    remember({ key: location.key, order: new Map(rows.map((entry, index) => [entry.id, index])) });
  };
  if (!ebooks.available) return <Navigate replace to={MOBILE_LIBRARY_PATH} />;
  const entry = menu && items.find((item) => item.id === menu);
  const changeSort = (patch: Partial<EbookShelfSort>) => {
    const next = { ...sort, ...patch };
    setOrder(undefined);
    setTarget(undefined);
    setSort(next);
    try {
      mergeStoredPreferences(SORT_KEY, patch, next);
    } catch {
      // 无痕模式下保留本次排序。
    }
  };
  const fail = (cause: unknown) => toast.show({ message: errorMessage(cause), variant: 'error' });
  const remove = async (book: EbookCatalogEntry) => {
    const undo = await ebooks.deleteEbook(book.id);
    toast.show({
      message: localize('ebook.deleted'),
      action: { label: localize('common.undo'), run: undo },
    });
  };
  return (
    <>
      <main
        className={'m-page m-ebook-shelf' + (items.length ? '' : ' has-empty')}
        ref={scroll.bindScrollContainer}
        data-testid="mobile-ebook-shelf"
      >
        <MobileTopBar
          backTo={MOBILE_LIBRARY_PATH}
          title={localize('ebook.title')}
          trailing={
            <>
              {items.length > 0 && (
                <button
                  type="button"
                  className="m-glass m-top-action"
                  aria-label={localize('mobile.sort')}
                  aria-haspopup="dialog"
                  onClick={() => setSorting(true)}
                >
                  <ArrowDownUp aria-hidden size={17} strokeWidth={1.75} />
                </button>
              )}
              <button
                type="button"
                className="m-glass m-top-action"
                data-testid="mobile-ebook-add"
                aria-label={localize('ebook.import')}
                onClick={importer.choose}
              >
                <Plus aria-hidden size={19} strokeWidth={1.75} />
              </button>
            </>
          }
        />
        {importer.input}
        {phase === 'loading' ? (
          <MobileSkeleton rows={5} />
        ) : phase === 'error' ? (
          <MobileEmptyState
            icon={<CircleAlert size={22} />}
            title={localize('ebook.loadFailed')}
            description={error}
            action={
              <button
                type="button"
                className="m-button"
                onClick={() => void ebooks.sync().catch(fail)}
              >
                {localize('common.retry')}
              </button>
            }
          />
        ) : !rows.length ? (
          <MobileEmptyState
            icon={<BookOpen size={24} strokeWidth={1.55} />}
            title={localize('ebook.empty')}
            description={localize('ebook.emptyDescription')}
            action={
              <button type="button" className="m-button is-primary" onClick={importer.choose}>
                {localize('ebook.import')}
              </button>
            }
          />
        ) : (
          <ul className="m-book-list" aria-label={localize('ebook.shelf')}>
            {rows.map((book) => (
              <li
                key={book.id}
                id={'ebook-' + book.id}
                ref={target === book.id ? revealRow : undefined}
                data-testid="mobile-ebook-row"
              >
                <Link
                  to={mobileEbookPath(book.id)}
                  onClick={rememberOrder}
                  data-cover={book.coverAsset?.id}
                  ref={
                    book.coverAsset && !visibleCovers.has(book.coverAsset.id)
                      ? watchCover
                      : undefined
                  }
                >
                  <EbookCover
                    url={
                      book.coverAsset && visibleCovers.has(book.coverAsset.id)
                        ? ebooks.coverUrl(book)
                        : undefined
                    }
                    title={book.title}
                    seed={book.id}
                    width={48}
                  />
                  <div className="m-book-summary">
                    <strong>{book.title}</strong>
                    <span>{ebookAuthorsLabel(book.authors)}</span>
                    <div className="m-book-meta">
                      {book.isFavorite && (
                        <Star
                          aria-label={localize('mobile.libraryFavorites')}
                          size={13}
                          fill="currentColor"
                        />
                      )}
                      {book.remoteOnly && (
                        <Cloud aria-label={localize('ebook.remoteOnly')} size={14} />
                      )}
                      {ebookFileTypeLabel(book.fileType)}
                      <span aria-hidden>·</span>
                      {ebookProgressLabel(book)}
                    </div>
                  </div>
                </Link>
                <button
                  type="button"
                  className="m-icon-button"
                  aria-haspopup="dialog"
                  aria-label={localize('ebook.actions')}
                  onClick={() => setMenu(book.id)}
                >
                  <Ellipsis aria-hidden size={19} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
      {importer.sheet}
      {sorting && <ShelfSort sort={sort} change={changeSort} close={() => setSorting(false)} />}
      {entry && (
        <ActionSheet
          open
          aria-label={entry.title}
          onClose={() => setMenu(undefined)}
          items={[
            {
              id: 'star',
              label: localize(entry.isFavorite ? 'ebook.removeFavorite' : 'ebook.addFavorite'),
              icon: <Star size={18} fill={entry.isFavorite ? 'currentColor' : 'none'} />,
              onSelect: () => void ebooks.updateFavorite(!entry.isFavorite, entry.id).catch(fail),
            },
            {
              id: 'delete',
              label: localize('ebook.delete'),
              icon: <Trash2 size={18} />,
              danger: true,
              onSelect: () => void remove(entry).catch(fail),
            },
          ]}
        />
      )}
    </>
  );
}
