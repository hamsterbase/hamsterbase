import './mobileLibraryPairReceiver.css';
import { Sheet } from '@hamsterbase/ui/mobile';
import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import type { LibraryConnection } from '@/core/libraryConnectionQr';
import {
  startReceiverPairing,
  type ReceiverPairingController,
  type ReceiverPairingState,
} from '@/services/synapse/common/libraryConnectionPairing';

/** 移动端输入 6 位配对码并展示 4 位验证码，收到加密连接资料后回调预填表单。 */
export function MobileLibraryPairReceiver({
  onRead,
  onClose,
}: {
  readonly onRead: (connection: LibraryConnection) => void;
  readonly onClose: () => void;
}) {
  const [codeInput, setCodeInput] = useState('');
  const [inputError, setInputError] = useState<string>();
  const [state, setState] = useState<ReceiverPairingState>();
  const controllerRef = useRef<ReceiverPairingController>(undefined);
  const refocusInputRef = useRef(false);

  const attachCodeInput = useCallback((node: HTMLInputElement | null) => {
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

  const resetToInput = () => {
    disposeController();
    setCodeInput('');
    setState(undefined);
    setInputError(undefined);
    refocusInputRef.current = true;
  };

  return (
    <Sheet
      open
      placement="center"
      aria-label={localize('libraryConnectionPair.receiveTitle')}
      data-testid="mobile-library-pair-receiver"
      onClose={() => {
        disposeController();
        onClose();
      }}
    >
      <div ref={attachLifecycle} className="m-library-pair-box">
        {!state ? (
          <>
            <p className="m-library-pair-title">
              {localize('libraryConnectionPair.receiveInputTitle')}
            </p>
            <p className="m-library-pair-hint">
              {localize('libraryConnectionPair.receiveInputHint')}
            </p>
            <form
              className="m-library-pair-form"
              onSubmit={(event) => {
                event.preventDefault();
                joinWithCode();
              }}
            >
              <div className={inputError ? 'm-input-box is-invalid' : 'm-input-box'}>
                <input
                  ref={attachCodeInput}
                  className="m-input m-mono m-library-pair-code-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder={localize('libraryConnectionPair.receiveInputPlaceholder')}
                  value={codeInput}
                  data-testid="mobile-pair-code-input"
                  onChange={(event) => {
                    setCodeInput(event.target.value.replace(/\D/g, '').slice(0, 6));
                    if (inputError) setInputError(undefined);
                  }}
                />
              </div>
              {inputError ? (
                <p className="m-library-pair-error" role="alert">
                  {inputError}
                </p>
              ) : null}
              <div className="m-library-pair-actions">
                <button
                  type="submit"
                  className="m-button is-primary"
                  disabled={codeInput.length !== 6}
                  data-testid="mobile-pair-code-submit"
                >
                  {localize('libraryConnectionPair.receiveJoin')}
                </button>
              </div>
            </form>
          </>
        ) : state.phase === 'joining' || state.phase === 'decrypting' ? (
          <>
            <LoaderCircle aria-hidden size={22} strokeWidth={1.75} className="m-spin" />
            <p className="m-library-pair-status">
              {localize(
                state.phase === 'joining'
                  ? 'libraryConnectionPair.receiveJoining'
                  : 'libraryConnectionPair.receiveDecrypting',
              )}
            </p>
          </>
        ) : state.phase === 'waiting_sender' ? (
          <>
            <p className="m-library-pair-title">
              {localize('libraryConnectionPair.receiveVerifyTitle')}
            </p>
            <p className="m-library-pair-code m-mono" data-testid="mobile-pair-verify-code">
              {state.verifyCode}
            </p>
            <p className="m-library-pair-hint">
              {localize('libraryConnectionPair.receiveVerifyHint')}
            </p>
            <p className="m-library-pair-status">
              {localize('libraryConnectionPair.receiveWaiting')}
            </p>
            <div className="m-library-pair-actions">
              <button type="button" className="m-button" onClick={resetToInput}>
                {localize('common.cancel')}
              </button>
            </div>
          </>
        ) : (
          <>
            <CircleAlert
              aria-hidden
              size={22}
              strokeWidth={1.75}
              className="m-library-pair-icon-danger"
            />
            <p className="m-library-pair-error" role="alert">
              {state.phase === 'expired'
                ? localize('libraryConnectionPair.expired')
                : state.phase === 'cancelled'
                  ? state.reason
                  : state.phase === 'failed'
                    ? state.message
                    : ''}
            </p>
            <div className="m-library-pair-actions">
              <button type="button" className="m-button" onClick={resetToInput}>
                {localize('common.retry')}
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
