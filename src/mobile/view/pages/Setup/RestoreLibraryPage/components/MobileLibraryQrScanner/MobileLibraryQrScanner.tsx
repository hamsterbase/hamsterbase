import './mobileLibraryQrScanner.css';
import { CameraOff, LoaderCircle } from 'lucide-react';
import { useCallback, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { parseLibraryConnectionQr, type LibraryConnection } from '@/core/libraryConnectionQr';
import { MobileSheet } from '@/mobile/view/shared/components/MobileSheet/MobileSheet';
import { IQrCameraService } from '@/platform/qr-camera/common/qrCameraService';

/** 扫描电脑端展示的资料库连接二维码。 */
export function MobileLibraryQrScanner({
  onRead,
  onClose,
}: {
  readonly onRead: (connection: LibraryConnection) => void;
  readonly onClose: () => void;
}) {
  const camera = useService(IQrCameraService);
  const [starting, setStarting] = useState(true);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string>();

  const attachCamera = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video) return;
      const controller = new AbortController();
      const { signal } = controller;
      void camera
        .start(
          video,
          (value) => {
            if (signal.aborted) return;
            const connection = parseLibraryConnectionQr(value);
            if (!connection) {
              setInvalid(true);
              return;
            }
            controller.abort();
            onRead(connection);
          },
          signal,
        )
        .then(
          () => {
            if (!signal.aborted) setStarting(false);
          },
          (cause: unknown) => {
            if (!signal.aborted) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : localize('libraryConnectionQr.cameraFailed'),
              );
            }
          },
        );
      return () => controller.abort();
    },
    [camera, onRead],
  );

  const status = error
    ? undefined
    : starting
      ? localize('libraryConnectionQr.cameraStarting')
      : invalid
        ? localize('libraryConnectionQr.invalid')
        : localize('libraryConnectionQr.scanning');

  return (
    <MobileSheet
      open
      placement="center"
      title={localize('libraryConnectionQr.scan')}
      message={localize('libraryConnectionQr.cameraHint')}
      testId="mobile-library-qr-scanner"
      closeButton
      onClose={onClose}
    >
      {error ? (
        <div className="m-library-qr-unavailable" role="alert">
          <span className="m-library-qr-unavailable-icon" aria-hidden>
            <CameraOff size={20} strokeWidth={1.75} />
          </span>
          <p>{error}</p>
        </div>
      ) : (
        <div className="m-library-qr-preview" data-state={starting ? 'starting' : 'scanning'}>
          <video ref={attachCamera} playsInline muted aria-hidden="true" />
          <div className="m-library-qr-target" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          {starting ? (
            <div className="m-library-qr-overlay" aria-hidden="true">
              <LoaderCircle size={22} strokeWidth={1.75} className="m-spin" />
            </div>
          ) : null}
        </div>
      )}
      <p
        className={invalid && !starting ? 'm-library-qr-status is-warning' : 'm-library-qr-status'}
        role="status"
        aria-live="polite"
        hidden={!status}
      >
        {status}
      </p>
    </MobileSheet>
  );
}
