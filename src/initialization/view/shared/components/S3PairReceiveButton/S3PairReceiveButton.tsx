import { Button, Dialog, Input, Spinner } from '@hamsterbase/ui';
import { ChevronRight, CircleAlert, CircleCheck, KeyRound } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import type { LibraryConnection } from '@/core/libraryConnectionQr';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import {
  startReceiverPairing,
  type ReceiverPairingController,
  type ReceiverPairingState,
} from '@/services/synapse/common/libraryConnectionPairing';
import { s3PairReceiveStyles as styles } from './styles/s3PairReceiveStyles';

/** 桌面/Web S3 恢复页「使用配对码」入口：输入 6 位码后展示 4 位验证码，收到连接信息后预填表单。 */
export function S3PairReceiveButton({
  busy,
  importedName,
  onRead,
}: {
  readonly busy: boolean;
  readonly importedName?: string;
  readonly onRead: (connection: LibraryConnection) => void;
}) {
  const analytics = useService(IAnalyticsService);
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [inputError, setInputError] = useState<string>();
  const [state, setState] = useState<ReceiverPairingState>();
  const controllerRef = useRef<ReceiverPairingController>(undefined);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const refocusInputRef = useRef(false);

  const attachCodeInput = useCallback((node: HTMLInputElement | null) => {
    codeInputRef.current = node;
    if (node && refocusInputRef.current) {
      refocusInputRef.current = false;
      node.focus();
    }
  }, []);

  const disposeController = useCallback(() => {
    controllerRef.current?.dispose();
    controllerRef.current = undefined;
  }, []);

  const attachLifecycle = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      return () => disposeController();
    },
    [disposeController],
  );

  const openDialog = () => {
    disposeController();
    setCodeInput('');
    setInputError(undefined);
    setState(undefined);
    refocusInputRef.current = false;
    setOpen(true);
  };

  const closeDialog = () => {
    disposeController();
    setOpen(false);
    setState(undefined);
    setInputError(undefined);
  };

  const resetToInput = () => {
    disposeController();
    setCodeInput('');
    setState(undefined);
    setInputError(undefined);
    refocusInputRef.current = true;
  };

  const joinWithCode = () => {
    const digits = codeInput.replace(/\D/g, '');
    if (digits.length !== 6) {
      setInputError(localize('libraryConnectionPair.codeFormatInvalid'));
      return;
    }
    setInputError(undefined);
    disposeController();
    const controller = startReceiverPairing(digits, (next) => {
      if (next.phase === 'received') {
        controllerRef.current = undefined;
        analytics.track(ANALYTICS_EVENTS.SYNC_PAIR_RECEIVED);
        setOpen(false);
        setState(undefined);
        onRead(next.connection);
        return;
      }
      if (next.phase === 'join_failed') {
        controllerRef.current = undefined;
        refocusInputRef.current = true;
        setState(undefined);
        setInputError(next.message);
        return;
      }
      setState(next);
    });
    controllerRef.current = controller;
  };

  return (
    <div ref={attachLifecycle} className={styles.Wrapper}>
      <button
        type="button"
        className={styles.TriggerRow}
        disabled={busy}
        data-testid="desktop-restore-pair-code"
        onClick={openDialog}
      >
        <span className={styles.TriggerIcon} aria-hidden="true">
          <KeyRound size={16} strokeWidth={1.75} />
        </span>
        <span className={styles.TriggerBody}>
          <span className={styles.TriggerTitle}>
            {localize(
              importedName
                ? 'libraryConnectionPair.receiveAgain'
                : 'libraryConnectionPair.receiveTitle',
            )}
          </span>
          <span className={styles.TriggerSubtitle}>
            {localize('libraryConnectionPair.receiveDescription')}
          </span>
        </span>
        <ChevronRight aria-hidden size={16} strokeWidth={1.75} className={styles.TriggerChevron} />
      </button>

      {importedName ? (
        <p
          className={styles.ImportedBanner}
          role="status"
          data-testid="desktop-restore-pair-result"
        >
          <CircleCheck aria-hidden size={15} strokeWidth={1.8} className={styles.ImportedIcon} />
          <span>{localize('libraryConnectionQr.imported', { name: importedName })}</span>
        </p>
      ) : null}

      <Dialog
        open={open}
        title={localize('libraryConnectionPair.receiveTitle')}
        description={localize('libraryConnectionPair.receiveInputHint')}
        closeLabel={localize('common.close')}
        initialFocusRef={codeInputRef}
        footer={
          !state ? (
            <div className={styles.FooterActions}>
              <Button type="button" size="sm" variant="secondary" onClick={closeDialog}>
                {localize('common.cancel')}
              </Button>
              <Button
                form={formId}
                type="submit"
                size="sm"
                disabled={codeInput.length !== 6}
                data-testid="desktop-pair-code-submit"
              >
                {localize('libraryConnectionPair.receiveJoin')}
              </Button>
            </div>
          ) : undefined
        }
        onClose={closeDialog}
        width={420}
        data-testid="desktop-pair-receive-dialog"
      >
        <div className={styles.DialogBody}>
          {!state ? (
            <form
              id={formId}
              className={styles.InputForm}
              onSubmit={(event) => {
                event.preventDefault();
                joinWithCode();
              }}
            >
              <Input
                ref={attachCodeInput}
                className={styles.CodeInput}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder={localize('libraryConnectionPair.receiveInputPlaceholder')}
                value={codeInput}
                data-testid="desktop-pair-code-input"
                onChange={(event) => {
                  setCodeInput(event.target.value.replace(/\D/g, '').slice(0, 6));
                  if (inputError) setInputError(undefined);
                }}
              />
              {inputError ? (
                <p className={styles.ErrorText} role="alert">
                  {inputError}
                </p>
              ) : null}
            </form>
          ) : (
            <div className={styles.Box}>
              {state.phase === 'joining' || state.phase === 'decrypting' ? (
                <>
                  <Spinner
                    size="lg"
                    strokeWidth={1.75}
                    label={localize(
                      state.phase === 'joining'
                        ? 'libraryConnectionPair.receiveJoining'
                        : 'libraryConnectionPair.receiveDecrypting',
                    )}
                  />
                  <p className={styles.StatusText}>
                    {localize(
                      state.phase === 'joining'
                        ? 'libraryConnectionPair.receiveJoining'
                        : 'libraryConnectionPair.receiveDecrypting',
                    )}
                  </p>
                </>
              ) : state.phase === 'waiting_sender' ? (
                <>
                  <p className={styles.Title}>
                    {localize('libraryConnectionPair.receiveVerifyTitle')}
                  </p>
                  <p className={styles.VerifyCode} data-testid="desktop-pair-verify-code">
                    {state.verifyCode}
                  </p>
                  <p className={styles.Hint}>
                    {localize('libraryConnectionPair.receiveVerifyHint')}
                  </p>
                  <p className={styles.StatusText}>
                    {localize('libraryConnectionPair.receiveWaiting')}
                  </p>
                  <div className={styles.Actions}>
                    <Button type="button" size="sm" variant="secondary" onClick={resetToInput}>
                      {localize('common.cancel')}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <CircleAlert
                    aria-hidden
                    size={22}
                    strokeWidth={1.75}
                    className={styles.ErrorIcon}
                  />
                  <p role="alert" className={styles.ErrorText}>
                    {state.phase === 'expired'
                      ? localize('libraryConnectionPair.expired')
                      : state.phase === 'cancelled'
                        ? state.reason
                        : state.phase === 'failed'
                          ? state.message
                          : ''}
                  </p>
                  <div className={styles.Actions}>
                    <Button type="button" size="sm" variant="secondary" onClick={resetToInput}>
                      {localize('common.retry')}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
