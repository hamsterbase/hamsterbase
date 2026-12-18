import type { WebpageId } from '@hamsterbase/domain';
import { Button, Divider } from '@hamsterbase-modules/ui';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IWebpageInteractionService } from '@/library/services/webpage-interaction/webpageInteractionService';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { useService } from '@/base/react/useService';

/** 当前阅读的网页已从列表移除，保留提示与原地恢复入口。 */
export function DeletedWebpageBanner({ webpageId }: { readonly webpageId: WebpageId }) {
  const interaction = useService(IWebpageInteractionService);
  useWatchEvent(interaction.onDidChangeRestore);
  const restoring = interaction.isRestoring(webpageId);

  return (
    <div
      role="status"
      data-testid={desktopTestIds.readerDeletedBanner}
      className="relative flex shrink-0 items-center justify-between gap-3 bg-soft px-4 py-2 text-[13px] leading-5 text-body"
    >
      <div className="flex min-w-0 items-center gap-2">
        <CircleAlert aria-hidden size={15} strokeWidth={1.6} className="shrink-0 text-danger" />
        <span className="truncate">{localize('webpage.deletedBanner')}</span>
      </div>
      <Button
        size="sm"
        variant="secondary"
        loading={restoring}
        icon={<RotateCcw aria-hidden size={13} strokeWidth={1.6} />}
        onClick={() => void interaction.restoreWebpage(webpageId)}
      >
        {localize(restoring ? 'webpage.restoring' : 'webpage.restore')}
      </Button>
      <Divider edge="bottom" />
    </div>
  );
}
