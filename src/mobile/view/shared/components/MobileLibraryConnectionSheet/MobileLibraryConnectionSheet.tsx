import './mobileLibraryConnectionSheet.css';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { CircleAlert, LoaderCircle, ShieldAlert } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import type { LibraryConnectionQr } from '@hamsterbase/pairing';
import type { MobileLibraryConnectionExport } from '@/mobile/services/host/mobileHostService';
import { MobileSegmented } from '@/mobile/view/shared/components/MobileSegmented/MobileSegmented';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { MobileLibraryPairSenderPanel } from './components/MobileLibraryPairSenderPanel/MobileLibraryPairSenderPanel';

type QrState =
  | { readonly status: 'loading' }
  | { readonly status: 'failed' }
  | { readonly status: 'ready'; readonly qr: LibraryConnectionQr };

type ConnectMode = 'qr' | 'pair';

/** 移动端「连接其他设备」弹窗：支持二维码与一次性配对码切换。 */
export function MobileLibraryConnectionSheet({
  connectionExport,
  onClose,
}: {
  readonly connectionExport: MobileLibraryConnectionExport;
  readonly onClose: () => void;
}) {
  const analytics = useService(IAnalyticsService);
  const [mode, setMode] = useState<ConnectMode>('qr');
  const [pairBusy, setPairBusy] = useState(false);
  const [qrState, setQrState] = useState<QrState>({ status: 'loading' });
  const currentRequest = useRef<Promise<LibraryConnectionQr>>(undefined);
  const connectionExportRef = useRef(connectionExport);
  connectionExportRef.current = connectionExport;

  const loadQr = useCallback(() => {
    const next = connectionExportRef.current.qr();
    currentRequest.current = next;
    setQrState({ status: 'loading' });
    void next.then(
      (qr) => {
        if (currentRequest.current === next) {
          setQrState({ status: 'ready', qr });
          analytics.track(ANALYTICS_EVENTS.SYNC_QR_SHOWN);
        }
      },
      () => {
        if (currentRequest.current === next) setQrState({ status: 'failed' });
      },
    );
  }, [analytics]);

  const attachLifecycle = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      loadQr();
      return () => {
        currentRequest.current = undefined;
      };
    },
    [loadQr],
  );

  const qr = qrState.status === 'ready' ? qrState.qr : undefined;
  const drawQr = useCallback(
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

  return (
    <Sheet
      open
      placement="center"
      dismissible={!pairBusy}
      aria-label={localize('libraryConnectionQr.dialogTitle')}
      data-testid="mobile-library-connection-sheet"
      onClose={onClose}
    >
      <div ref={attachLifecycle} className="m-library-connect-body">
        <MobileSegmented<ConnectMode>
          label={localize('libraryConnectionQr.dialogTitle')}
          value={mode}
          options={[
            { value: 'qr', label: localize('libraryConnectionPair.tabQr'), disabled: pairBusy },
            { value: 'pair', label: localize('libraryConnectionPair.tabPair'), disabled: pairBusy },
          ]}
          onChange={setMode}
        />

        {mode === 'pair' ? (
          <MobileLibraryPairSenderPanel
            loadConnection={connectionExport.load}
            onBusyChange={setPairBusy}
          />
        ) : qrState.status === 'ready' ? (
          <div className="m-library-connect-qr-frame">
            <canvas
              ref={drawQr}
              className="m-library-connect-qr-canvas"
              role="img"
              aria-label={localize('libraryConnectionQr.imageLabel')}
              data-testid="mobile-library-qr-image"
              onContextMenu={(event) => event.preventDefault()}
            />
          </div>
        ) : qrState.status === 'failed' ? (
          <div className="m-library-connect-qr-muted">
            <CircleAlert
              aria-hidden
              size={20}
              strokeWidth={1.75}
              className="m-library-connect-icon-danger"
            />
            <p role="alert" className="m-library-connect-error">
              {localize('libraryConnectionQr.generateFailed')}
            </p>
            <button type="button" className="m-button" onClick={loadQr}>
              {localize('common.retry')}
            </button>
          </div>
        ) : (
          <div className="m-library-connect-qr-muted" aria-busy="true">
            <LoaderCircle aria-hidden size={22} strokeWidth={1.75} className="m-spin" />
            <p className="m-library-connect-hint">{localize('libraryConnectionQr.generating')}</p>
          </div>
        )}

        <div className="m-library-connect-warning" role="note">
          <ShieldAlert aria-hidden size={14} strokeWidth={1.6} />
          <p>
            <strong>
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
    </Sheet>
  );
}
