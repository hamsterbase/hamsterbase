import { IWebImportHost } from '@/platform/web-import/common/webImportHost';
import { useCallback, useState } from 'react';
import { Button, SettingsGroup, type SettingsItem } from '@hamsterbase-modules/ui';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { formatBytes } from '@/base/utils/formatBytes';
import { folderSyncLabel } from '@/core/folderSyncLabel';
import { OPEN_CONFIRM_DIALOG_COMMAND_ID } from '@/library/services/dialogs/dialogCommands';
import { useDesktopToast } from '@/library/view/overlays/DesktopToast/useDesktopToast';
import { GoogleDriveStorageSettings } from '@/library/view/shared/components/GoogleDriveStorageSettings/GoogleDriveStorageSettings';
import { LibraryConnectionQrButton } from '@/library/view/shared/components/S3StorageSettings/components/LibraryConnectionQrButton/LibraryConnectionQrButton';
import type { MobileLibraryStorage } from '@/mobile/services/host/mobileHostService';

export function IPadStorageSettings({ storage }: { storage: MobileLibraryStorage }) {
  useWatchEvent(storage.onDidChange);
  const commands = useService(ICommandService);
  const toast = useDesktopToast();
  const [size, setSize] = useState<string>();
  const measure = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      let mounted = true;
      void storage.size().then(
        (bytes) => {
          if (mounted) setSize(formatBytes(bytes, getCurrentLocale()));
        },
        (cause) => {
          if (mounted) setSize(errorMessage(cause));
        },
      );
      return () => {
        mounted = false;
      };
    },
    [storage],
  );
  const imports = useService(IWebImportHost);
  useWatchEvent(imports.onDidChange);
  const items: SettingsItem[] = [
    {
      id: 'storage-type',
      type: 'label',
      title: localize('settings.libraryStorageType'),
      value: localize(
        storage.syncProvider === 'google-drive'
          ? 'mobile.localAndGoogleDrive'
          : storage.synced
            ? 'mobile.localAndS3'
            : 'mobile.localOnly',
      ),
      variant: 'strong',
    },
    {
      id: 'device-storage',
      type: 'label',
      title: localize('mobile.storageBytes'),
      value: <span ref={measure}>{size ?? localize('common.loading')}</span>,
    },
  ];
  if (storage.synced) {
    items.push(
      {
        id: 'background-download',
        type: 'switch',
        title: localize('folder.backgroundDownload'),
        description: localize('folder.backgroundDownloadHint'),
        checked: storage.backgroundDownload.webpages,
        onChange: (value) =>
          void storage
            .setBackgroundDownload('webpages', value)
            .catch((cause) => toast({ message: errorMessage(cause), variant: 'error' })),
      },
      {
        id: 'ebook-background-download',
        type: 'switch',
        title: localize('folder.ebookBackgroundDownload'),
        description: localize('folder.ebookBackgroundDownloadHint'),
        checked: storage.backgroundDownload.ebooks,
        onChange: (value) =>
          void storage
            .setBackgroundDownload('ebooks', value)
            .catch((cause) => toast({ message: errorMessage(cause), variant: 'error' })),
      },
    );
  }
  if (storage.connectionExport) {
    const connectionExport = storage.connectionExport;
    items.push({
      id: 'connection-qr',
      type: 'custom',
      title: localize('libraryConnectionQr.connectMobile'),
      description: localize('libraryConnectionQr.connectMobileDescription'),
      control: (
        <LibraryConnectionQrButton
          load={() => connectionExport.qr()}
          loadConnection={() => connectionExport.load()}
        />
      ),
    });
  }
  if (storage.synced || storage.syncState.status === 'error') {
    items.push({
      id: 'sync-status',
      type: 'custom',
      title: localize('folder.status'),
      description: folderSyncLabel(storage.syncState, storage.backgroundDownload),
      control: (
        <Button
          variant="secondary"
          size="sm"
          disabled={storage.syncState.status === 'syncing'}
          onClick={() =>
            void storage
              .sync()
              .catch((cause) => toast({ message: errorMessage(cause), variant: 'error' }))
          }
        >
          {localize('folder.syncNow')}
        </Button>
      ),
    });
  }
  items.push({
    id: 'delete-library',
    type: 'label',
    title: localize('mobile.deleteLibrary'),
    value: localize('mobile.deleteFromDevice'),
    variant: 'danger',
    onClick: () =>
      void commands.executeCommand(OPEN_CONFIRM_DIALOG_COMMAND_ID, {
        title: localize('mobile.deleteLibrary'),
        description: localize(
          storage.syncProvider === 'google-drive'
            ? 'mobile.deleteGoogleDriveHint'
            : storage.synced
              ? 'mobile.deleteSyncedHint'
              : 'mobile.deleteLocalHint',
        ),
        confirmLabel: localize('mobile.deleteFromDevice'),
        danger: true,
        onConfirm: () => storage.deleteLibrary(),
      }),
  });
  return (
    <>
      {imports.native?.readClipboard && (
        <SettingsGroup
          title={localize('import.section')}
          items={[
            {
              id: 'clipboard-import',
              type: 'switch',
              title: localize('import.clipboardSetting'),
              description: [
                localize('import.clipboardHint'),
                imports.enabled && localize('import.iosPasteHint'),
              ]
                .filter(Boolean)
                .join(' '),
              checked: imports.enabled,
              onChange: (v) => imports.setEnabled(v),
            },
          ]}
        />
      )}
      <SettingsGroup title={localize('folder.storageGroup')} items={items} />
      {storage.googleDriveTarget && storage.renameLibrary && storage.reauthorizeGoogleDrive ? (
        <GoogleDriveStorageSettings
          config={storage.googleDriveTarget}
          initialName={storage.libraryName ?? ''}
          showStorageType={false}
          onRename={(nextName) => storage.renameLibrary!(nextName)}
          onReauthorize={async () => {
            await storage.reauthorizeGoogleDrive!();
            return storage.googleDriveTarget?.email;
          }}
        />
      ) : null}
    </>
  );
}
