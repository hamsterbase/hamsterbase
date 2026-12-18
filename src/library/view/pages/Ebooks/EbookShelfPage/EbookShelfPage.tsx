import { Button, EmptyState, Spinner } from '@hamsterbase-modules/ui';
import { Upload } from 'lucide-react';
import { Navigate, useParams } from 'react-router';
import hamsterEmptyState from '@/assets/hamster-empty-state-gray.png';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { desktopParts } from '@/library/services/desktop-layout/desktopParts';
import { DESKTOP_EBOOKS_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import { EbookReader } from '@/library/view/modules/EbookReader/EbookReader';
import { EbookShelf } from '@/library/view/modules/EbookShelf/EbookShelf';
import { useDesktopUploadDialog } from '@/library/view/overlays/DesktopUploadDialog/useDesktopUploadDialog';
import { LibrarySplitLayout } from '@/library/view/shared/components/LibrarySplitLayout/LibrarySplitLayout';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useSidebarLayout } from '@/library/view/shared/hooks/useSidebarLayout';
import { contentStyles } from '@/library/view/shared/styles/contentStyles';
import { ILayoutService } from '@hamsterbase/workbench';
import { IEbookService } from '@/services/ebook/common/ebookService';

export function EbookShelfPage() {
  const ebooks = useService(IEbookService);
  const layout = useService(ILayoutService);
  useWatchEvent(
    layout.onDidChangePart,
    ({ id, visibilityChanged }) => id === desktopParts.details && visibilityChanged,
  );
  const detailsOpen = layout.getPart(desktopParts.details).visible;
  const { ebookId } = useParams();
  const { expanded, toggleExpanded } = useSidebarLayout();
  const openUpload = useDesktopUploadDialog('ebook');
  useWatchEvent(ebooks.onDidChange);
  const state = ebooks.getState();
  const entry = ebookId ? state.items.find((item) => item.id === ebookId) : undefined;
  const empty = state.items.length === 0;
  return (
    <LibrarySplitLayout
      testId="desktop-ebooks"
      listId={desktopTestIds.ebookListPanel}
      listPart={desktopParts.ebookList}
      minContentWidth={entry && detailsOpen ? 860 : undefined}
      resizeLabel={localize('ebook.resizeList')}
      renderList={(width) => <EbookShelf width={width} selectedId={entry?.id} state={state} />}
    >
      {state.phase === 'ready' && entry?.id !== ebookId && (
        <Navigate replace to={DESKTOP_EBOOKS_PATH} />
      )}
      {entry ? (
        <EbookReader entry={entry} detailsOpen={detailsOpen} />
      ) : (
        <section className={contentStyles.Root}>
          <div className="grid h-full place-items-center px-5 text-center">
            {state.phase === 'loading' ? (
              <Spinner
                aria-label={localize('ebook.loading')}
                className="size-7"
                strokeWidth={1.3}
              />
            ) : (
              <EmptyState
                media={<img alt="" src={hamsterEmptyState} />}
                description={
                  state.error ?? localize(empty ? 'ebook.emptyDescription' : 'ebook.selectBook')
                }
                action={
                  expanded ? (
                    <Button variant="secondary" onClick={toggleExpanded}>
                      {localize('library.restoreLayout')}
                    </Button>
                  ) : state.phase === 'error' ? (
                    <Button
                      variant="secondary"
                      onClick={() => void ebooks.sync().catch(() => undefined)}
                    >
                      {localize('common.retry')}
                    </Button>
                  ) : empty && state.phase === 'ready' ? (
                    <Button variant="secondary" onClick={openUpload}>
                      <Upload size={16} strokeWidth={1.7} />
                      {localize('ebook.import')}
                    </Button>
                  ) : undefined
                }
              />
            )}
          </div>
        </section>
      )}
    </LibrarySplitLayout>
  );
}
