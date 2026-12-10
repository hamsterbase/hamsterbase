import { Button, Input, Spinner } from '@hamsterbase/ui';
import { CircleAlert, CircleCheck, RefreshCw } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import type { LibraryConnection } from '@/core/libraryConnectionQr';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import {
  startSenderPairing,
  type SenderPairingController,
  type SenderPairingState,
} from '@/services/synapse/common/libraryConnectionPairing';
import { libraryConnectionQrStyles as styles } from '../../styles/libraryConnectionQrStyles';

function formatSixDigitCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** 桌面/Web/iPad 配对码发送面板：生成 6 位码，新设备加入后要求输入 4 位验证码并端到端加密传输。 */
export function LibraryConnectionPairPanel({
  loadConnection,
  onBusyChange,
}: {
  readonly loadConnection: () => Promise<LibraryConnection>;
  readonly onBusyChange?: (busy: boolean) => void;
}) {
  const analytics = useService(IAnalyticsService);
  const [state, setState] = useState<SenderPairingState>({ phase: 'loading' });
  const [verifyInput, setVerifyInput] = useState('');
  const [attempt, setAttempt] = useState(0);
  const controllerRef = useRef<SenderPairingController>(undefined);
  const analyticsRef = useRef(analytics);
  analyticsRef.current = analytics;
  // 宿主在同步状态变化时可能重新传入回调，用 ref 持有最新引用，避免重渲染取消当前配对码。
  const loadConnectionRef = useRef(loadConnection);
  loadConnectionRef.current = loadConnection;
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;

  const attachSession = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    let trackedShown = false;
    const controller = startSenderPairing(
      () => loadConnectionRef.current(),
      (next) => {
        if (next.phase === 'waiting' && !trackedShown) {
          trackedShown = true;
          analyticsRef.current.track(ANALYTICS_EVENTS.SYNC_PAIR_SHOWN);
        }
        setState(next);
        onBusyChangeRef.current?.(next.phase === 'sending');
      },
    );
    controllerRef.current = controller;
    return () => {
      if (controllerRef.current === controller) controllerRef.current = undefined;
      onBusyChangeRef.current?.(false);
      controller.dispose();
    };
  }, []);

  const focusVerifyInput = useCallback((node: HTMLInputElement | null) => {
    node?.focus();
  }, []);

  const restart = () => {
    controllerRef.current?.dispose();
    controllerRef.current = undefined;
    setVerifyInput('');
    setState({ phase: 'loading' });
    setAttempt((value) => value + 1);
  };

  return (
    <div
      key={attempt}
      ref={attachSession}
      className={styles.PairBox}
      data-testid="library-pair-panel"
    >
      {state.phase === 'loading' ? (
        <>
          <Spinner
            size="lg"
            strokeWidth={1.75}
            label={localize('libraryConnectionPair.generating')}
          />
          <p className={styles.StatusText} aria-hidden="true">
            {localize('libraryConnectionPair.generating')}
          </p>
        </>
      ) : state.phase === 'waiting' ? (
        <>
          <p className={styles.PairLabel}>{localize('libraryConnectionPair.codeLabel')}</p>
          <p className={styles.PairCode} data-testid="library-pair-code">
            {formatSixDigitCode(state.code)}
          </p>
          <p className={styles.PairHint}>{localize('libraryConnectionPair.waitingHint')}</p>
        </>
      ) : state.phase === 'verify' ? (
        <>
          <p className={styles.PairTitle}>{localize('libraryConnectionPair.verifyTitle')}</p>
          <p className={styles.PairHint}>{localize('libraryConnectionPair.verifyHint')}</p>
          <form
            className={styles.PairForm}
            onSubmit={(event) => {
              event.preventDefault();
              void controllerRef.current?.submitVerifyCode(verifyInput);
            }}
          >
            <Input
              ref={focusVerifyInput}
              className={styles.PairInput}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={localize('libraryConnectionPair.verifyPlaceholder')}
              value={verifyInput}
              data-testid="library-pair-verify-input"
              onChange={(event) =>
                setVerifyInput(event.target.value.replace(/\D/g, '').slice(0, 4))
              }
            />
            {state.error ? (
              <p className={styles.PairError} role="alert" data-testid="library-pair-verify-error">
                {state.error}
              </p>
            ) : null}
            <div className={styles.PairActions}>
              <Button type="button" size="sm" variant="secondary" onClick={restart}>
                {localize('libraryConnectionPair.cancelAndRegenerate')}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={verifyInput.length !== 4}
                data-testid="library-pair-verify-submit"
              >
                {localize('libraryConnectionPair.verifySubmit')}
              </Button>
            </div>
          </form>
        </>
      ) : state.phase === 'sending' || state.phase === 'sent' ? (
        <>
          <Spinner
            size="lg"
            strokeWidth={1.75}
            label={localize(
              state.phase === 'sending'
                ? 'libraryConnectionPair.sending'
                : 'libraryConnectionPair.sentWaiting',
            )}
          />
          <p className={styles.StatusText}>
            {localize(
              state.phase === 'sending'
                ? 'libraryConnectionPair.sending'
                : 'libraryConnectionPair.sentWaiting',
            )}
          </p>
        </>
      ) : state.phase === 'done' ? (
        <>
          <CircleCheck aria-hidden size={24} strokeWidth={1.75} className={styles.SuccessIcon} />
          <p className={styles.PairTitle} data-testid="library-pair-done">
            {localize('libraryConnectionPair.done')}
          </p>
        </>
      ) : (
        <>
          <CircleAlert aria-hidden size={22} strokeWidth={1.75} className={styles.ErrorIcon} />
          <p role="alert" className={styles.ErrorText}>
            {state.phase === 'expired'
              ? localize('libraryConnectionPair.expired')
              : state.phase === 'cancelled'
                ? state.reason
                : state.message}
          </p>
          <Button
            size="sm"
            variant="secondary"
            icon={<RefreshCw size={13} strokeWidth={1.75} />}
            onClick={restart}
          >
            {localize('libraryConnectionPair.regenerate')}
          </Button>
        </>
      )}
    </div>
  );
}
