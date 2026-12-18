import { Button } from '@hamsterbase-modules/ui';
import { CircleArrowDown } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { cx } from '@/base/styles/cx';
import { errorMessage } from '@hamsterbase/base';
import { contentPanel } from '@/library/view/shared/styles/contentPanel';
import {
  IAppUpdateService,
  type AppUpdateState,
} from '@/platform/app-update/common/appUpdateService';

export function SidebarAppUpdate() {
  const updates = useService(IAppUpdateService);
  useWatchEvent(updates.onDidChange);
  const [failure, setFailure] = useState<{ state: AppUpdateState; message: string }>();
  const state = updates.state;
  if (!('version' in state)) return null;

  const run = (command: Promise<void>) => {
    setFailure(undefined);
    void command.catch((error) => setFailure({ state, message: errorMessage(error) }));
  };
  const error = failure?.state === state ? failure.message : 'error' in state && state.error;
  return (
    <section
      aria-label={localize('updates.title')}
      className={cx(
        contentPanel,
        'mx-2.5 mb-2 mt-1 flex shrink-0 flex-col gap-2 p-2.5 font-ui text-[13px] leading-5',
      )}
    >
      <div className="flex items-start gap-1.5 text-[var(--hb-sidebar-heading)]">
        <CircleArrowDown
          aria-hidden
          className="mt-[3px] size-3.5 shrink-0 text-[var(--hb-sidebar-muted)]"
          strokeWidth={1.5}
        />
        <p
          role="status"
          aria-live={state.status === 'downloading' ? 'off' : 'polite'}
          className="m-0 min-w-0 flex-1 font-medium wrap-anywhere"
        >
          {localize(`updates.${state.status}`, { version: state.version })}
        </p>
        {state.status === 'downloading' && (
          <span className="text-xs leading-5 tabular-nums text-muted">{state.percent}%</span>
        )}
      </div>
      {state.status === 'downloading' && (
        <progress
          aria-label={localize('updates.progress')}
          max={100}
          value={state.percent}
          className="mb-0.5 h-1 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-selected [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-accent"
        />
      )}
      {error && (
        <p role="alert" className="m-0 text-xs leading-4 text-danger wrap-anywhere">
          {localize('updates.error', { message: error })}
        </p>
      )}
      {state.status === 'available' && (
        <div className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            title={localize('updates.ignoreVersion')}
            onClick={() => run(updates.ignore(state.version))}
          >
            {localize('updates.ignore')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => run(updates.download())}>
            {localize('updates.install')}
          </Button>
        </div>
      )}
      {state.status === 'downloaded' && (
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" onClick={() => run(updates.install())}>
            {localize('updates.restart')}
          </Button>
        </div>
      )}
    </section>
  );
}
