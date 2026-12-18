import type {
  EbookAnnotationChanges,
  EbookAnnotationStyle,
  EbookCatalogEntry,
} from '@hamsterbase/domain';
import { Button, Divider, IconButton, Menu, Spinner, type MenuItem } from '@hamsterbase-modules/ui';
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Ellipsis,
  Maximize2,
  Minimize2,
  PanelRight,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { localize } from '@/base/locales/nls';
import {
  ebookContainerWidth,
  ebookReaderLayout,
  ebookReadingMode,
} from '@/base/ebook-reader/ebookSettings';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { cx } from '@/base/styles/cx';
import { errorMessage } from '@hamsterbase/base';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import {
  AnnotationListViewId,
  IWebpageInteractionService,
  WEBPAGE_INFO_VIEW_ID,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useSidebarLayout } from '@/library/view/shared/hooks/useSidebarLayout';
import { contentStyles } from '@/library/view/shared/styles/contentStyles';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';
import { ILayoutService, IViewsService } from '@hamsterbase/workbench';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { EbookReaderSession } from '@/services/ebook/common/EbookReaderSession';
import { EbookAnnotationPopover } from './components/EbookAnnotationPopover/EbookAnnotationPopover';
import { EbookImageLightbox } from './components/EbookImageLightbox/EbookImageLightbox';
import {
  EbookReaderSidePanel,
  type EbookSidePanelKind,
} from './components/EbookReaderSidePanel/EbookReaderSidePanel';
import { EbookSelectionPopover } from './components/EbookSelectionPopover/EbookSelectionPopover';
import { EbookSettingsPopover } from './components/EbookSettingsPopover/EbookSettingsPopover';
import { ebookReaderStyles } from './styles/ebookReaderStyles';
import { EbookSearchViewModel } from '@/services/ebook/common/EbookSearchViewModel';

const EBOOK_TOC_VIEW_ID = 'desktop.ebookToc';

function viewIdToPanel(viewId: string | undefined): EbookSidePanelKind {
  if (viewId === EBOOK_TOC_VIEW_ID) return 'toc';
  if (viewId === WEBPAGE_INFO_VIEW_ID) return 'info';
  return 'annotations';
}

function panelToViewId(panel: EbookSidePanelKind): string {
  if (panel === 'toc') return EBOOK_TOC_VIEW_ID;
  if (panel === 'info') return WEBPAGE_INFO_VIEW_ID;
  return AnnotationListViewId.id;
}

/** 桌面端电子书阅读器：分页或滚动阅读、目录（内嵌搜索）、批注与书籍信息。 */
export function EbookReader({
  entry,
  detailsOpen,
}: {
  readonly entry: EbookCatalogEntry;
  readonly detailsOpen: boolean;
}) {
  const ebookId = entry.id;
  const ebooks = useService(IEbookService);
  const preferences = useService(IPreferencesService);
  const interaction = useService(IWebpageInteractionService);
  const clipboard = useService(IClipboardService);
  const commands = useService(ICommandService);
  const layoutService = useService(ILayoutService);
  const viewsService = useService(IViewsService);
  const { expanded, toggleExpanded } = useSidebarLayout();

  useWatchEvent(viewsService.onDidChangeActiveView, (part) => part === desktopParts.details);
  const setDetailsOpen = useCallback(
    (next: boolean) => layoutService.setVisible(desktopParts.details, next),
    [layoutService],
  );
  const panel = viewIdToPanel(viewsService.getActiveView(desktopParts.details));
  const setPanel = useCallback(
    (next: EbookSidePanelKind) =>
      viewsService.setActiveView(desktopParts.details, panelToViewId(next)),
    [viewsService],
  );

  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const dismissAnnotation = useRef<() => void>(null);
  const [retry, setRetry] = useState(0);
  const session = useMemo(
    () =>
      new EbookReaderSession(ebookId, ebooks, preferences, {
        onError: (error) =>
          void commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
            message: errorMessage(error),
            variant: 'error',
          }),
        openExternal: (url) => interaction.openOriginal(url),
        onKeyDown: (event) => keyHandler.current(event),
        onTap: () => dismissAnnotation.current?.(),
      }),
    [ebookId, ebooks, preferences, commands, interaction, retry],
  );

  const search = useMemo(() => new EbookSearchViewModel(session), [session]);
  const openSearch = () => {
    setDetailsOpen(true);
    setPanel('toc');
    search.focus();
  };

  const [lastMark, setLastMark] = useState<{ style: EbookAnnotationStyle; color: string }>({
    style: 'highlight',
    color: 'yellow',
  });
  const actionsRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  useWatchEvent(session.onDidChange);
  useWatchEvent(ebooks.settings.onDidChange);

  const state = session.state;
  const settings = ebooks.settings.value;
  const layout = ebookReaderLayout(entry);
  const isPdf = layout === 'pdf';
  const isFixed = isPdf || layout === 'fixed';
  const mode = ebookReadingMode(settings, layout);
  const paged = mode !== 'scroll';
  const maxWidth = ebookContainerWidth(settings, layout) * (mode === 'double' ? 2 : 1);
  const bindStage = useCallback(
    (element: HTMLDivElement | null) => {
      const detach = session.attach(element);
      if (!element) return detach;
      const onWheel = (event: WheelEvent) => {
        if (event.ctrlKey) return;
        if (viewportRef.current?.contains(event.target as Node)) return;
        const port = viewportRef.current
          ?.querySelector('iframe')
          ?.contentDocument?.getElementById('port');
        if (!port || port.style.overflow !== 'auto') return;
        event.preventDefault();
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? port.clientHeight : 1;
        port.scrollBy(event.deltaX * unit, event.deltaY * unit);
      };
      element.addEventListener('wheel', onWheel, { passive: false });
      return () => {
        element.removeEventListener('wheel', onWheel);
        detach?.();
      };
    },
    [session],
  );

  const active = state.activeAnnotation;
  const activeAnnotation = active
    ? state.annotations.find((annotation) => annotation.id === active.id)
    : undefined;

  const toast = useCallback(
    (message: string, variant?: 'success' | 'error') =>
      void commands.executeCommand(SHOW_TOAST_COMMAND_ID, { message, variant }),
    [commands],
  );
  const fail = useCallback((error: unknown) => toast(errorMessage(error), 'error'), [toast]);
  const mark = useCallback(
    async (change: { style?: EbookAnnotationStyle; color?: string }) => {
      const next = { style: change.style ?? lastMark.style, color: change.color ?? lastMark.color };
      setLastMark(next);
      return session.annotateSelection(next.style, next.color);
    },
    [lastMark, session],
  );
  const copy = useCallback(
    async (text: string, message: 'annotation.copied' | 'annotation.selectionCopied') => {
      try {
        await clipboard.writeText(text);
        toast(localize(message), 'success');
      } catch (error) {
        fail(error);
      }
    },
    [clipboard, fail, toast],
  );

  keyHandler.current = (event) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.repeat ||
      event.altKey ||
      event.shiftKey
    )
      return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('[role="dialog"], [role="menu"]')) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === 'f') {
        event.preventDefault();
        openSearch();
      }
      return;
    }
    if (target?.isContentEditable || target?.closest?.('input, textarea, select')) return;
    if (key === 'escape' && expanded && !state.selection && !active && !state.selectedImage) {
      event.preventDefault();
      toggleExpanded();
      return;
    }
    if (!state.selection || active) return;
    if (key === 'h') {
      event.preventDefault();
      void mark({}).catch(fail);
    } else if (key === 'c') {
      event.preventDefault();
      const selectionText = state.selection.text;
      session.clearSelection();
      void copy(selectionText, 'annotation.selectionCopied');
    } else if (key === 'n') {
      event.preventDefault();
      void mark({}).then((created) => {
        if (!created) return;
        session.setNoteDraft(created.id, created.note);
        session.selectAnnotation(created.id);
      }, fail);
    }
  };

  const updateAnnotation = (id: string, changes: EbookAnnotationChanges) => {
    if (changes.style || changes.color)
      setLastMark((previous) => ({
        style: changes.style ?? previous.style,
        color: changes.color ?? previous.color,
      }));
    return session.updateAnnotation(id, changes);
  };
  const deleteAnnotation = async (id: string) => {
    const undo = await session.deleteAnnotation(id);
    void commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
      message: localize('annotation.deleted'),
      action: { label: localize('common.undo'), onClick: undo },
    });
  };
  const deleteEbook = async () => {
    try {
      const undo = await ebooks.deleteEbook(ebookId);
      void commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('ebook.deleted'),
        action: { label: localize('common.undo'), onClick: () => undo().catch(fail) },
      });
    } catch (error) {
      fail(error);
    }
  };

  const expandLabel = localize(expanded ? 'library.restoreLayout' : 'library.expandReading');
  const ExpandIcon = expanded ? Minimize2 : Maximize2;
  const detailsLabel = localize('ebook.details');
  const favoriteLabel = localize(entry.isFavorite ? 'ebook.removeFavorite' : 'ebook.addFavorite');
  const moreMenuItems: MenuItem[] = [
    {
      id: 'search',
      label: localize('ebook.search'),
      icon: <Search size={14} strokeWidth={1.5} />,
      onSelect: openSearch,
    },
    { id: 'sep-delete', type: 'separator' },
    {
      id: 'delete',
      label: localize('ebook.delete'),
      icon: <Trash2 size={14} strokeWidth={1.5} />,
      danger: true,
      onSelect: () => void deleteEbook(),
    },
  ];

  return (
    <section
      className={contentStyles.Root}
      data-reader-theme={
        expanded && settings.paperTheme !== 'app' ? settings.paperTheme : undefined
      }
      data-testid="ebook-reader"
    >
      <header
        className={cx(contentStyles.Header, ebookReaderStyles.Header, '@container/ebook-header')}
      >
        <Divider edge="bottom" />
        <div className={contentStyles.ExpandControl}>
          <IconButton
            variant="ghost"
            aria-label={expandLabel}
            title={expandLabel}
            pressed={expanded}
            aria-controls={`${desktopTestIds.primarySidebar} ${desktopTestIds.ebookListPanel}`}
            data-testid="ebook-fullscreen"
            onClick={toggleExpanded}
          >
            <ExpandIcon
              aria-hidden
              className={contentStyles.ExpandIcon}
              size={16}
              strokeWidth={1.5}
            />
          </IconButton>
        </div>
        <div className={ebookReaderStyles.Heading}>
          <h1 className={ebookReaderStyles.Title} title={entry.title}>
            {entry.title}
          </h1>
          <span className={ebookReaderStyles.PageLabel} data-testid="ebook-page-label">
            {session.pageLabel}
          </span>
        </div>
        <div ref={actionsRef} className={contentStyles.Actions}>
          <EbookSettingsPopover
            anchor={actionsRef}
            layout={layout}
            onOutsideClose={() => viewportRef.current?.focus({ preventScroll: true })}
          />
          <IconButton
            variant="ghost"
            aria-label={favoriteLabel}
            title={favoriteLabel}
            pressed={entry.isFavorite}
            data-testid="ebook-favorite"
            onClick={() => void ebooks.updateFavorite(!entry.isFavorite, ebookId).catch(fail)}
          >
            <Star
              aria-hidden
              size={16}
              strokeWidth={1.5}
              fill={entry.isFavorite ? 'currentColor' : 'none'}
            />
          </IconButton>
          <Menu align="end" size="small" className={menuStyles.Library} items={moreMenuItems}>
            <IconButton
              variant="ghost"
              aria-label={localize('ebook.actions')}
              title={localize('ebook.actions')}
              data-testid="ebook-more-actions"
            >
              <Ellipsis aria-hidden size={16} strokeWidth={1.5} />
            </IconButton>
          </Menu>
          <span aria-hidden className={contentStyles.ActionDivider} />
          <IconButton
            variant="ghost"
            aria-label={detailsLabel}
            title={detailsLabel}
            pressed={detailsOpen}
            aria-expanded={detailsOpen}
            aria-controls={desktopTestIds.ebookDetails}
            data-testid="ebook-toggle-details"
            onClick={() => setDetailsOpen(!detailsOpen)}
          >
            <PanelRight aria-hidden size={16} strokeWidth={1.5} />
          </IconButton>
        </div>
      </header>
      <div className={contentStyles.Body}>
        <div
          key={ebookId}
          className={ebookReaderStyles.Stage}
          ref={bindStage}
          data-mode={mode}
          data-pdf={isPdf || undefined}
          data-fixed={isFixed || undefined}
          data-reader-theme={settings.paperTheme === 'app' ? undefined : settings.paperTheme}
        >
          <button
            type="button"
            className={ebookReaderStyles.TurnButton}
            data-ebook-turn="previous"
            aria-label={localize('ebook.prevPage')}
            title={localize('ebook.prevPage')}
            hidden={!paged}
            disabled={state.status !== 'ready'}
          >
            <ChevronLeft
              aria-hidden
              className={ebookReaderStyles.TurnIcon}
              size={30}
              strokeWidth={1.4}
            />
          </button>
          <div
            ref={viewportRef}
            tabIndex={-1}
            className={ebookReaderStyles.Viewport}
            data-ebook-viewport
            data-testid="ebook-viewport"
            style={{ maxWidth }}
          />
          <button
            type="button"
            className={ebookReaderStyles.TurnButton}
            data-ebook-turn="next"
            aria-label={localize('ebook.nextPage')}
            title={localize('ebook.nextPage')}
            hidden={!paged}
            disabled={state.status !== 'ready'}
          >
            <ChevronRight
              aria-hidden
              className={ebookReaderStyles.TurnIcon}
              size={30}
              strokeWidth={1.4}
            />
          </button>
          {state.selectionEdge ? (
            <div
              key={`${state.selectionEdge.direction}-${state.selectionEdge.delayMs}-${state.page?.current ?? ''}`}
              role="status"
              aria-live="polite"
              data-testid="ebook-selection-edge"
              className={cx(
                ebookReaderStyles.EdgeHint,
                state.selectionEdge.direction === 'previous' ? 'left-4' : 'right-4',
              )}
            >
              <span className={ebookReaderStyles.EdgeHintRow}>
                {state.selectionEdge.direction === 'previous' ? (
                  <ChevronLeft aria-hidden size={15} strokeWidth={1.8} />
                ) : null}
                <span>
                  {localize(
                    state.selectionEdge.direction === 'previous'
                      ? 'ebook.turningPrevPage'
                      : 'ebook.turningNextPage',
                  )}
                </span>
                {state.selectionEdge.direction === 'next' ? (
                  <ChevronRight aria-hidden size={15} strokeWidth={1.8} />
                ) : null}
              </span>
              <span aria-hidden className={ebookReaderStyles.EdgeHintTrack}>
                <span
                  className={ebookReaderStyles.EdgeHintBar}
                  style={{ animationDuration: `${state.selectionEdge.delayMs}ms` }}
                />
              </span>
            </div>
          ) : null}
          {state.status !== 'ready' ? (
            <div
              className={ebookReaderStyles.Status}
              role={state.status === 'error' ? 'alert' : 'status'}
            >
              <div className={ebookReaderStyles.StatusBox}>
                {state.status === 'error' ? (
                  <CircleAlert aria-hidden size={26} strokeWidth={1.3} />
                ) : (
                  <Spinner className="size-[26px]" strokeWidth={1.3} />
                )}
                <span>{state.status === 'error' ? state.error : localize('ebook.loading')}</span>
                {state.status === 'error' && state.canRetry && (
                  <Button
                    variant="secondary"
                    className="pointer-events-auto"
                    onClick={() => setRetry((value) => value + 1)}
                  >
                    {localize('common.retry')}
                  </Button>
                )}
              </div>
            </div>
          ) : null}
        </div>
        <EbookReaderSidePanel
          key={`details-${ebookId}`}
          kind={panel}
          open={detailsOpen}
          search={search}
          session={session}
          entry={entry}
          coverUrl={detailsOpen && panel === 'info' ? ebooks.coverUrl(entry) : undefined}
          onChange={(tab) => {
            setDetailsOpen(true);
            setPanel(tab);
          }}
          onReturnToReader={() => viewportRef.current?.focus({ preventScroll: true })}
          onSelectToc={(item) => {
            void session.goTo(item.target);
          }}
          onDelete={deleteAnnotation}
          onUpdate={updateAnnotation}
          onRename={(next) => ebooks.updateTitle(next, ebookId)}
        />
      </div>
      {state.selection && !active ? (
        <EbookSelectionPopover
          rect={state.selection.rect}
          defaultColor={lastMark.color}
          onMark={(change) => void mark(change).catch(fail)}
          onNote={() =>
            void mark({}).then((created) => {
              if (!created) return;
              session.setNoteDraft(created.id, created.note);
              session.selectAnnotation(created.id);
            }, fail)
          }
          onCopy={() => {
            const text = state.selection?.text ?? '';
            session.clearSelection();
            void copy(text, 'annotation.selectionCopied');
          }}
          onDismiss={() => session.clearSelection()}
        />
      ) : null}
      {active && activeAnnotation ? (
        <EbookAnnotationPopover
          key={activeAnnotation.id}
          annotation={activeAnnotation}
          rect={active.rect}
          draft={session.noteDraft(activeAnnotation.id)}
          dismissRef={dismissAnnotation}
          onEditNote={(draft) => session.setNoteDraft(activeAnnotation.id, draft)}
          onChange={async (changes) => {
            try {
              await updateAnnotation(activeAnnotation.id, changes);
              return true;
            } catch (error) {
              fail(error);
              return false;
            }
          }}
          onCopy={() => void copy(activeAnnotation.text, 'annotation.copied')}
          onDelete={() => void deleteAnnotation(activeAnnotation.id).catch(fail)}
          onDismiss={() => {
            session.setNoteDraft(activeAnnotation.id, undefined);
            session.dismissAnnotation();
          }}
        />
      ) : null}
      {state.selectedImage ? (
        <EbookImageLightbox image={state.selectedImage} onClose={() => session.dismissImage()} />
      ) : null}
    </section>
  );
}
