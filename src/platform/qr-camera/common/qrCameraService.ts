import { createDecorator } from '@hamsterbase/foundation/instantiation';

export interface QrCameraService {
  start(
    video: HTMLVideoElement,
    onRead: (value: string) => void,
    signal: AbortSignal,
  ): Promise<void>;
}

export const IQrCameraService = createDecorator<QrCameraService>('hamsterbase.qrCamera');
