import { localize } from '@/base/locales/nls';
import type { FolderSyncState } from '@hamsterbase/library';

interface DownloadSettings {
  readonly webpages: boolean;
  readonly ebooks?: boolean;
}

function readyLabel({ webpages, ebooks }: DownloadSettings) {
  if (ebooks === false) return webpages ? 'folder.ebooksOnDemandReady' : 'folder.allOnDemandReady';
  return webpages ? 'folder.ready' : 'folder.onDemandReady';
}

export function folderSyncLabel(state: FolderSyncState, downloads: DownloadSettings) {
  const labels = {
    local: 'folder.local',
    pending: 'folder.pending',
    syncing: 'library.syncing',
    ready: readyLabel(downloads),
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
