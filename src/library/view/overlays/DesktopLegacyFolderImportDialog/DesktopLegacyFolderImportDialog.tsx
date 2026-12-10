import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  DESKTOP_LEGACY_FOLDER_IMPORT_DIALOG_ID,
  DesktopLegacyFolderImportController,
} from '@/library/view/overlays/DesktopLegacyFolderImportDialog/components/DesktopLegacyFolderImportController';
import { legacyFolderImportStyles as styles } from '@/library/view/overlays/DesktopLegacyFolderImportDialog/styles/legacyFolderImportStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { Button, Dialog, Divider, Spinner } from '@hamsterbase/ui';
import { useCallback, useRef, type ReactNode } from 'react';

export function DesktopLegacyFolderImportDialog() {
  const wasRunningRef = useRef(false);

  const attachPrimaryActionButton = useCallback((node: HTMLButtonElement | null) => {
    if (!node || !wasRunningRef.current) return;
    wasRunningRef.current = false;
    node.focus();
  }, []);

  const desktopOverlayService = useService(IDesktopOverlayService);
  useWatchEvent(desktopOverlayService.onOverlayChange);
  const controller = desktopOverlayService.getOverlay<DesktopLegacyFolderImportController>(
    DESKTOP_LEGACY_FOLDER_IMPORT_DIALOG_ID,
  );
  useWatchEvent(controller?.onDidChange);
  if (!controller) {
    wasRunningRef.current = false;
    return null;
  }

  const { state, running, stopping, showFailures } = controller;
  if (running) {
    wasRunningRef.current = true;
  }
  const progressPercent =
    state.total > 0 ? Math.min(100, Math.round((state.processed / state.total) * 100)) : 0;

  const failureToggle =
    state.failedItems.length > 0 ? (
      <button
        type="button"
        className={styles.FailureToggle}
        aria-expanded={showFailures}
        onClick={() => controller.toggleFailures()}
      >
        {localize('hamsterbaseImport.statFailed', { count: state.failedCount })}
      </button>
    ) : null;

  let statusContent: ReactNode = <div className={styles.StatusSlot} />;
  if (state.phase === 'scanning') {
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        data-testid={desktopTestIds.legacyFolderImportProgress}
      >
        <Spinner size="sm" strokeWidth={2} />
        <span className={styles.StatusText}>{localize('legacyFolderImport.statusScanning')}</span>
      </div>
    );
  } else if (state.phase === 'importing') {
    const countText = state.total > 0 ? `${state.processed} / ${state.total}` : undefined;
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        title={state.currentTitle}
        data-current-title={state.currentTitle}
        data-testid={desktopTestIds.legacyFolderImportProgress}
      >
        <Spinner size="sm" strokeWidth={2} />
        <span className={styles.StatusText}>{localize('hamsterbaseImport.statusImporting')}</span>
        {countText ? <span className={styles.StatusCount}>{countText}</span> : null}
      </div>
    );
  } else if (state.phase === 'saving') {
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        data-testid={desktopTestIds.legacyFolderImportProgress}
      >
        <Spinner size="sm" strokeWidth={2} />
        <span className={styles.StatusText}>{localize('legacyFolderImport.statusSaving')}</span>
      </div>
    );
  } else if (state.phase === 'done') {
    const summary =
      state.total === 0
        ? localize('hamsterbaseImport.statusEmpty')
        : state.skipped > 0
          ? `${localize('hamsterbaseImport.statImported', { count: state.imported })} · ${localize('hamsterbaseImport.statSkipped', { count: state.skipped })}`
          : localize('hamsterbaseImport.statImported', { count: state.imported });
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        title={summary}
        data-testid={desktopTestIds.legacyFolderImportProgress}
      >
        <span className={styles.StatusText}>{summary}</span>
      </div>
    );
  } else if (state.phase === 'stopped') {
    const summary =
      state.imported > 0
        ? `${localize('hamsterbaseImport.statusStopped')} · ${localize('hamsterbaseImport.statImported', { count: state.imported })}`
        : localize('hamsterbaseImport.statusStopped');
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        title={summary}
        data-testid={desktopTestIds.legacyFolderImportProgress}
      >
        <span className={styles.StatusText}>{summary}</span>
        {failureToggle ? (
          <>
            <span aria-hidden className={styles.StatusSeparator}>
              ·
            </span>
            {failureToggle}
          </>
        ) : null}
      </div>
    );
  } else if (state.phase === 'partial') {
    const importedLabel = localize('hamsterbaseImport.statImported', { count: state.imported });
    const failedLabel = localize('hamsterbaseImport.statFailed', { count: state.failedCount });
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        data-testid={desktopTestIds.legacyFolderImportProgress}
      >
        <span className={styles.StatusText}>{importedLabel}</span>
        <span aria-hidden className={styles.StatusSeparator}>
          ·
        </span>
        {failureToggle ?? <span className={styles.StatusError}>{failedLabel}</span>}
      </div>
    );
  } else if (state.phase === 'error' && failureToggle) {
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        data-testid={desktopTestIds.legacyFolderImportProgress}
      >
        {failureToggle}
      </div>
    );
  }

  const isErrorPhase = state.phase === 'error';

  return (
    <Dialog
      title={localize('legacyFolderImport.dialogTitle')}
      description={localize('legacyFolderImport.dialogDescription')}
      busy={running}
      zIndex={controller.zIndex}
      width={480}
      closeLabel={localize('common.close')}
      data-testid={desktopTestIds.legacyFolderImportDialog}
      onClose={() => controller.close()}
      footer={
        <div className={styles.FooterShell}>
          <div className={styles.ProgressRail} aria-hidden>
            {state.phase === 'importing' && state.total > 0 ? (
              <div className={styles.ProgressTrack}>
                <div className={styles.ProgressFill} style={{ width: `${progressPercent}%` }} />
              </div>
            ) : state.phase === 'scanning' || state.phase === 'saving' ? (
              <div className={styles.ProgressTrack}>
                <div className={styles.ProgressIndeterminate} />
              </div>
            ) : (
              <div className={styles.ProgressHairline} />
            )}
          </div>
          <div className={styles.FooterRow}>
            {statusContent}
            <div className={styles.FooterActions}>
              {running ? (
                <Button
                  variant="secondary"
                  disabled={stopping || state.phase === 'saving'}
                  data-testid={desktopTestIds.legacyFolderImportStop}
                  onClick={() => controller.stop()}
                >
                  {stopping
                    ? localize('legacyFolderImport.stopping')
                    : localize('hamsterbaseImport.stop')}
                </Button>
              ) : isErrorPhase ? (
                <>
                  <Button variant="secondary" onClick={() => controller.close()}>
                    {localize('common.close')}
                  </Button>
                  <Button
                    ref={attachPrimaryActionButton}
                    data-testid={desktopTestIds.legacyFolderImportChooseAgain}
                    onClick={() => void controller.chooseAndRestart()}
                  >
                    {localize('legacyFolderImport.chooseAnotherFolder')}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    data-testid={desktopTestIds.legacyFolderImportChooseAgain}
                    onClick={() => void controller.chooseAndRestart()}
                  >
                    {localize('legacyFolderImport.chooseAnotherFolder')}
                  </Button>
                  <Button ref={attachPrimaryActionButton} onClick={() => controller.close()}>
                    {localize('common.close')}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      }
    >
      {state.folder ? (
        <div className={styles.FolderSection}>
          <div className={styles.FolderLabel}>{localize('legacyFolderImport.folderLabel')}</div>
          <div className={styles.FolderPath} data-testid={desktopTestIds.legacyFolderImportPath}>
            {state.folder}
          </div>
        </div>
      ) : null}

      {state.error ? (
        <p
          className={styles.BodyError}
          role="alert"
          data-testid={desktopTestIds.legacyFolderImportError}
        >
          {state.error}
        </p>
      ) : null}

      {showFailures && state.failedItems.length > 0 ? (
        <div className={styles.FailureSection}>
          <Divider edge="top" />
          <div className={styles.FailureList} role="log">
            {state.failedItems.map((failure) => (
              <div key={failure.id} className={styles.FailureItem}>
                <span className={styles.FailureTitle}>{failure.title}</span>
                <span className={styles.FailureReason}>{failure.error}</span>
              </div>
            ))}
          </div>
          {state.failedCount > state.failedItems.length ? (
            <div className={styles.FailureMore}>
              {localize('hamsterbaseImport.failuresTruncated', {
                shown: state.failedItems.length,
                total: state.failedCount,
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
