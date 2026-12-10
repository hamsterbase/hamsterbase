import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  DESKTOP_HAMSTERBASE_IMPORT_DIALOG_ID,
  DesktopHamsterbaseImportController,
} from '@/library/view/overlays/DesktopHamsterbaseImportDialog/components/DesktopHamsterbaseImportController';
import { hamsterbaseImportStyles as styles } from '@/library/view/overlays/DesktopHamsterbaseImportDialog/styles/hamsterbaseImportStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { Button, Dialog, Divider, Form, Spinner } from '@hamsterbase/ui';
import { useCallback, useId, useRef, type ReactNode } from 'react';

export function DesktopHamsterbaseImportDialog() {
  const formId = useId();
  const urlInputRef = useRef<HTMLInputElement>(null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const wasRunningRef = useRef(false);

  const attachStopButton = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return;
    wasRunningRef.current = true;
    node.focus();
  }, []);

  const attachCloseButton = useCallback((node: HTMLButtonElement | null) => {
    if (!node || !wasRunningRef.current) return;
    wasRunningRef.current = false;
    node.focus();
  }, []);

  const desktopOverlayService = useService(IDesktopOverlayService);
  useWatchEvent(desktopOverlayService.onOverlayChange);
  const controller = desktopOverlayService.getOverlay<DesktopHamsterbaseImportController>(
    DESKTOP_HAMSTERBASE_IMPORT_DIALOG_ID,
  );
  useWatchEvent(controller?.onDidChange);
  if (!controller) {
    wasRunningRef.current = false;
    return null;
  }

  const { session, fieldErrors, showFailures } = controller;
  const progressPercent =
    session.total > 0 ? Math.round((session.processed / session.total) * 100) : 0;

  let statusContent: ReactNode = <div className={styles.StatusSlot} />;
  if (session.phase === 'listing') {
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        data-testid={desktopTestIds.hamsterbaseImportProgress}
      >
        <Spinner size="sm" strokeWidth={2} />
        <span className={styles.StatusText}>
          {localize('hamsterbaseImport.statusListing', { count: session.total })}
        </span>
      </div>
    );
  } else if (session.phase === 'importing') {
    const countText = session.total > 0 ? `${session.processed} / ${session.total}` : undefined;
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        title={session.currentTitle}
        data-current-title={session.currentTitle}
        data-testid={desktopTestIds.hamsterbaseImportProgress}
      >
        <Spinner size="sm" strokeWidth={2} />
        <span className={styles.StatusText}>{localize('hamsterbaseImport.statusImporting')}</span>
        {countText ? <span className={styles.StatusCount}>{countText}</span> : null}
      </div>
    );
  } else if (session.phase === 'done') {
    const summary =
      session.total === 0
        ? localize('hamsterbaseImport.statusEmpty')
        : session.skipped > 0
          ? `${localize('hamsterbaseImport.statImported', { count: session.imported })} · ${localize('hamsterbaseImport.statSkipped', { count: session.skipped })}`
          : localize('hamsterbaseImport.statImported', { count: session.imported });
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        title={summary}
        data-testid={desktopTestIds.hamsterbaseImportProgress}
      >
        <span className={styles.StatusText}>{summary}</span>
      </div>
    );
  } else if (session.phase === 'stopped') {
    const summary =
      session.imported > 0
        ? `${localize('hamsterbaseImport.statusStopped')} · ${localize('hamsterbaseImport.statImported', { count: session.imported })}`
        : localize('hamsterbaseImport.statusStopped');
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        title={summary}
        data-testid={desktopTestIds.hamsterbaseImportProgress}
      >
        <span className={styles.StatusText}>{summary}</span>
      </div>
    );
  } else if (session.phase === 'partial') {
    const importedLabel = localize('hamsterbaseImport.statImported', { count: session.imported });
    const failedLabel = localize('hamsterbaseImport.statFailed', { count: session.failedCount });
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="status"
        data-testid={desktopTestIds.hamsterbaseImportProgress}
      >
        <span className={styles.StatusText}>{importedLabel}</span>
        <span aria-hidden className={styles.StatusSeparator}>
          ·
        </span>
        {session.failedItems.length > 0 ? (
          <button
            type="button"
            className={styles.FailureToggle}
            aria-expanded={showFailures}
            onClick={() => controller.toggleFailures()}
          >
            {failedLabel}
          </button>
        ) : (
          <span className={styles.StatusError}>{failedLabel}</span>
        )}
      </div>
    );
  } else if (session.error) {
    statusContent = (
      <div
        className={styles.StatusSlot}
        role="alert"
        title={session.error}
        data-testid={desktopTestIds.hamsterbaseImportError}
      >
        <span className={styles.StatusError}>{session.error}</span>
      </div>
    );
  }

  return (
    <Dialog
      title={localize('hamsterbaseImport.dialogTitle')}
      description={localize('hamsterbaseImport.dialogDescription')}
      busy={session.running}
      zIndex={controller.zIndex}
      width={480}
      initialFocusRef={urlInputRef}
      closeLabel={localize('common.close')}
      data-testid={desktopTestIds.hamsterbaseImportDialog}
      onClose={() => controller.close()}
      footer={
        <div className={styles.FooterShell}>
          <div className={styles.ProgressRail} aria-hidden>
            {session.phase === 'importing' && session.total > 0 ? (
              <div className={styles.ProgressTrack}>
                <div className={styles.ProgressFill} style={{ width: `${progressPercent}%` }} />
              </div>
            ) : session.phase === 'listing' ? (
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
              {session.running ? (
                <Button
                  ref={attachStopButton}
                  variant="secondary"
                  data-testid={desktopTestIds.hamsterbaseImportStop}
                  onClick={() => session.stop()}
                >
                  {localize('hamsterbaseImport.stop')}
                </Button>
              ) : (
                <>
                  <Button
                    ref={attachCloseButton}
                    variant="secondary"
                    onClick={() => controller.close()}
                  >
                    {localize('common.close')}
                  </Button>
                  <Button
                    type="submit"
                    form={formId}
                    data-testid={desktopTestIds.hamsterbaseImportSubmit}
                  >
                    {localize(
                      session.phase === 'done' ||
                        session.phase === 'partial' ||
                        session.phase === 'stopped'
                        ? 'hamsterbaseImport.restart'
                        : 'hamsterbaseImport.start',
                    )}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      }
    >
      <Form
        id={formId}
        className={styles.Form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const invalidField = controller.submit();
          if (invalidField === 'url') urlInputRef.current?.focus();
          else if (invalidField === 'apiKey') apiKeyInputRef.current?.focus();
        }}
        items={[
          {
            id: 'url',
            type: 'input',
            inputType: 'url',
            ref: urlInputRef,
            label: localize('hamsterbaseImport.urlLabel'),
            placeholder: localize('hamsterbaseImport.urlPlaceholder'),
            value: session.url,
            error: fieldErrors.url,
            autoCapitalize: 'none',
            autoComplete: 'off',
            spellCheck: false,
            readOnly: session.running,
            'data-testid': desktopTestIds.hamsterbaseImportUrl,
            onChange: (value) => controller.setUrl(value),
          },
          {
            id: 'apiKey',
            type: 'password',
            ref: apiKeyInputRef,
            label: localize('hamsterbaseImport.apiKeyLabel'),
            description: localize('hamsterbaseImport.apiKeyHint'),
            placeholder: localize('hamsterbaseImport.apiKeyPlaceholder'),
            showLabel: localize('common.show'),
            hideLabel: localize('common.hide'),
            value: session.apiKey,
            error: fieldErrors.apiKey,
            autoCapitalize: 'none',
            autoComplete: 'off',
            spellCheck: false,
            readOnly: session.running,
            'data-testid': desktopTestIds.hamsterbaseImportApiKey,
            onChange: (value) => controller.setApiKey(value),
          },
        ]}
      />

      {showFailures && session.failedItems.length > 0 ? (
        <div className={styles.FailureSection}>
          <Divider edge="top" />
          <div className={styles.FailureList} role="log">
            {session.failedItems.map((failure) => (
              <div key={failure.id} className={styles.FailureItem}>
                <span className={styles.FailureTitle}>{failure.title}</span>
                <span className={styles.FailureReason}>{failure.error}</span>
              </div>
            ))}
          </div>
          {session.failedCount > session.failedItems.length ? (
            <div className={styles.FailureMore}>
              {localize('hamsterbaseImport.failuresTruncated', {
                shown: session.failedItems.length,
                total: session.failedCount,
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
