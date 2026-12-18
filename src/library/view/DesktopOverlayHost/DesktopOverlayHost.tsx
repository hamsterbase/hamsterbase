import { Button, IconButton } from '@hamsterbase-modules/ui';
import { X } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { ClipboardBanner } from '@/base/react/webpage-import/ClipboardBanner/ClipboardBanner';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { openDesktopUploadDialog } from '@/library/view/overlays/DesktopUploadDialog/openDesktopUploadDialog';
import { DesktopSmartViewDialog } from '@/library/view/overlays/DesktopSmartViewDialog/DesktopSmartViewDialog';
import { DesktopConfirmDialog } from '@/library/view/overlays/DesktopConfirmDialog/DesktopConfirmDialog';
import { DesktopToast } from '@/library/view/overlays/DesktopToast/DesktopToast';
import { DesktopAnnotationOverlay } from '@/library/view/overlays/DesktopAnnotationOverlay/DesktopAnnotationOverlay';
import { DesktopUploadDialog } from '@/library/view/overlays/DesktopUploadDialog/DesktopUploadDialog';
import { DesktopHamsterbaseImportDialog } from '@/library/view/overlays/DesktopHamsterbaseImportDialog/DesktopHamsterbaseImportDialog';
import { DesktopLegacyFolderImportDialog } from '@/library/view/overlays/DesktopLegacyFolderImportDialog/DesktopLegacyFolderImportDialog';
import { DesktopSearchDialog } from '@/library/view/overlays/DesktopSearchDialog/DesktopSearchDialog';

export function DesktopOverlayHost() {
  const host = useService(IWebImportHost);
  const services = useService(IInstantiationService);
  useWatchEvent(host.onDidChange);
  return (
    <>
      {host.candidate && (
        <ClipboardBanner
          url={host.candidate.url}
          onDismiss={() => host.dismiss()}
          actions={
            <>
              <Button
                size="sm"
                onClick={() => {
                  openDesktopUploadDialog(services, host.candidate);
                  host.dismiss();
                }}
              >
                {localize('common.save')}
              </Button>
              <IconButton
                variant="ghost"
                size="sm"
                aria-label={localize('common.close')}
                onClick={() => host.dismiss()}
              >
                <X aria-hidden size={14} strokeWidth={1.75} />
              </IconButton>
            </>
          }
        />
      )}
      <DesktopAnnotationOverlay />
      <DesktopToast />
      <DesktopUploadDialog />
      <DesktopHamsterbaseImportDialog />
      <DesktopLegacyFolderImportDialog />
      <DesktopSearchDialog />
      <DesktopSmartViewDialog />
      <DesktopConfirmDialog />
    </>
  );
}
