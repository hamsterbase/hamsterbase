import type { CatalogEntry } from '@hamsterbase/domain';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';

/** 阅读页删除网页前的二次确认。 */
export function MobileDeleteWebpageSheet({
  webpage,
  onClose,
}: {
  readonly webpage: CatalogEntry | undefined;
  readonly onClose: () => void;
}) {
  const browsingService = useService(IMobileBrowsingService);
  const [busy, setBusy] = useState(false);

  return (
    <MobileConfirmSheet
      open={Boolean(webpage)}
      title={localize('webpage.deleteTitle')}
      description={
        webpage ? localize('webpage.deleteDescription', { title: webpage.title }) : undefined
      }
      confirmLabel={localize('webpage.delete')}
      danger
      busy={busy}
      onClose={onClose}
      onConfirm={() => {
        if (!webpage) return;
        setBusy(true);
        void browsingService
          .deleteWebpage(webpage.id)
          .catch(() => undefined)
          .finally(() => {
            setBusy(false);
            onClose();
          });
      }}
    />
  );
}
