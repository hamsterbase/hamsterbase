import { FilterEmptyState } from '@/library/view/shared/components/FilterEmptyState/FilterEmptyState';
import { OPEN_SMART_VIEW_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { Funnel, Library, RefreshCw } from 'lucide-react';
import { Button, Divider, EmptyState, IconButton, Spinner } from '@hamsterbase/ui';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@/base/utils/error';
import type { WebpageSort } from '@/core/webpageSort';
import { IWebpageService } from '@/services/webpage/common/webpageService';
import { useMemo, useState } from 'react';
import { List } from 'react-window';
import { IWebpageBrowsingService } from '@/library/services/webpage-browsing/webpageBrowsingService';
import { IWebpageListNavigationService } from '@/library/services/webpage-list/common/webpageListNavigationService';
import {
  DesktopWebpageRow,
  type DesktopWebpageRowProps,
} from '@/library/view/modules/WebpageList/components/DesktopWebpageRow/DesktopWebpageRow';
import { WebpageListDisplayPopover } from '@/library/view/modules/WebpageList/components/WebpageListDisplayPopover/WebpageListDisplayPopover';
import { listStyles } from '@/library/view/modules/WebpageList/styles/listStyles';
import { panelHeaderStyles } from '@/library/view/modules/WebpageList/styles/panelHeaderStyles';
import type { WebpageListViewModel } from '@/library/view/modules/WebpageList/view-models/WebpageListViewModel';
import { WebpageRowMetrics } from '@/library/view/modules/WebpageList/view-models/WebpageRowMetrics';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useService } from '@/base/react/useService';

const FILTER_LABELS = {
  all: { title: 'library.allPages', empty: 'library.empty' },
  unread: { title: 'library.unread', empty: 'library.emptyUnread' },
  favorites: { title: 'library.favorites', empty: 'library.emptyFavorites' },
} as const;

/** 网页列表：虚拟列表渲染与标题测量；光标、焦点和打开由导航服务管理。 */
export function WebpageListSurface({
  viewModel,
  width,
}: {
  readonly viewModel: WebpageListViewModel;
  readonly width: number;
}) {
  const locale = getCurrentLocale();
  const webpageService = useService(IWebpageService);
  useWatchEvent(webpageService.onDidChange);
  const { phase, error } = webpageService.getState();
  const browsing = useService(IWebpageBrowsingService);
  useWatchEvent(browsing.onDidChange);
  const { webpages, filter, activeView, viewStatus, ruleError, sort } = browsing.state;
  const commands = useService(ICommandService);
  const edit = () => void commands.executeCommand(OPEN_SMART_VIEW_COMMAND_ID, activeView?.id);
  const changeSort = (change: Partial<WebpageSort>) => {
    void browsing.setSort(change).catch((cause) =>
      commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        variant: 'error',
        message: errorMessage(cause),
      }),
    );
  };
  const navigationService = useService(IWebpageListNavigationService);
  useWatchEvent(navigationService.onDidChange);
  const navigationState = navigationService.getState();
  const [contentWidth, setContentWidth] = useState(0);
  const filterLabel = activeView
    ? activeView.name.trim() || localize('view.untitled')
    : localize(FILTER_LABELS[filter].title);
  const emptyLabel = localize(FILTER_LABELS[filter].empty);

  const rows = useMemo(
    () =>
      webpages.map((webpage) => ({
        preparedTitle: viewModel.metrics.prepareTitle(webpage.title),
        webpage,
      })),
    [viewModel, webpages],
  );
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit' }),
    [locale],
  );
  const rowProps = useMemo<DesktopWebpageRowProps>(
    () => ({
      dateFormatter,
      listFocused: navigationState.focused,
      onSelect: (id: string) => navigationService.open(id),
      rows,
      selectedId: navigationState.cursorId,
      titleWidth: Math.max(0, contentWidth - WebpageRowMetrics.titleHorizontalInset),
    }),
    [
      contentWidth,
      dateFormatter,
      navigationService,
      navigationState.focused,
      navigationState.cursorId,
      rows,
    ],
  );

  return (
    <div className={listStyles.Root} style={{ width }}>
      <header className={listStyles.Header}>
        <Divider edge="bottom" />
        <div className={listStyles.HeaderRow}>
          <div className={panelHeaderStyles.TitleGroup}>
            <h1 className={listStyles.Title} title={activeView?.description.trim() || filterLabel}>
              {filterLabel}
            </h1>
            <span className={panelHeaderStyles.Count}>{webpages.length}</span>
          </div>
          <div className="ml-auto flex items-center gap-0.5">
            {activeView && viewStatus !== 'unsupported-version' && (
              <IconButton
                size="sm"
                variant="ghost"
                title={localize('view.editRule')}
                aria-label={localize('view.editRule')}
                onClick={edit}
              >
                <Funnel size={14} strokeWidth={1.5} />
              </IconButton>
            )}
            {viewStatus !== 'unsupported-version' && viewStatus !== 'not-found' && (
              <WebpageListDisplayPopover sort={sort} onSortChange={changeSort} />
            )}
          </div>
        </div>
      </header>
      {webpages.length > 0 ? (
        <div className={listStyles.Items} data-testid={desktopTestIds.webpageList}>
          <List
            aria-label={filterLabel}
            className={listStyles.Window}
            data-testid={desktopTestIds.webpageListWindow}
            data-webpage-list=""
            listRef={viewModel.attachList}
            onResize={({ width: next }) => setContentWidth(next)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                navigationService.setFocused(false);
              }
            }}
            onFocus={() => navigationService.setFocused(true)}
            overscanCount={4}
            rowComponent={DesktopWebpageRow}
            rowCount={webpages.length}
            rowHeight={WebpageRowMetrics.rowHeight}
            rowKey={WebpageRowMetrics.rowKey}
            rowProps={rowProps}
            tabIndex={0}
          />
        </div>
      ) : phase !== 'loading' && phase !== 'error' ? (
        <div className={listStyles.Empty} data-testid={desktopTestIds.webpageEmpty}>
          {activeView ? (
            <FilterEmptyState compact status={viewStatus} error={ruleError} onEdit={edit} />
          ) : (
            <EmptyState size="sm" description={emptyLabel} />
          )}
        </div>
      ) : (
        <div className={listStyles.Empty} data-testid={desktopTestIds.webpageEmpty}>
          <EmptyState
            size="sm"
            media={
              phase === 'loading' ? (
                <Spinner className="size-[27px]" strokeWidth={1.3} />
              ) : (
                <Library size={27} strokeWidth={1.3} />
              )
            }
            title={phase === 'loading' ? localize('common.loading') : localize('library.empty')}
            description={error}
            action={
              phase === 'error' ? (
                <Button
                  data-testid={desktopTestIds.webpageRetry}
                  size="lg"
                  variant="secondary"
                  onClick={() => void webpageService.sync().catch(() => undefined)}
                >
                  <RefreshCw size={14} strokeWidth={1.7} />
                  {localize('common.retry')}
                </Button>
              ) : undefined
            }
          />
        </div>
      )}
    </div>
  );
}
