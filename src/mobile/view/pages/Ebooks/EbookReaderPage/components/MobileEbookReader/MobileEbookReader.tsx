import type { EbookCatalogEntry } from '@hamsterbase/domain';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import {
  CaseSensitive,
  CircleAlert,
  Highlighter,
  Info,
  List,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ebookReaderLayout, ebookReadingMode } from '@/base/ebook-reader/ebookSettings';
import { localize } from '@/base/locales/nls';
import { EbookTocList } from '@/base/react/EbookTocList/EbookTocList';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MOBILE_EBOOKS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { useEbookBack } from '@/mobile/view/shared/ebook/useEbookBack';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import {
  MobileReaderTools,
  type MobileReaderTool,
} from '@/mobile/view/shared/components/MobileReaderTools/MobileReaderTools';
import { MobileReaderToolsSheet } from '@/mobile/view/shared/components/MobileReaderTools/components/MobileReaderToolsSheet/MobileReaderToolsSheet';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { IEbookService } from '@/services/ebook/common/ebookService';
import { EbookReaderSession } from '@/services/ebook/common/EbookReaderSession';
import { EbookSearchViewModel } from '@/services/ebook/common/EbookSearchViewModel';
import { pageNumberText, pageProgressText, renderPageMargin } from './pageMargin';
import pageMarginStyles from './pageMargin.css?inline';
import { createReadingArea } from './readingArea';
import { createReadingStatus } from './readingStatus';
import { EbookAnnotations } from '../EbookAnnotations/EbookAnnotations';
import { EbookInfo } from '../EbookInfo/EbookInfo';
import { EbookImage } from '../EbookImage/EbookImage';
import { EbookReadingSettings } from '../EbookReadingSettings/EbookReadingSettings';
import { EbookSearch } from '../EbookSearch/EbookSearch';

type Panel = 'toc' | 'annotations' | 'settings' | 'info' | 'tools' | 'search' | 'hit' | 'hit-toc';

export function MobileEbookReader({
  entry,
  retry,
  remove,
}: {
  entry: EbookCatalogEntry;
  retry(): void;
  remove(): void;
}) {
  const ebooks = useService(IEbookService);
  const host = useService(IMobileHostService);
  const mobileReader = useService(IMobileReaderService);
  const preferences = useService(IPreferencesService);
  const toast = useService(IMobileToastService);
  const area = useMemo(createReadingArea, []);
  const deviceStatus = useMemo(() => createReadingStatus(host), [host]);
  const [{ hidden, panel }, setMenu] = useState<{ hidden: boolean; panel?: Panel }>({
    hidden: true,
  });
  const [savingFavorite, setSavingFavorite] = useState(false);
  const toolsOpen = useRef(false);
  const layout = ebookReaderLayout(entry);
  const fail = useCallback(
    (error: unknown) => toast.show({ message: errorMessage(error), variant: 'error' }),
    [toast],
  );
  const session = useMemo(() => {
    const reader: EbookReaderSession = new EbookReaderSession(entry.id, ebooks, preferences, {
      onTap: ({ x }) => {
        if (reader.state.activeAnnotation) return reader.dismissAnnotation();
        if (reader.state.selection) return reader.clearSelection();
        if (ebookReadingMode(ebooks.settings.value, layout) !== 'scroll') {
          if (x < 1 / 3) return reader.turnPage('previous');
          if (x > 2 / 3) return reader.turnPage('next');
        }
        setMenu((menu) => ({ ...menu, hidden: !menu.hidden }));
      },
      onReadingGesture: () => {
        if (toolsOpen.current) return;
        setMenu((menu) => (menu.hidden || menu.panel ? menu : { hidden: true }));
      },
      renderPageMargin: (layer, { page, currentTocId, locator }) => {
        renderPageMargin(
          layer,
          reader.hasPageToc ? undefined : reader.chapterForId(currentTocId),
          pageNumberText(page) ?? pageProgressText(page, locator.progression),
          layout !== 'reflowable',
          deviceStatus.render,
        );
      },
      onError: fail,
      openExternal: (url) => host.openExternal(url),
      onKeyDown: (event) => {
        if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
          reader.clearSelection();
          reader.dismissAnnotation();
          setMenu((menu) => ({ ...menu, hidden: false }));
        }
      },
    });
    return reader;
  }, [entry.id, layout, ebooks, preferences, host, fail, deviceStatus]);
  const search = useMemo(() => new EbookSearchViewModel(session), [session]);
  const attach = useCallback(
    (root: HTMLElement | null) => {
      if (!root) return;
      const detach = session.attach(root);
      const detachKeys = host.volumeKey && mobileReader.attachEbookPaging(session);
      return () => {
        detachKeys?.();
        search.setQuery('');
        detach?.();
      };
    },
    [session, search, host, mobileReader],
  );
  useWatchEvent(session.onDidChange);
  useWatchEvent(ebooks.settings.onDidChange);
  const settings = ebooks.settings.value;
  const state = session.state;
  const ready = state.status === 'ready';
  const chapter = session.hasPageToc ? undefined : session.currentChapter;
  const scrolling = ebookReadingMode(settings, layout) === 'scroll';
  const head = ready && session.readingDocument?.head;
  const { page, selection, activeAnnotation, selectedImage, selectionEdge } = state;
  const marking = !!(selection || activeAnnotation);
  const searching = panel === 'search' || panel === 'hit' || panel === 'hit-toc';
  const hideBars = ready && (hidden || marking || searching);
  const openPanel = (next?: Panel) => {
    if (searching && !next) search.setQuery('');
    setMenu({ panel: next, hidden: hidden || (searching && !next) });
  };
  const close = () => openPanel();
  const toggleFavorite = async () => {
    setSavingFavorite(true);
    try {
      await ebooks.updateFavorite(!entry.isFavorite, entry.id);
    } catch (error) {
      fail(error);
    } finally {
      setSavingFavorite(false);
    }
  };
  useEbookBack(() => {
    if (selection) session.clearSelection();
    else if (activeAnnotation) session.dismissAnnotation();
    else if (searching) close();
    else return false;
    return true;
  });
  const pageNumber = pageNumberText(page);
  const tools: MobileReaderTool[] = [
    {
      id: 'toc',
      label: localize('ebook.toc'),
      icon: <List size={20} strokeWidth={1.75} />,
      opensDialog: true,
      onSelect: () => openPanel('toc'),
    },
    {
      id: 'search',
      label: localize('ebook.search'),
      icon: <Search size={19} strokeWidth={1.8} />,
      opensDialog: true,
      onSelect: () => openPanel('search'),
    },
    {
      id: 'annotations',
      label: localize('ebook.annotations'),
      icon: <Highlighter size={19} strokeWidth={1.75} />,
      opensDialog: true,
      testId: 'mobile-ebook-annotations',
      onSelect: () => openPanel('annotations'),
    },
    {
      id: 'settings',
      label: localize('ebook.settings'),
      icon: <CaseSensitive size={21} strokeWidth={1.75} />,
      opensDialog: true,
      onSelect: () => openPanel('settings'),
    },
    {
      id: 'favorite',
      label: localize(entry.isFavorite ? 'ebook.removeFavorite' : 'ebook.addFavorite'),
      name: localize('ebook.addFavorite'),
      icon: <Star size={19} strokeWidth={1.8} fill={entry.isFavorite ? 'currentColor' : 'none'} />,
      pressed: entry.isFavorite,
      disabled: savingFavorite,
      testId: 'mobile-ebook-favorite',
      onSelect: () => void toggleFavorite(),
    },
    {
      id: 'info',
      label: localize('ebook.info'),
      icon: <Info size={19} strokeWidth={1.75} />,
      opensDialog: true,
      testId: 'mobile-ebook-info',
      onSelect: () => openPanel('info'),
    },
    {
      id: 'delete',
      label: localize('ebook.delete'),
      icon: <Trash2 size={19} strokeWidth={1.75} />,
      danger: true,
      overflowOnly: true,
      testId: 'mobile-ebook-delete',
      onSelect: remove,
    },
  ];
  return (
    <>
      <main
        className="m-reader-page m-ebook-reader"
        data-testid="mobile-ebook-reader"
        ref={attach}
        data-reader-theme={settings.paperTheme === 'app' ? undefined : settings.paperTheme}
      >
        <div className="m-reader-progress" hidden={hideBars} aria-hidden>
          <div
            className="m-reader-progress-fill"
            style={{ width: (state.ratio ?? 0) * 100 + '%' }}
          />
        </div>
        <MobileTopBar
          backTo={MOBILE_EBOOKS_PATH}
          center={<h1 className="m-topbar-title m-glass">{entry.title}</h1>}
          className={
            'is-reader-bar' + (scrolling ? '' : ' is-paged') + (hideBars ? ' is-hidden' : '')
          }
        />
        <div
          className="m-book-stage"
          ref={area.bindViewport}
          data-ebook-viewport
          data-testid="mobile-ebook-viewport"
          data-scrolling={scrolling || undefined}
          data-chapter-space={(!scrolling && layout !== 'reflowable' && !!chapter) || undefined}
        />
        {head &&
          createPortal(
            <style ref={scrolling ? undefined : deviceStatus.watch}>
              {pageMarginStyles +
                `:root{--chapter-display:${hidden ? 'block' : 'none'};--page-number-display:${searching && !hidden ? 'none' : 'block'}}`}
            </style>,
            head,
          )}
        {!ready && (
          <div className="m-reader-overlay" role={state.status === 'error' ? 'alert' : 'status'}>
            {state.status === 'error' ? (
              <MobileEmptyState
                icon={<CircleAlert size={22} />}
                title={localize('ebook.loadFailed')}
                description={state.error}
                action={
                  state.canRetry && (
                    <button type="button" className="m-button" onClick={retry}>
                      {localize('common.retry')}
                    </button>
                  )
                }
              />
            ) : (
              localize('ebook.loading')
            )}
          </div>
        )}
        {selectionEdge && (
          <span className="m-book-edge m-glass" role="status">
            {localize(
              selectionEdge.direction === 'next'
                ? 'ebook.turningNextPage'
                : 'ebook.turningPrevPage',
            )}
          </span>
        )}
        <MobileReaderTools
          label={localize('ebook.actions')}
          scene="ebook"
          tools={tools}
          hidden={!ready || searching}
          concealed={hideBars}
          testId="mobile-ebook-dock"
          onOpenChange={(open) => {
            toolsOpen.current = open;
          }}
          onCustomize={() => openPanel('tools')}
        />
      </main>
      {(panel === 'toc' || panel === 'hit-toc') && (
        <Sheet
          open
          title={localize('ebook.toc')}
          onClose={() => openPanel(searching ? 'hit' : undefined)}
          closeLabel={localize('common.close')}
          panelClassName="m-book-toc"
          data-testid="mobile-ebook-toc"
        >
          <EbookTocList
            items={state.toc}
            currentId={state.currentTocId}
            emptyLabel={localize('ebook.tocEmpty')}
            pageOf={session.hasPageToc ? undefined : (item) => session.pageOf(item.target)}
            onSelect={(item) => {
              openPanel(searching ? 'hit' : undefined);
              void session.goTo(item.target);
            }}
          />
        </Sheet>
      )}
      {panel === 'settings' && <EbookReadingSettings layout={layout} close={close} />}
      <MobileReaderToolsSheet
        open={panel === 'tools'}
        scene="ebook"
        tools={tools}
        onClose={close}
      />
      {panel === 'info' && (
        <EbookInfo entry={entry} state={state} editorRef={area.bindEditor} close={close} />
      )}
      {searching && !marking && (
        <EbookSearch
          search={search}
          chapter={chapter}
          pageLabel={
            pageNumber
              ? localize('ebook.pageLabel', { page: pageNumber })
              : pageProgressText(page, state.ratio)
          }
          editorRef={area.bindEditor}
          resultsOpen={panel === 'search'}
          hidden={hidden}
          openToc={() => openPanel('hit-toc')}
          openResults={() => openPanel('search')}
          closeResults={() => openPanel('hit')}
          close={close}
        />
      )}
      <EbookAnnotations
        session={session}
        editorRef={area.bindEditor}
        listOpen={panel === 'annotations'}
        closeList={close}
      />
      {selectedImage && <EbookImage image={selectedImage} close={() => session.dismissImage()} />}
    </>
  );
}
