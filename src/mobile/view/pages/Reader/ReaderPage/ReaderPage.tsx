import { BookmarkBadge } from '@/base/react/webpage-import/BookmarkBadge/BookmarkBadge';
import { MobileBookmarkReader } from './MobileBookmarkReader/MobileBookmarkReader';
import { CircleAlert, FileText } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { onFrameDocumentReady, readerFrameSandbox } from '@hamsterbase-modules/webpage-reader';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import {
  MOBILE_INBOX_PATH,
  type MobileReaderLocationState,
} from '@/mobile/services/routes/mobileRoutes';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileReaderTools } from '@/mobile/view/shared/components/MobileReaderTools/MobileReaderTools';
import { MobileReaderToolsSheet } from '@/mobile/view/shared/components/MobileReaderTools/components/MobileReaderToolsSheet/MobileReaderToolsSheet';
import { MobileSegmented } from '@/mobile/view/shared/components/MobileSegmented/MobileSegmented';
import { MobileSkeleton } from '@/mobile/view/shared/components/MobileSkeleton/MobileSkeleton';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { IPreferencesService } from '@/platform/preferences/common/preferencesService';
import { MobileReaderAppearanceSheet } from './MobileReaderAppearanceSheet/MobileReaderAppearanceSheet';
import { MobileAnnotationListSheet } from './components/MobileAnnotationListSheet/MobileAnnotationListSheet';
import { MobileAnnotationPopover } from './components/MobileAnnotationPopover/MobileAnnotationPopover';
import { MobileAnnotationSheet } from './components/MobileAnnotationSheet/MobileAnnotationSheet';
import { MobileDeleteWebpageSheet } from './components/MobileDeleteWebpageSheet/MobileDeleteWebpageSheet';
import { MobileSelectionBar } from './components/MobileSelectionBar/MobileSelectionBar';
import { MobileTranslationSheet } from './components/MobileTranslationSheet/MobileTranslationSheet';
import { type ReaderToolSheet, useReaderTools } from './useReaderTools';

/** 移动端沉浸式阅读器：默认阅读模式，可切换原网页快照，滚动时隐藏工具栏。 */
export function ReaderPage() {
  const readerService = useService(IMobileReaderService);
  const preferences = useService(IPreferencesService);
  const location = useLocation();

  useWatchEvent(readerService.onDidChange);
  useWatchEvent(preferences.onDidChangeReaderAppearance);

  const [sheetState, setSheetState] = useState<{
    readonly webpageId: string;
    readonly sheet: ReaderToolSheet;
  }>();
  const [restoring, setRestoring] = useState(false);

  const state = readerService.state;
  const webpage = state.webpage;
  const { documentUrl } = state;
  const noteIconRef = useRef<SVGSVGElement>(null);
  const bindFrame = useCallback(
    (frame: HTMLIFrameElement | null) => {
      if (frame && documentUrl) {
        return onFrameDocumentReady(frame, documentUrl, () =>
          readerService.attachFrame(frame, documentUrl, noteIconRef.current),
        );
      }
    },
    [readerService, documentUrl],
  );

  const locationState = (location.state as MobileReaderLocationState | null) ?? undefined;
  const backTo = locationState?.backTo ?? MOBILE_INBOX_PATH;

  const appearanceDisabled = state.displayMode !== 'reader' || state.readerStatus !== 'ready';
  const activeSheet =
    webpage && sheetState?.webpageId === webpage.id
      ? sheetState.sheet === 'appearance' && appearanceDisabled
        ? undefined
        : sheetState.sheet
      : undefined;

  const openSheet = (sheet: ReaderToolSheet) => {
    if (!webpage) return;
    readerService.annotations.closePopover();
    setSheetState({ webpageId: webpage.id, sheet });
  };
  const closeSheet = () => setSheetState(undefined);

  const tools = useReaderTools(webpage, openSheet);
  const toolScene = webpage?.fileType === 'url' ? 'bookmark' : 'webpage';

  const progressPercent = Math.round(state.scrollProgress * 100);
  const chromeHidden = state.chromeHidden;
  const annotationTarget = readerService.annotations.target;
  const annotationPopover = readerService.annotations.popover;

  return (
    <>
      <main
        className={state.displayMode === 'snapshot' ? 'm-reader-page is-snapshot' : 'm-reader-page'}
        data-reader-theme={
          state.displayMode === 'reader' ? preferences.readerAppearance.paperTheme : undefined
        }
        data-testid="mobile-reader-page"
      >
        <span hidden>
          <FileText ref={noteIconRef} size={16} strokeWidth={1.8} />
        </span>
        {webpage && state.documentUrl ? (
          <div className="m-reader-progress" aria-hidden>
            <div className="m-reader-progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>
        ) : null}

        <MobileTopBar
          backTo={backTo}
          // 从应用内列表打开时回退一步，避免历史中重复留下来源页；直达链接没有来源，替换为后备页。
          replaceBack={!locationState?.backTo}
          className={chromeHidden ? 'is-reader-bar is-hidden' : 'is-reader-bar'}
          center={
            webpage?.fileType === 'url' ? (
              <BookmarkBadge className="m-glass" />
            ) : state.readerStatus === 'ready' ? (
              <MobileSegmented
                label={localize('library.displayMode')}
                testId="mobile-reader-mode-toggle"
                value={state.displayMode}
                options={[
                  { value: 'reader', label: localize('library.readerView') },
                  { value: 'snapshot', label: localize('library.originalView') },
                ]}
                onChange={(next) => readerService.setPreferredMode(next)}
              />
            ) : undefined
          }
        />

        {state.deleted ? (
          <div ref={readerService.attachDeletedBanner} className="m-reader-banner" role="status">
            <span>{localize('webpage.deletedBanner')}</span>
            <button
              type="button"
              className="m-link-button"
              style={{ color: 'inherit' }}
              disabled={restoring}
              onClick={() => {
                setRestoring(true);
                void readerService.restoreDeletedWebpage().finally(() => setRestoring(false));
              }}
            >
              {localize(restoring ? 'webpage.restoring' : 'webpage.restore')}
            </button>
          </div>
        ) : null}

        <div
          className={state.displayMode === 'reader' ? 'm-reader-stage is-reader' : 'm-reader-stage'}
        >
          {webpage?.fileType === 'url' ? (
            <MobileBookmarkReader key={webpage.id} webpage={webpage} />
          ) : state.documentUrl ? (
            <iframe
              key={state.documentUrl}
              src={state.documentUrl}
              title={webpage?.title ?? localize('library.snapshot')}
              sandbox={readerFrameSandbox}
              className={state.fadeIn ? 'm-reader-frame is-fade-in' : 'm-reader-frame'}
              data-testid="mobile-reader-iframe"
              ref={bindFrame}
            />
          ) : null}

          {state.phase === 'error' ? (
            <div className="m-reader-overlay">
              <MobileEmptyState
                icon={<CircleAlert size={20} strokeWidth={1.7} />}
                title={localize('library.webpageLoadFailed')}
                description={state.error}
                action={
                  <button
                    type="button"
                    className="m-button"
                    onClick={() => readerService.retryLoad()}
                  >
                    {localize('common.retry')}
                  </button>
                }
              />
            </div>
          ) : !state.documentUrl && state.showLoading ? (
            <div className="m-reader-overlay">
              <div style={{ width: '100%' }}>
                <MobileSkeleton rows={4} />
              </div>
            </div>
          ) : null}
        </div>

        {webpage && annotationPopover ? (
          <MobileAnnotationPopover
            key={annotationPopover.annotation.id}
            target={annotationPopover}
          />
        ) : null}

        {webpage && readerService.annotations.hasSelection ? (
          <MobileSelectionBar />
        ) : webpage ? (
          <MobileReaderTools
            label={localize('webpage.actions')}
            scene={toolScene}
            tools={tools}
            concealed={chromeHidden}
            testId="mobile-reader-dock"
            onCustomize={() => openSheet('tools')}
          />
        ) : null}
      </main>
      {/* 纸张主题会改写 main 内的颜色变量，抽屉放在外面才能保持应用主题。 */}
      <MobileDeleteWebpageSheet
        webpage={activeSheet === 'delete' ? webpage : undefined}
        onClose={closeSheet}
      />
      <MobileAnnotationListSheet
        open={activeSheet === 'annotations' && !annotationTarget}
        onClose={closeSheet}
      />
      {annotationTarget ? (
        <MobileAnnotationSheet key={annotationTarget.annotation.id} target={annotationTarget} />
      ) : null}
      <MobileReaderAppearanceSheet open={activeSheet === 'appearance'} onClose={closeSheet} />
      <MobileTranslationSheet open={activeSheet === 'translation'} onClose={closeSheet} />
      <MobileReaderToolsSheet
        open={activeSheet === 'tools'}
        scene={toolScene}
        tools={tools}
        onClose={closeSheet}
      />
    </>
  );
}
