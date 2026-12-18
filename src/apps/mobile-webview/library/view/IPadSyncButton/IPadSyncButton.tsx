import { useWatchEvent } from '@/base/react/useWatchEvent';
import { folderSyncLabel, folderSyncStatus } from '@/core/folderSyncLabel';
import { LibrarySyncButton } from '@/library/view/shared/components/LibrarySyncButton/LibrarySyncButton';
import type { MobileLibraryStorage } from '@/mobile/services/host/mobileHostService';

export function IPadSyncButton({ storage }: { storage: MobileLibraryStorage }) {
  useWatchEvent(storage.onDidChange);
  const state = storage.syncState;
  if (state.status === 'local') return null;
  return (
    <LibrarySyncButton
      sync={() => storage.sync()}
      label={folderSyncLabel(state, storage.backgroundDownload)}
      status={folderSyncStatus(state)}
      active={state.status === 'syncing'}
      failed={state.status === 'error'}
    />
  );
}
