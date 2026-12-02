import { localize } from '@/base/locales/nls';
import type { FolderSyncState } from './folderLibrary';

export function folderSyncLabel(state: FolderSyncState, backgroundDownload: boolean) {
  const labels = {
    local: 'folder.local',
    pending: 'folder.pending',
    syncing: 'library.syncing',
    ready: backgroundDownload ? 'folder.ready' : 'folder.onDemandReady',
    error: 'library.syncError',
  } as const;
  return [
    localize(labels[state.status]),
    state.remaining ? localize('folder.remaining', { count: state.remaining }) : undefined,
    state.error,
  ]
    .filter(Boolean)
    .join(' · ');
}
