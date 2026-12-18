import { DesktopBookmarkReader } from '@/library/view/modules/WebpageReader/components/DesktopBookmarkReader/DesktopBookmarkReader';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { FilterEmptyState } from '@/library/view/shared/components/FilterEmptyState/FilterEmptyState';
import { OPEN_SMART_VIEW_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { IWebpageBrowsingService } from '@/library/services/webpage-browsing/webpageBrowsingService';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { motion } from '@/base/styles/motion';
import { onFrameDocumentReady } from '@/base/webpage-reader/onFrameDocumentReady';
import { readerFrameSandbox } from '@/base/webpage-reader/readerFrame';
import { bindReaderAppearance } from '@/base/webpage-reader/readerDocument';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import hamsterEmptyState from '@/assets/hamster-empty-state-gray.png';
import { Button, Divider, EmptyState, Spinner } from '@hamsterbase/ui';
import { CircleAlert, FileText, MessageSquarePlus, Upload } from 'lucide-react';
import { useCallback, useRef } from 'react';
import { DeletedWebpageBanner } from '@/library/view/modules/WebpageReader/components/DeletedWebpageBanner/DeletedWebpageBanner';
import { ReaderPlaceholder } from '@/library/view/modules/WebpageReader/components/ReaderPlaceholder/ReaderPlaceholder';
import type { WebpageReaderViewModel } from '@/library/view/modules/WebpageReader/view-models/WebpageReaderViewModel';
import { useDesktopUploadDialog } from '@/library/view/overlays/DesktopUploadDialog/useDesktopUploadDialog';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { libraryStyles } from '@/library/view/shared/styles/libraryStyles';
import { readerStyles } from '@/library/view/shared/styles/readerStyles';

/** 正文区域：按加载状态显示占位，就绪后渲染快照 iframe 并交给 ViewModel。 */
export function ReaderSurface({
  viewModel,
  showHeader,
}: {
  readonly viewModel: WebpageReaderViewModel;
  readonly showHeader: boolean;
}) {
  useWatchEvent(viewModel.onDidChange);
  const {
    phase,
    selected,
    emptyLibrary,
    error,
    webpage,
    documentUrl,
    displayMode,
    fadeIn,
    showLoading,
  } = viewModel.state;
  const commands = useService(ICommandService);
  const preferences = useService(IPreferencesService);
  const browsing = useService(IWebpageBrowsingService);
  useWatchEvent(browsing.onDidChange);
  const { activeView, viewStatus, ruleError, selectedDeleted } = browsing.state;
  const openUploadDialog = useDesktopUploadDialog();
  const rootRef = useRef<HTMLElement>(null);
  const noteIconRef = useRef<SVGSVGElement>(null);
  const addAnnotationIcon = useRef<SVGSVGElement>(null);
  const bindFrame = useCallback(
    (frame: HTMLIFrameElement | null) => {
      if (!frame || !documentUrl) return;
      return onFrameDocumentReady(frame, documentUrl, (doc) => {
        const root = rootRef.current;
        if (!root) return;
        const appearance =
          displayMode === 'reader'
            ? bindReaderAppearance(doc.documentElement, preferences, 'desktop', () =>
                viewModel.notifyLayoutAdjusted(),
              )
            : undefined;
        const detachFrame = viewModel.attachFrame(
          {
            root,
            frame,
            noteIcon: noteIconRef.current,
            addAnnotationIcon: addAnnotationIcon.current,
          },
          doc.URL,
        );
        return () => {
          detachFrame?.();
          appearance?.dispose();
        };
      });
    },
    [displayMode, documentUrl, preferences, viewModel],
  );

  if (phase === 'loading' && showLoading) {
    return (
      <ReaderPlaceholder
        showHeader={showHeader}
        icon={<Spinner className="size-[28px]" strokeWidth={1.3} />}
        testId={desktopTestIds.readerLoading}
        title={localize('library.loadingWebpage')}
      />
    );
  }

  if (phase === 'error') {
    return (
      <ReaderPlaceholder
        showHeader={showHeader}
        description={error ?? localize('library.webpageLoadFailed')}
        icon={<CircleAlert size={28} strokeWidth={1.3} />}
        testId={desktopTestIds.readerError}
        title={localize('library.webpageLoadFailed')}
      />
    );
  }

  if (!selected || phase === 'idle') {
    return (
      <section className={cx(libraryStyles.Panel, readerStyles.Root)}>
        {showHeader ? (
          <div aria-hidden className={readerStyles.Header}>
            <Divider edge="bottom" />
          </div>
        ) : null}
        <div className={readerStyles.Placeholder} data-testid={desktopTestIds.readerEmpty}>
          {activeView ? (
            <FilterEmptyState
              illustration={viewStatus === 'ok'}
              status={viewStatus}
              error={ruleError}
              subtitle={activeView.description.trim() || undefined}
              onEdit={() => void commands.executeCommand(OPEN_SMART_VIEW_COMMAND_ID, activeView.id)}
            />
          ) : (
            <EmptyState
              media={<img alt="" src={hamsterEmptyState} />}
              description={localize(emptyLibrary ? 'library.firstPage' : 'library.selectPage')}
              action={
                emptyLibrary ? (
                  <Button variant="secondary" onClick={openUploadDialog}>
                    <Upload size={16} strokeWidth={1.7} />
                    {localize('library.upload')}
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
      </section>
    );
  }

  const header = showHeader ? (
    <div aria-hidden className={readerStyles.Header}>
      <Divider edge="bottom" />
    </div>
  ) : null;

  if (webpage?.fileType === 'url') {
    return (
      <section className={cx(libraryStyles.Panel, readerStyles.Root)}>
        {header}
        {selectedDeleted && <DeletedWebpageBanner webpageId={webpage.id} />}
        <DesktopBookmarkReader key={webpage.id} webpage={webpage} />
      </section>
    );
  }

  if (!webpage || !documentUrl) {
    return (
      <section
        className={cx(libraryStyles.Panel, readerStyles.Root)}
        data-testid={desktopTestIds.readerPending}
      >
        {header}
      </section>
    );
  }

  return (
    <section
      ref={rootRef}
      className={cx(libraryStyles.Panel, readerStyles.Root)}
      data-testid={desktopTestIds.reader}
    >
      <span aria-hidden className={annotationStyles.NoteIconSource}>
        <FileText ref={noteIconRef} size={16} strokeWidth={1.8} />
        <MessageSquarePlus ref={addAnnotationIcon} aria-hidden size={16} strokeWidth={1.8} />
      </span>
      {header}
      {selectedDeleted ? <DeletedWebpageBanner webpageId={webpage.id} /> : null}
      <div className={readerStyles.Scroll}>
        <iframe
          key={documentUrl}
          ref={bindFrame}
          className={cx(readerStyles.SnapshotFrame, fadeIn && motion.documentFadeIn)}
          inert={phase !== 'ready'}
          title={`${localize(displayMode === 'reader' ? 'library.readerMode' : 'library.snapshot')} · ${webpage.title}`}
          sandbox={readerFrameSandbox}
          src={documentUrl}
          data-mode={displayMode}
          data-testid={
            displayMode === 'reader' ? desktopTestIds.readerDocument : desktopTestIds.snapshot
          }
        />
      </div>
    </section>
  );
}
