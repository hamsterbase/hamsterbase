import {
  DEFAULT_EBOOK_SHELF_SORT,
  normalizeEbookShelfSort,
  sortEbookShelf,
  type EbookCatalogEntry,
  type EbookId,
  type EbookShelfSort,
} from '@hamsterbase/domain';
import { Divider, EmptyState, Spinner } from '@hamsterbase-modules/ui';
import { BookOpen, CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { browserLocalStorage, mergeStoredPreferences } from '@/base/browser/browserPreferences';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@hamsterbase/base';
import { desktopEbookPath } from '@/library/services/desktop-routes/desktopRoutes';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { IEbookService, type EbookServiceState } from '@/services/ebook/common/ebookService';
import { EbookShelfDisplayPopover } from './components/EbookShelfDisplayPopover/EbookShelfDisplayPopover';
import { EbookShelfRow } from './components/EbookShelfRow/EbookShelfRow';
import { ebookShelfStyles } from './styles/ebookShelfStyles';
const SHELF_SORT_KEY = 'hamsterbase.ebookShelfSort.desktop';

function readShelfSort(): EbookShelfSort {
  try {
    const raw = browserLocalStorage().getItem(SHELF_SORT_KEY);
    return normalizeEbookShelfSort(raw ? JSON.parse(raw) : undefined);
  } catch {
    return DEFAULT_EBOOK_SHELF_SORT;
  }
}

/** 电子书书架：可按最近阅读、添加时间、书名或进度排序，显示封面、作者与阅读进度。 */
export function EbookShelf({
  width,
  selectedId,
  state,
}: {
  readonly width: number;
  readonly selectedId?: EbookId;
  readonly state: EbookServiceState;
}) {
  const ebooks = useService(IEbookService);
  const commands = useService(ICommandService);
  const navigate = useNavigate();
  const [sort, setSort] = useState(readShelfSort);
  const changeSort = (change: Partial<EbookShelfSort>) => {
    const next = normalizeEbookShelfSort({ ...sort, ...change });
    setSort(next);
    try {
      mergeStoredPreferences(SHELF_SORT_KEY, change, next);
    } catch {
      // 存储不可写时仅在本次会话生效。
    }
  };
  const fail = (error: unknown) =>
    void commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
      message: errorMessage(error),
      variant: 'error',
    });
  const toggleFavorite = (entry: EbookCatalogEntry) =>
    ebooks.updateFavorite(!entry.isFavorite, entry.id).catch(fail);
  const remove = async (entry: EbookCatalogEntry) => {
    try {
      const undo = await ebooks.deleteEbook(entry.id);
      void commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('ebook.deleted'),
        action: { label: localize('common.undo'), onClick: () => undo().catch(fail) },
      });
    } catch (error) {
      fail(error);
    }
  };

  return (
    <section className={ebookShelfStyles.Root} data-testid="ebook-shelf" style={{ width }}>
      <header className={ebookShelfStyles.Header}>
        <Divider edge="bottom" />
        <div className={ebookShelfStyles.HeaderTitleGroup}>
          <h1 className={ebookShelfStyles.HeaderTitle}>{localize('ebook.title')}</h1>
          {state.phase === 'ready' ? (
            <span className={ebookShelfStyles.HeaderCount}>{state.items.length}</span>
          ) : null}
        </div>
        {state.phase === 'ready' && state.items.length > 0 ? (
          <EbookShelfDisplayPopover sort={sort} onSortChange={changeSort} />
        ) : null}
      </header>
      <div className={ebookShelfStyles.Scroll}>
        {state.phase === 'loading' ? (
          <div className={ebookShelfStyles.Empty} role="status">
            <EmptyState
              size="sm"
              media={<Spinner className="size-[26px]" strokeWidth={1.3} />}
              title={localize('common.loading')}
            />
          </div>
        ) : state.phase === 'error' ? (
          <div className={ebookShelfStyles.Empty} role="alert">
            <EmptyState
              size="sm"
              media={<CircleAlert size={26} strokeWidth={1.3} />}
              title={localize('ebook.loadFailed')}
              description={state.error}
            />
          </div>
        ) : state.items.length === 0 ? (
          <div className={ebookShelfStyles.Empty} data-testid="ebook-shelf-empty">
            <EmptyState
              size="sm"
              media={<BookOpen size={26} strokeWidth={1.3} />}
              title={localize('ebook.empty')}
            />
          </div>
        ) : (
          <div
            className={ebookShelfStyles.List}
            onKeyDown={(event) => {
              if (
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.nativeEvent.isComposing
              )
                return;
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-ebook-shelf-item]'),
              );
              const current = buttons.findIndex((button) => button === event.target);
              if (current < 0) return;
              event.preventDefault();
              const next = Math.max(
                0,
                Math.min(buttons.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)),
              );
              buttons[next]?.focus();
            }}
          >
            {sortEbookShelf(state.items, sort).map((entry) => (
              <EbookShelfRow
                key={entry.id}
                entry={entry}
                selected={entry.id === selectedId}
                coverUrl={ebooks.coverUrl(entry)}
                onOpen={() => {
                  if (entry.id !== selectedId) void navigate(desktopEbookPath(entry.id));
                }}
                onToggleFavorite={() => void toggleFavorite(entry)}
                onDelete={() => void remove(entry)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
