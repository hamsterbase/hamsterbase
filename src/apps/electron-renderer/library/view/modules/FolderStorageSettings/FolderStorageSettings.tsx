import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { useDesktopToast } from '@/library/view/overlays/DesktopToast/useDesktopToast';
import { GoogleDriveStorageSettings } from '@/library/view/shared/components/GoogleDriveStorageSettings/GoogleDriveStorageSettings';
import { S3StorageSettings } from '@/library/view/shared/components/S3StorageSettings/S3StorageSettings';
import { Button, SettingsGroup, type SettingsItem } from '@hamsterbase-modules/ui';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { useService } from '@/base/react/useService';
import { IRecentFolderActions } from '@/apps/electron-renderer/services/folder-selection/folderSelectionService';
import { IFolderStorageService } from '../../../services/folder-storage/folderStorageService';
import { folderSyncLabel } from '@/core/folderSyncLabel';

export function FolderStorageSettings() {
  const folder = useService(IFolderStorageService);
  const actions = useService(IRecentFolderActions);
  useWatchEvent(folder.onDidChange);
  const toast = useDesktopToast();
  const action = (operation: () => Promise<unknown>) =>
    void operation().catch((cause) => toast({ message: errorMessage(cause), variant: 'error' }));
  const hasRemoteSync = Boolean(folder.info.syncTarget || folder.info.googleDriveTarget);
  const syncStatusItem: SettingsItem = {
    id: 'folder-status',
    type: 'custom',
    title: localize('folder.status'),
    description: folderSyncLabel(folder.syncState, folder.info.backgroundDownload),
    control: (
      <Button size="sm" variant="secondary" onClick={() => action(() => folder.sync())}>
        {localize(folder.syncState.status === 'error' ? 'common.retry' : 'folder.syncNow')}
      </Button>
    ),
  };
  const localItems: SettingsItem[] = [
    {
      id: 'storage-type',
      type: 'label',
      title: localize('settings.libraryStorageType'),
      variant: 'strong',
      value: localize(
        folder.info.googleDriveTarget
          ? 'folder.syncGoogleDrive'
          : folder.info.syncTarget
            ? 'folder.sync'
            : 'folder.local',
      ),
    },
    {
      id: 'folder',
      type: 'custom',
      title: localize('folder.position'),
      description: folder.info.folder,
      control: (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => action(() => actions.reveal(folder.info.folder))}
        >
          {localize('folder.reveal')}
        </Button>
      ),
    },
    ...(!hasRemoteSync && folder.syncState.status === 'error' ? [syncStatusItem] : []),
  ];
  const cloudExtraItems: SettingsItem[] = [
    {
      id: 'folder-background-download',
      type: 'switch',
      title: localize('folder.backgroundDownload'),
      description: localize('folder.backgroundDownloadHint'),
      checked: folder.info.backgroundDownload.webpages,
      onChange: (enabled) => action(() => folder.setBackgroundDownload('webpages', enabled)),
    },
    {
      id: 'folder-ebook-background-download',
      type: 'switch',
      title: localize('folder.ebookBackgroundDownload'),
      description: localize('folder.ebookBackgroundDownloadHint'),
      checked: folder.info.backgroundDownload.ebooks,
      onChange: (enabled) => action(() => folder.setBackgroundDownload('ebooks', enabled)),
    },
    syncStatusItem,
  ];
  return (
    <>
      <SettingsGroup title={localize('folder.storageGroup')} items={localItems} />
      {folder.info.syncTarget ? (
        <S3StorageSettings
          config={folder.info.syncTarget}
          connection={() => folder.connection()}
          connectionQr={() => folder.connectionQr()}
          showStorageType={false}
          extraItems={cloudExtraItems}
        />
      ) : folder.info.googleDriveTarget ? (
        <GoogleDriveStorageSettings
          config={folder.info.googleDriveTarget}
          initialName={folder.info.name}
          showStorageType={false}
          extraItems={cloudExtraItems}
          onRename={async (nextName) => {
            await folder.rename(nextName);
          }}
          onReauthorize={() => folder.reauthorizeGoogleDrive()}
        />
      ) : null}
    </>
  );
}
