import { ActionSheet, type ActionSheetItem } from '@hamsterbase/ui/mobile';
import { ExternalLink, Link2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import type { CatalogEntry } from '@/core/documentModels';
import { parseHttpUrl } from '@/core/webpageUrl';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { MobileConfirmSheet } from '../MobileConfirmSheet/MobileConfirmSheet';

export interface MobileWebpageActionSheetProps {
  readonly webpage: CatalogEntry | undefined;
  readonly onClose: () => void;
  readonly extraActions?: readonly ActionSheetItem[];
}

/** 移动端文章快捷操作抽屉：阅读工具、打开/复制原链接与二次确认删除。 */
export function MobileWebpageActionSheet({
  webpage,
  onClose,
  extraActions = [],
}: MobileWebpageActionSheetProps) {
  const browsingService = useService(IMobileBrowsingService);
  const [confirmTarget, setConfirmTarget] = useState<CatalogEntry>();
  const [busy, setBusy] = useState(false);

  const linkActions: ActionSheetItem[] =
    webpage && parseHttpUrl(webpage.url)
      ? [
          {
            id: 'open-original',
            label: localize('webpage.openOriginal'),
            icon: <ExternalLink size={18} strokeWidth={1.8} />,
            onSelect: () => browsingService.openOriginal(webpage.url),
          },
          {
            id: 'copy-url',
            label: localize('webpage.copyUrl'),
            icon: <Link2 size={18} strokeWidth={1.8} />,
            onSelect: () => void browsingService.copyOriginalLink(webpage.url),
          },
        ]
      : [];

  return (
    <>
      <ActionSheet
        open={Boolean(webpage)}
        aria-label={localize('webpage.actions')}
        data-testid="mobile-webpage-action-sheet"
        onClose={onClose}
        items={[
          ...extraActions,
          ...linkActions,
          {
            id: 'delete',
            label: localize('webpage.delete'),
            icon: <Trash2 size={18} strokeWidth={1.8} />,
            danger: true,
            onSelect: () => setConfirmTarget(webpage),
          },
        ]}
      />

      <MobileConfirmSheet
        open={Boolean(confirmTarget)}
        title={localize('webpage.deleteTitle')}
        description={
          confirmTarget
            ? localize('webpage.deleteDescription', { title: confirmTarget.title })
            : undefined
        }
        confirmLabel={localize('webpage.delete')}
        danger
        busy={busy}
        onClose={() => setConfirmTarget(undefined)}
        onConfirm={() => {
          const target = confirmTarget;
          if (!target) return;
          setBusy(true);
          void browsingService
            .deleteWebpage(target.id)
            .catch(() => undefined)
            .finally(() => {
              setBusy(false);
              setConfirmTarget(undefined);
            });
        }}
      />
    </>
  );
}
