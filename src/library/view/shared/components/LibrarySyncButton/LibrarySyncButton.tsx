import { useState } from 'react';
import { IconButton, Spinner } from '@hamsterbase-modules/ui';
import { RefreshCw } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { useService } from '@/base/react/useService';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

/** 只对用户发起的同步显示结果。后台同步状态由提供同步能力的窗口传入。 */
export function LibrarySyncButton({
  sync,
  label,
  active,
  failed,
  remaining,
}: {
  sync: () => Promise<unknown>;
  label?: string;
  active?: boolean;
  failed?: boolean;
  remaining?: number;
}) {
  const [busy, setBusy] = useState(false);
  const commands = useService(ICommandService);
  const requestSync = async () => {
    setBusy(true);
    try {
      await sync();
      await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('library.syncIdle'),
        variant: 'success',
      });
    } catch (cause) {
      await commands.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('library.syncError'),
        description: errorMessage(cause),
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <IconButton
      variant="ghost"
      disabled={busy}
      title={label}
      aria-label={label ?? localize(busy ? 'library.syncing' : 'library.syncShort')}
      data-testid={desktopTestIds.librarySync}
      onClick={() => void requestSync()}
    >
      {busy || active ? (
        <Spinner size="sm" strokeWidth={1.5} />
      ) : (
        <RefreshCw
          className={failed ? 'text-danger' : undefined}
          aria-hidden
          size={14}
          strokeWidth={1.5}
        />
      )}
      {remaining ? <span className="text-[10px] tabular-nums">{remaining}</span> : null}
    </IconButton>
  );
}
