import { useWatchEvent } from '@/base/react/useWatchEvent';
import { LibrarySyncButton } from '@/library/view/shared/components/LibrarySyncButton/LibrarySyncButton';
import { useService } from '@/base/react/useService';
import { IFolderStorageService } from '../../../services/folder-storage/folderStorageService';
import { folderSyncLabel, folderSyncStatus } from '@/core/folderSyncLabel';

export function FolderSyncButton() {
  const folder = useService(IFolderStorageService);
  useWatchEvent(folder.onDidChange);
  const { status } = folder.syncState;
  if (status === 'local') return null;
  return (
    <LibrarySyncButton
      sync={() => folder.sync()}
      label={folderSyncLabel(folder.syncState, folder.info.backgroundDownload)}
      status={folderSyncStatus(folder.syncState)}
      active={status === 'syncing'}
      failed={status === 'error'}
    />
  );
}
