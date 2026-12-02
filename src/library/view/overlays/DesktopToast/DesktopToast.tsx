import { Toaster } from '@hamsterbase/ui';
import { createPortal } from 'react-dom';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  DESKTOP_TOAST_ID,
  type DesktopToastController,
} from '@/library/view/overlays/DesktopToast/components/DesktopToastController';

export function DesktopToast() {
  const service = useService(IDesktopOverlayService);
  useWatchEvent(service.onOverlayChange);
  const controller = service.getOverlay<DesktopToastController>(DESKTOP_TOAST_ID);
  if (!controller) return null;
  return createPortal(
    <Toaster
      store={controller.store}
      closeLabel={localize('common.close')}
      style={{ zIndex: controller.zIndex }}
      data-testid="desktop-toast"
    />,
    document.body,
  );
}
