import { DesktopSmartViewDialog } from '@/library/view/overlays/DesktopSmartViewDialog/DesktopSmartViewDialog';
import { DesktopConfirmDialog } from '@/library/view/overlays/DesktopConfirmDialog/DesktopConfirmDialog';
import { DesktopToast } from '@/library/view/overlays/DesktopToast/DesktopToast';
import { DesktopAnnotationOverlay } from '@/library/view/overlays/DesktopAnnotationOverlay/DesktopAnnotationOverlay';
import { DesktopUploadDialog } from '@/library/view/overlays/DesktopUploadDialog/DesktopUploadDialog';
import { DesktopSearchDialog } from '@/library/view/overlays/DesktopSearchDialog/DesktopSearchDialog';

export function DesktopOverlayHost() {
  return (
    <>
      <DesktopAnnotationOverlay />
      <DesktopToast />
      <DesktopUploadDialog />
      <DesktopSearchDialog />
      <DesktopSmartViewDialog />
      <DesktopConfirmDialog />
    </>
  );
}
