import { useState } from 'react';
import { Spinner } from '@hamsterbase-modules/ui';
import { RefreshCw } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import { useService } from '@/base/react/useService';
import { cx } from '@/base/styles/cx';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';

/** 侧边栏底部的同步状态行。只对用户发起的同步显示结果，后台同步状态由提供同步能力的窗口传入。 */
export function LibrarySyncButton({
  sync,
  label,
  status,
  active,
  failed,
}: {
  sync: () => Promise<unknown>;
  label?: string;
  status?: string;
  active?: boolean;
  failed?: boolean;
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
  const accessibleLabel = label ?? localize(busy ? 'library.syncing' : 'library.syncShort');
  const text = busy && !active ? localize('library.syncing') : (status ?? accessibleLabel);
  return (
    <div className="flex-none px-3 pb-2.5 pt-1">
      <button
        type="button"
        disabled={busy}
        title={label}
        aria-label={accessibleLabel}
        data-testid={desktopTestIds.librarySync}
        className={cx(
          'flex h-7 max-w-full items-center gap-1.5 rounded-lg border-0 bg-transparent pl-2 pr-[9px] font-ui text-[12px] font-medium leading-none transition-colors hover:bg-[var(--hb-sidebar-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:bg-transparent',
          failed && !busy
            ? 'text-danger'
            : 'text-[var(--hb-sidebar-muted)] hover:enabled:text-[var(--hb-sidebar-ink)]',
        )}
        onClick={() => void requestSync()}
      >
        {busy || active ? (
          <Spinner size="sm" strokeWidth={1.5} className="shrink-0" />
        ) : (
          <RefreshCw aria-hidden className="shrink-0" size={14} strokeWidth={1.5} />
        )}
        <span className="min-w-0 truncate leading-5">{text}</span>
      </button>
    </div>
  );
}
