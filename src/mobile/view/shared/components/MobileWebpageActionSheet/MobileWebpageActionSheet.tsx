import { ExternalLink, Link2, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import type { CatalogEntry } from '@/core/documentModels';
import { parseHttpUrl } from '@/core/webpageUrl';
import { IMobileBrowsingService } from '@/mobile/services/browsing/mobileBrowsingService';
import { MobileConfirmSheet } from '../MobileConfirmSheet/MobileConfirmSheet';
import { MobileSheet } from '../MobileSheet/MobileSheet';

export interface MobileWebpageActionSheetProps {
  readonly webpage: CatalogEntry | undefined;
  readonly onClose: () => void;
  readonly extraActions?: ReactNode;
}

/** 移动端文章快捷操作抽屉：阅读工具分组、打开/复制原链接与二次确认删除。 */
export function MobileWebpageActionSheet({
  webpage,
  onClose,
  extraActions,
}: MobileWebpageActionSheetProps) {
  const browsingService = useService(IMobileBrowsingService);
  const [confirmTarget, setConfirmTarget] = useState<CatalogEntry>();
  const [busy, setBusy] = useState(false);

  const hasOriginalUrl = Boolean(webpage && parseHttpUrl(webpage.url));

  return (
    <>
      <MobileSheet
        open={Boolean(webpage)}
        label={localize('webpage.actions')}
        testId="mobile-webpage-action-sheet"
        onClose={onClose}
      >
        {webpage ? (
          <>
            {extraActions}

            {hasOriginalUrl ? (
              <div className="m-sheet-group">
                <button
                  type="button"
                  className="m-sheet-action"
                  disabled={busy}
                  onClick={() => {
                    browsingService.openOriginal(webpage.url);
                    onClose();
                  }}
                >
                  <span>{localize('webpage.openOriginal')}</span>
                  <ExternalLink aria-hidden size={18} strokeWidth={1.8} className="m-sheet-icon" />
                </button>
                <button
                  type="button"
                  className="m-sheet-action"
                  disabled={busy}
                  onClick={() => {
                    onClose();
                    void browsingService.copyOriginalLink(webpage.url);
                  }}
                >
                  <span>{localize('webpage.copyUrl')}</span>
                  <Link2 aria-hidden size={18} strokeWidth={1.8} className="m-sheet-icon" />
                </button>
              </div>
            ) : null}

            <div className="m-sheet-group">
              <button
                type="button"
                className="m-sheet-action is-danger"
                disabled={busy}
                onClick={() => {
                  const target = webpage;
                  onClose();
                  setConfirmTarget(target);
                }}
              >
                <span>{localize('webpage.delete')}</span>
                <Trash2 aria-hidden size={18} strokeWidth={1.8} className="m-sheet-icon" />
              </button>
            </div>
          </>
        ) : null}
      </MobileSheet>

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
