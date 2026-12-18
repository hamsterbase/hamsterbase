import type { EbookAnnotationChanges, EbookCatalogEntry } from '@hamsterbase/domain';
import type { TocItem } from '@hamsterbase-modules/ebook';
import { InlineEdit } from '@hamsterbase-modules/ui';
import { ReaderDetailsSidebar } from '@/library/view/shared/components/ReaderDetailsSidebar/ReaderDetailsSidebar';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import {
  ebookAuthorsLabel,
  ebookInfoFields,
  ebookPlainDescription,
} from '@/base/ebook-reader/ebookLabels';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { DesktopAnnotationList } from '@/library/view/shared/components/DesktopAnnotationList/DesktopAnnotationList';
import { EbookCover } from '@/base/react/EbookCover/EbookCover';
import { EbookTocList } from '@/base/react/EbookTocList/EbookTocList';
import { EbookInfoList } from '@/base/react/EbookInfoList/EbookInfoList';
import { formatBytes } from '@/base/utils/formatBytes';
import type { EbookReaderSession } from '@/services/ebook/common/EbookReaderSession';
import { EbookSearchPanel } from '@/library/view/modules/EbookReader/components/EbookSearchPanel/EbookSearchPanel';
import type { EbookSearchViewModel } from '@/services/ebook/common/EbookSearchViewModel';
import { ebookReaderStyles } from '@/library/view/modules/EbookReader/styles/ebookReaderStyles';

const TABS = ['toc', 'annotations', 'info'] as const;
export type EbookSidePanelKind = (typeof TABS)[number];
const TITLES = {
  toc: 'ebook.toc',
  annotations: 'ebook.annotations',
  info: 'library.info',
} as const;

export function EbookReaderSidePanel({
  kind,
  session,
  entry,
  coverUrl,
  open,
  search,
  onChange,
  onReturnToReader,
  onSelectToc,
  onRename,
  onUpdate,
  onDelete,
}: {
  readonly kind: EbookSidePanelKind;
  readonly session: EbookReaderSession;
  readonly entry: EbookCatalogEntry;
  readonly coverUrl?: string;
  readonly open: boolean;
  readonly search: EbookSearchViewModel;
  readonly onChange: (kind: EbookSidePanelKind) => void;
  readonly onReturnToReader: () => void;
  readonly onSelectToc: (item: TocItem) => void;
  readonly onUpdate: (id: string, changes: EbookAnnotationChanges) => Promise<void>;
  readonly onDelete: (id: string) => Promise<void>;
  readonly onRename: (title: string) => Promise<void>;
}) {
  const state = session.state;
  const locale = getCurrentLocale();
  const metadata = state.opened?.metadata;
  return (
    <ReaderDetailsSidebar<EbookSidePanelKind>
      id={desktopTestIds.ebookDetails}
      label={localize('ebook.details')}
      open={open}
      value={kind}
      onChange={onChange}
      items={TABS.map((tab) => ({
        value: tab,
        label: localize(TITLES[tab]),
        id: `ebook-tab-${tab}`,
        'aria-controls': `ebook-panel-${tab}`,
        'data-testid': tab === 'toc' ? 'ebook-tab-toc' : `ebook-toggle-${tab}`,
      }))}
    >
      {open && (
        <div
          key={kind}
          role="tabpanel"
          id={`ebook-panel-${kind}`}
          data-testid={`ebook-panel-${kind}`}
          aria-labelledby={`ebook-tab-${kind}`}
          className={
            kind === 'annotations' || kind === 'toc'
              ? annotationStyles.TabPanel
              : ebookReaderStyles.SidePanelBody
          }
        >
          {kind === 'toc' ? (
            <EbookSearchPanel
              search={search}
              onReturnToReader={onReturnToReader}
              emptyContent={
                <EbookTocList
                  items={state.toc}
                  currentId={state.currentTocId}
                  pageOf={session.hasPageToc ? undefined : (item) => session.pageOf(item.target)}
                  emptyLabel={localize(
                    state.status === 'loading' ? 'ebook.loading' : 'ebook.tocEmpty',
                  )}
                  onSelect={onSelectToc}
                />
              }
            />
          ) : kind === 'annotations' ? (
            <DesktopAnnotationList
              annotations={session.annotationItems}
              activeAnnotationId={state.activeAnnotation?.id ?? state.focusedAnnotationId}
              emptyLabel={localize('annotation.empty')}
              testId="ebook-annotation-list"
              onFocus={(id) => void session.goToAnnotation(id)}
              onUpdate={onUpdate}
              onDelete={onDelete}
            />
          ) : (
            <div className={ebookReaderStyles.InfoBody}>
              <EbookInfoList
                header={
                  <div className={ebookReaderStyles.InfoSummary}>
                    <div className={ebookReaderStyles.InfoHeader}>
                      <InlineEdit
                        as="h2"
                        value={entry.title}
                        ariaLabel={localize('ebook.rename')}
                        textClassName={ebookReaderStyles.InfoTitle}
                        restoreEmptyOnBlur
                        validate={(draft) =>
                          draft.trim()
                            ? { value: draft.trim() }
                            : { error: localize('webpage.titleRequired') }
                        }
                        onSave={onRename}
                      />
                      <p className={ebookReaderStyles.InfoAuthors}>
                        {ebookAuthorsLabel(entry.authors)}
                      </p>
                    </div>
                    <EbookCover url={coverUrl} title={entry.title} seed={entry.id} width={48} />
                  </div>
                }
                rows={ebookInfoFields(
                  {
                    title: entry.title,
                    authors: entry.authors,
                    fileType: entry.fileType,
                    fileName: entry.fileName,
                    size: entry.size,
                    publisher: metadata?.publisher ?? state.info?.publisher,
                    language: metadata?.language ?? state.info?.language,
                    publishedAt: metadata?.publishedAt ?? state.info?.publishedAt,
                    pages: state.page?.total,
                    importedAt: entry.importedAt,
                    lastReadAt: entry.lastReadAt,
                  },
                  locale,
                  (bytes) => formatBytes(bytes, locale),
                ).filter((field) => field.key !== 'title' && field.key !== 'authors')}
                description={ebookPlainDescription(
                  metadata?.description ?? state.info?.description,
                )}
              />
            </div>
          )}
        </div>
      )}
    </ReaderDetailsSidebar>
  );
}
