import { localize } from '@/base/locales/nls';
import type { QrCameraService } from '../common/qrCameraService';

export class BrowserQrCameraService implements QrCameraService {
  async start(video: HTMLVideoElement, onRead: (value: string) => void, signal: AbortSignal) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(localize('libraryConnectionQr.cameraUnavailable'));
    }

    const { default: QrScanner } = await import('qr-scanner').catch(() => {
      throw new Error(localize('libraryConnectionQr.cameraFailed'));
    });
    if (signal.aborted) return;

    let stream: MediaStream | undefined;
    let engine: Awaited<ReturnType<typeof QrScanner.createQrEngine>> | undefined;
    let timer: number | undefined;
    const updateVisibility = () => {
      for (const track of stream?.getVideoTracks() ?? []) track.enabled = !document.hidden;
    };
    const stop = () => {
      document.removeEventListener('visibilitychange', updateVisibility);
      window.clearTimeout(timer);
      if (engine instanceof Worker) engine.terminate();
      for (const track of stream?.getTracks() ?? []) track.stop();
      if (video.srcObject === stream) video.srcObject = null;
    };
    signal.addEventListener('abort', stop, { once: true });
    try {
      // 使用理想约束，避免 WebView 在用户拒绝后随回退约束重复申请相机权限。
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      });
      if (signal.aborted) return stop();
      video.srcObject = stream;
      await video.play();
      if (signal.aborted) return;
      engine = await QrScanner.createQrEngine();
      if (signal.aborted) return stop();
      document.addEventListener('visibilitychange', updateVisibility);
      updateVisibility();

      const canvas = document.createElement('canvas');
      const scan = async () => {
        if (signal.aborted) return;
        if (!document.hidden && video.readyState >= video.HAVE_CURRENT_DATA) {
          // 预览裁成正方形，取景框覆盖居中的三分之二。
          const size = Math.round((Math.min(video.videoWidth, video.videoHeight) * 2) / 3);
          const result = await QrScanner.scanImage(video, {
            qrEngine: engine,
            canvas,
            scanRegion: {
              x: Math.round((video.videoWidth - size) / 2),
              y: Math.round((video.videoHeight - size) / 2),
              width: size,
              height: size,
              downScaledWidth: Math.min(size, 640),
              downScaledHeight: Math.min(size, 640),
            },
          }).catch(() => undefined);
          if (result && !signal.aborted) onRead(result.data);
        }
        if (!signal.aborted) timer = window.setTimeout(() => void scan(), 125);
      };
      void scan();
    } catch {
      signal.removeEventListener('abort', stop);
      stop();
      if (!signal.aborted) throw new Error(localize('libraryConnectionQr.cameraFailed'));
    }
  }
}
