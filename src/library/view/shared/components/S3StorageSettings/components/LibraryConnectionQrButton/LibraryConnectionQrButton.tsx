import { Button, Dialog, Segmented, Spinner } from '@hamsterbase-modules/ui';
import { CircleAlert, QrCode, ShieldAlert } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import type { LibraryConnection, LibraryConnectionQr } from '@hamsterbase/pairing';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { LibraryConnectionPairPanel } from './components/LibraryConnectionPairPanel/LibraryConnectionPairPanel';
import { libraryConnectionQrStyles as styles } from './styles/libraryConnectionQrStyles';

type QrState =
  | { readonly status: 'closed' }
  | { readonly status: 'loading' }
  | { readonly status: 'failed' }
  | { readonly status: 'ready'; readonly qr: LibraryConnectionQr };

type ConnectMode = 'qr' | 'pair';

/** 设置页「同步到新设备」入口：弹窗内支持二维码与一次性配对码切换，关闭即销毁凭据状态。 */
export function LibraryConnectionQrButton({
  load,
  loadConnection,
}: {
  readonly load: () => Promise<LibraryConnectionQr>;
  readonly loadConnection?: () => Promise<LibraryConnection>;
}) {
  const analytics = useService(IAnalyticsService);
  const [state, setState] = useState<QrState>({ status: 'closed' });
  const [mode, setMode] = useState<ConnectMode>('qr');
  const [pairBusy, setPairBusy] = useState(false);
  const currentRequest = useRef<Promise<LibraryConnectionQr>>(undefined);

  const generate = () => {
    const next = load();
    currentRequest.current = next;
    setState({ status: 'loading' });
    void next.then(
      (qr) => {
        if (currentRequest.current === next) {
          setState({ status: 'ready', qr });
          analytics.track(ANALYTICS_EVENTS.SYNC_QR_SHOWN);
        }
      },
      () => {
        // 不展示底层错误详情，避免凭据相关内容出现在界面或日志中。
        if (currentRequest.current === next) setState({ status: 'failed' });
      },
    );
  };
  const open = () => {
    setMode('qr');
    generate();
  };
  const close = () => {
    if (pairBusy) return;
    currentRequest.current = undefined;
    setMode('qr');
    setPairBusy(false);
    setState({ status: 'closed' });
  };
  const qr = state.status === 'ready' ? state.qr : undefined;
  const draw = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      const context = canvas?.getContext('2d');
      if (!canvas || !context || !qr) return;
      canvas.width = canvas.height = qr.length;
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = 'black';
      qr.forEach((row, y) => {
        row.forEach((dark, x) => {
          if (dark) context.fillRect(x, y, 1, 1);
        });
      });
    },
    [qr],
  );

  const steps = [
    localize('libraryConnectionQr.stepOpen'),
    localize('libraryConnectionQr.stepScan'),
    localize('libraryConnectionQr.stepConfirm'),
  ];

  return (
    <>
      <Button size="sm" variant="secondary" onClick={open} data-testid="show-library-qr">
        <QrCode aria-hidden size={14} strokeWidth={1.75} />
        {localize('libraryConnectionQr.show')}
      </Button>
      <Dialog
        open={state.status !== 'closed'}
        busy={pairBusy}
        title={localize('libraryConnectionQr.dialogTitle')}
        description={localize('libraryConnectionQr.desktopHint')}
        closeLabel={localize('common.close')}
        onClose={close}
        width={420}
        data-testid="library-qr-dialog"
      >
        <div className={styles.Body}>
          {loadConnection ? (
            <Segmented<ConnectMode>
              value={mode}
              disabled={pairBusy}
              items={[
                { value: 'qr', label: localize('libraryConnectionPair.tabQr') },
                { value: 'pair', label: localize('libraryConnectionPair.tabPair') },
              ]}
              onChange={(next) => setMode(next)}
            />
          ) : null}

          {mode === 'pair' && loadConnection ? (
            <LibraryConnectionPairPanel
              loadConnection={loadConnection}
              onBusyChange={setPairBusy}
            />
          ) : (
            <>
              {state.status === 'ready' ? (
                <div className={styles.Frame}>
                  <canvas
                    ref={draw}
                    className={styles.Canvas}
                    role="img"
                    aria-label={localize('libraryConnectionQr.imageLabel')}
                    data-testid="library-qr-image"
                    onContextMenu={(event) => event.preventDefault()}
                  />
                </div>
              ) : state.status === 'failed' ? (
                <div className={styles.FrameMuted}>
                  <CircleAlert
                    aria-hidden
                    size={20}
                    strokeWidth={1.75}
                    className={styles.ErrorIcon}
                  />
                  <p role="alert" className={styles.ErrorText}>
                    {localize('libraryConnectionQr.generateFailed')}
                  </p>
                  <Button size="sm" variant="secondary" onClick={generate}>
                    {localize('common.retry')}
                  </Button>
                </div>
              ) : (
                <div className={styles.FrameMuted} aria-busy="true">
                  <Spinner
                    size="lg"
                    strokeWidth={1.75}
                    label={localize('libraryConnectionQr.generating')}
                  />
                  <p className={styles.StatusText} aria-hidden="true">
                    {localize('libraryConnectionQr.generating')}
                  </p>
                </div>
              )}

              <ol className={styles.Steps} aria-label={localize('libraryConnectionQr.stepsLabel')}>
                {steps.map((step, index) => (
                  <li key={step} className={styles.Step}>
                    <span aria-hidden="true" className={styles.StepIndex}>
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </>
          )}

          <div className={styles.Warning} role="note">
            <ShieldAlert aria-hidden size={14} strokeWidth={1.6} className={styles.WarningIcon} />
            <p className={styles.WarningText}>
              <strong className={styles.WarningTitle}>
                {localize(
                  mode === 'pair'
                    ? 'libraryConnectionPair.privacyTitle'
                    : 'libraryConnectionQr.privacyTitle',
                )}
              </strong>
              {localize(
                mode === 'pair'
                  ? 'libraryConnectionPair.privacyHint'
                  : 'libraryConnectionQr.privacyHint',
              )}
            </p>
          </div>
        </div>
      </Dialog>
    </>
  );
}
