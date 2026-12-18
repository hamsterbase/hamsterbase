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

function describe(
  state: FolderSyncState,
  ready: ReturnType<typeof readyLabel> | 'library.syncIdle',
  error?: string,
) {
  const labels = {
    local: 'folder.local',
    pending: 'folder.pending',
    syncing: 'library.syncing',
    ready,
    error: 'library.syncError',
  } as const;
  return [
    localize(labels[state.status]),
    state.remaining ? localize('folder.remaining', { count: state.remaining }) : undefined,
    error,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function folderSyncLabel(state: FolderSyncState, downloads: DownloadSettings) {
  return describe(state, readyLabel(downloads), state.error);
}

/** 侧边栏常驻的短状态，下载方式与错误详情只放在完整标签里。 */
export function folderSyncStatus(state: FolderSyncState) {
  return describe(state, 'library.syncIdle');
}
