import { CircleAlert, CircleCheck, LoaderCircle, RefreshCw } from 'lucide-react';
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

function formatSixDigitCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** 移动端配对码发送面板：展示 6 位码，新设备加入后输入 4 位验证码并端到端加密发送。 */
export function MobileLibraryPairSenderPanel({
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
      className="m-library-connect-pair-box"
      data-testid="mobile-library-pair-sender"
    >
      {state.phase === 'loading' ? (
        <>
          <LoaderCircle aria-hidden size={22} strokeWidth={1.75} className="m-spin" />
          <p className="m-library-connect-hint">{localize('libraryConnectionPair.generating')}</p>
        </>
      ) : state.phase === 'waiting' ? (
        <>
          <p className="m-library-connect-label">{localize('libraryConnectionPair.codeLabel')}</p>
          <p className="m-library-connect-code m-mono" data-testid="mobile-library-pair-code">
            {formatSixDigitCode(state.code)}
          </p>
          <p className="m-library-connect-hint">{localize('libraryConnectionPair.waitingHint')}</p>
        </>
      ) : state.phase === 'verify' ? (
        <>
          <p className="m-library-connect-title">{localize('libraryConnectionPair.verifyTitle')}</p>
          <p className="m-library-connect-hint">{localize('libraryConnectionPair.verifyHint')}</p>
          <form
            className="m-library-connect-form"
            onSubmit={(event) => {
              event.preventDefault();
              void controllerRef.current?.submitVerifyCode(verifyInput);
            }}
          >
            <div className={state.error ? 'm-input-box is-invalid' : 'm-input-box'}>
              <input
                className="m-input m-mono m-library-connect-code-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder={localize('libraryConnectionPair.verifyPlaceholder')}
                value={verifyInput}
                data-testid="mobile-library-pair-verify-input"
                onChange={(event) =>
                  setVerifyInput(event.target.value.replace(/\D/g, '').slice(0, 4))
                }
              />
            </div>
            {state.error ? (
              <p className="m-library-connect-error" role="alert">
                {state.error}
              </p>
            ) : null}
            <div className="m-library-connect-actions">
              <button type="button" className="m-button" onClick={restart}>
                {localize('libraryConnectionPair.cancelAndRegenerate')}
              </button>
              <button
                type="submit"
                className="m-button is-primary"
                disabled={verifyInput.length !== 4}
                data-testid="mobile-library-pair-verify-submit"
              >
                {localize('libraryConnectionPair.verifySubmit')}
              </button>
            </div>
          </form>
        </>
      ) : state.phase === 'sending' || state.phase === 'sent' ? (
        <>
          <LoaderCircle aria-hidden size={22} strokeWidth={1.75} className="m-spin" />
          <p className="m-library-connect-hint">
            {localize(
              state.phase === 'sending'
                ? 'libraryConnectionPair.sending'
                : 'libraryConnectionPair.sentWaiting',
            )}
          </p>
        </>
      ) : state.phase === 'done' ? (
        <>
          <CircleCheck
            aria-hidden
            size={24}
            strokeWidth={1.75}
            className="m-library-connect-icon-success"
          />
          <p className="m-library-connect-title" data-testid="mobile-library-pair-done">
            {localize('libraryConnectionPair.done')}
          </p>
        </>
      ) : (
        <>
          <CircleAlert
            aria-hidden
            size={22}
            strokeWidth={1.75}
            className="m-library-connect-icon-danger"
          />
          <p className="m-library-connect-error" role="alert">
            {state.phase === 'expired'
              ? localize('libraryConnectionPair.expired')
              : state.phase === 'cancelled'
                ? state.reason
                : state.message}
          </p>
          <button type="button" className="m-button" onClick={restart}>
            <RefreshCw aria-hidden size={14} strokeWidth={1.75} />
            <span>{localize('libraryConnectionPair.regenerate')}</span>
          </button>
        </>
      )}
    </div>
  );
}
