import { SettingsGroup, type SettingsItem } from '@hamsterbase-modules/ui-mobile';
import { useCallback, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { errorMessage } from '@hamsterbase/base';
import { formatBytes } from '@/base/utils/formatBytes';
import {
  type BackgroundDownloadKind,
  GoogleOAuthCancelledError,
  shortGoogleDriveRootId,
} from '@hamsterbase/library';
import { folderSyncLabel } from '@/core/folderSyncLabel';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { IMobileLaunch } from '@/mobile/services/launch/mobileLaunch';
import {
  MOBILE_SETTINGS_LIBRARY_NAME_PATH,
  MOBILE_SETTINGS_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';
import { MobileLibraryConnectionSheet } from '@/mobile/view/shared/components/MobileLibraryConnectionSheet/MobileLibraryConnectionSheet';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import './librarySettingsPage.css';

/** 移动端资料库二级页：本机存储占用、同步状态、Google Drive 账号与改名入口、以及从此设备删除资料库。 */
export function LibrarySettingsPage() {
  const { storage, connectionExport: hostConnectionExport } = useService(IMobileHostService);
  const launch = useService(IMobileLaunch);
  const toast = useService(IMobileToastService);
  useWatchEvent(storage?.onDidChange);
  const [bytes, setBytes] = useState<number>();
  const [pageError, setPageError] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [reauthorizing, setReauthorizing] = useState(false);
  const [syncingRequest, setSyncingRequest] = useState(false);
  const [togglingDownload, setTogglingDownload] = useState({ webpages: false, ebooks: false });
  const [deleting, setDeleting] = useState(false);
  const reauthAbortRef = useRef<AbortController>(undefined);

  const attachLifecycle = useCallback(
    (node: HTMLElement | null) => {
      if (!node || !storage) return;
      let mounted = true;
      void storage.size().then(
        (value) => {
          if (mounted) setBytes(value);
        },
        (cause) => {
          if (mounted) setPageError(errorMessage(cause));
        },
      );
      return () => {
        mounted = false;
        reauthAbortRef.current?.abort();
      };
    },
    [storage],
  );

  if (!storage) {
    if (!hostConnectionExport || launch.mode !== 'normal' || launch.library.storage.kind !== 's3') {
      return <Navigate replace to={MOBILE_SETTINGS_PATH} />;
    }
    const { config } = launch.library.storage;
    const webItems: SettingsItem[] = [
      {
        id: 'storage-type',
        type: 'label',
        title: localize('settings.libraryStorageType'),
        value: localize('onboarding.s3Title'),
      },
      {
        id: 's3-endpoint',
        type: 'label',
        title: localize('onboarding.endpoint'),
        description: <span className="m-mono">{config.endpoint}</span>,
      },
      {
        id: 's3-bucket',
        type: 'label',
        title: localize('onboarding.bucket'),
        value: <span className="m-mono">{config.bucket}</span>,
      },
      ...(config.prefix
        ? [
            {
              id: 's3-prefix',
              type: 'label' as const,
              title: localize('onboarding.prefix'),
              value: <span className="m-mono">{config.prefix}</span>,
            },
          ]
        : []),
      {
        id: 'connect-device',
        type: 'button',
        title: localize('libraryConnectionQr.connectMobile'),
        'data-testid': 'mobile-library-connect-device',
        onClick: () => setConnectOpen(true),
      },
    ];
    return (
      <main className="m-page m-library-settings-page" data-testid="mobile-library-settings-page">
        <MobileTopBar backTo={MOBILE_SETTINGS_PATH} title={localize('library.title')} />
        <section className="m-section">
          <SettingsGroup title={localize('settings.libraryStorage')} items={webItems} />
        </section>
        {connectOpen ? (
          <MobileLibraryConnectionSheet
            connectionExport={hostConnectionExport}
            onClose={() => setConnectOpen(false)}
          />
        ) : null}
      </main>
    );
  }

  const handleReauthorize = async () => {
    if (!storage.reauthorizeGoogleDrive || deleting) return;
    if (reauthorizing) {
      reauthAbortRef.current?.abort();
      return;
    }
    const controller = new AbortController();
    reauthAbortRef.current = controller;
    setReauthorizing(true);
    try {
      await storage.reauthorizeGoogleDrive(controller.signal);
      toast.show({
        variant: 'success',
        message: localize('googleDrive.settingsReauthorized'),
      });
    } catch (cause) {
      if (!(cause instanceof GoogleOAuthCancelledError)) {
        toast.show({
          variant: 'error',
          message: errorMessage(cause),
        });
      }
    } finally {
      if (reauthAbortRef.current === controller) {
        reauthAbortRef.current = undefined;
        setReauthorizing(false);
      }
    }
  };

  const handleToggleBackgroundDownload = async (kind: BackgroundDownloadKind, enabled: boolean) => {
    if (deleting || togglingDownload[kind]) return;
    setTogglingDownload((current) => ({ ...current, [kind]: true }));
    try {
      await storage.setBackgroundDownload(kind, enabled);
    } catch (cause) {
      toast.show({ variant: 'error', message: errorMessage(cause) });
    } finally {
      setTogglingDownload((current) => ({ ...current, [kind]: false }));
    }
  };

  const handleSyncNow = async () => {
    if (deleting || syncingRequest || storage.syncState.status === 'syncing') return;
    setSyncingRequest(true);
    try {
      await storage.sync();
    } catch (cause) {
      toast.show({ variant: 'error', message: errorMessage(cause) });
    } finally {
      setSyncingRequest(false);
    }
  };

  const handleDelete = async () => {
    if (deleting || reauthorizing) return;
    setDeleting(true);
    setPageError(undefined);
    try {
      await storage.deleteLibrary();
    } catch (cause) {
      setPageError(errorMessage(cause));
    } finally {
      setDeleting(false);
      setConfirm(false);
    }
  };

  const baseName = storage.libraryName ?? '';
  const storageSizeItem: SettingsItem = {
    id: 'storage',
    type: 'label',
    title: localize('mobile.storageBytes'),
    value: (
      <span data-testid="mobile-storage-bytes">
        {bytes === undefined ? '…' : formatBytes(bytes, getCurrentLocale())}
      </span>
    ),
  };

  const { status, remaining } = storage.syncState;
  const syncActive = syncingRequest || status === 'syncing';
  const syncStatusLabel = folderSyncLabel({ status, remaining }, storage.backgroundDownload);

  const googleDriveItems: SettingsItem[] = storage.googleDriveTarget
    ? [
        ...(storage.renameLibrary
          ? [
              {
                id: 'library-name',
                type: 'link' as const,
                title: localize('googleDrive.settingsLocalName'),
                value: baseName,
                href: MOBILE_SETTINGS_LIBRARY_NAME_PATH,
                inert: deleting,
                'aria-disabled': deleting || undefined,
                'data-testid': 'mobile-library-rename',
              },
            ]
          : []),
        {
          id: 'gdrive-root',
          type: 'label',
          title: localize('googleDrive.settingsRootId'),
          value: (
            <span className="m-mono">
              {shortGoogleDriveRootId(storage.googleDriveTarget.rootId)}
            </span>
          ),
        },
        {
          id: 'gdrive-account',
          type: 'label',
          title: localize('googleDrive.settingsAccount'),
          description:
            storage.googleDriveTarget.email ?? localize('googleDrive.settingsAccountUnknown'),
        },
        ...(storage.reauthorizeGoogleDrive
          ? [
              {
                id: 'gdrive-reauthorize',
                type: 'button' as const,
                title: localize(
                  reauthorizing
                    ? 'googleDrive.settingsReauthorizing'
                    : 'googleDrive.settingsReauthorize',
                ),
                value: reauthorizing ? localize('common.cancel') : undefined,
                loading: reauthorizing,
                disabled: deleting,
                'data-testid': 'mobile-google-drive-reauthorize',
                onClick: () => void handleReauthorize(),
              },
            ]
          : []),
      ]
    : [];

  const syncItems: SettingsItem[] = [
    {
      id: 'sync-status',
      type: 'label',
      title: localize('mobile.syncStatus'),
      description:
        status === 'error' && storage.syncState.error ? (
          <span className="m-library-sync-error">{storage.syncState.error}</span>
        ) : undefined,
      value: (
        <span
          role="status"
          className={
            status === 'error'
              ? 'm-library-sync-status m-library-sync-error'
              : 'm-library-sync-status'
          }
        >
          {syncStatusLabel}
        </span>
      ),
    },
    {
      id: 'webpage-download',
      type: 'switch',
      title: localize('mobile.webpageDownload'),
      description: localize('mobile.webpageDownloadHint'),
      checked: storage.backgroundDownload.webpages,
      disabled: deleting || togglingDownload.webpages,
      onChange: (enabled) => void handleToggleBackgroundDownload('webpages', enabled),
    },
    {
      id: 'ebook-download',
      type: 'switch',
      title: localize('mobile.ebookDownload'),
      description: localize('mobile.ebookDownloadHint'),
      checked: storage.backgroundDownload.ebooks,
      disabled: deleting || togglingDownload.ebooks,
      onChange: (enabled) => void handleToggleBackgroundDownload('ebooks', enabled),
    },
    {
      id: 'sync-now',
      type: 'button',
      title: localize(status === 'error' ? 'common.retry' : 'folder.syncNow'),
      loading: syncActive,
      disabled: deleting || syncActive,
      onClick: () => void handleSyncNow(),
    },
  ];

  const deleteHintKey =
    storage.syncProvider === 'google-drive'
      ? 'mobile.deleteGoogleDriveHint'
      : storage.synced
        ? 'mobile.deleteSyncedHint'
        : 'mobile.deleteLocalHint';

  return (
    <main
      ref={attachLifecycle}
      className="m-page m-library-settings-page"
      data-testid="mobile-library-settings-page"
    >
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} title={localize('library.title')} />

      {storage.synced ? (
        <>
          <section className="m-section">
            <SettingsGroup
              title={localize('folder.storageGroup')}
              items={[
                {
                  id: 'storage-type',
                  type: 'label',
                  title: localize('settings.libraryStorageType'),
                  value: localize(
                    storage.syncProvider === 'google-drive'
                      ? 'mobile.localAndGoogleDrive'
                      : 'mobile.localAndS3',
                  ),
                },
                storageSizeItem,
                ...(storage.connectionExport
                  ? [
                      {
                        id: 'connect-device',
                        type: 'button' as const,
                        title: localize('libraryConnectionQr.connectMobile'),
                        disabled: deleting,
                        'data-testid': 'mobile-library-connect-device',
                        onClick: () => setConnectOpen(true),
                      },
                    ]
                  : []),
              ]}
            />
          </section>

          {googleDriveItems.length > 0 ? (
            <section className="m-section">
              <SettingsGroup
                title={localize('googleDrive.title')}
                renderLink={({ href, ...props }) => <Link {...props} to={href} />}
                items={googleDriveItems}
              />
            </section>
          ) : null}

          <section className="m-section m-library-sync-section">
            <SettingsGroup title={localize('library.syncShort')} items={syncItems} />
          </section>
        </>
      ) : (
        <section className="m-section">
          <SettingsGroup items={[storageSizeItem]} />
        </section>
      )}

      {pageError ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {pageError}
          </div>
        </div>
      ) : null}

      <section className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'delete',
              type: 'button',
              title: localize('mobile.deleteLibrary'),
              danger: true,
              disabled: deleting || reauthorizing,
              onClick: () => setConfirm(true),
            },
          ]}
        />
      </section>

      <MobileConfirmSheet
        open={confirm}
        title={localize('mobile.deleteLibrary')}
        danger
        busy={deleting}
        description={localize(deleteHintKey)}
        confirmLabel={localize('mobile.deleteFromDevice')}
        onConfirm={() => void handleDelete()}
        onClose={() => setConfirm(false)}
      />
      {connectOpen && storage.connectionExport ? (
        <MobileLibraryConnectionSheet
          connectionExport={storage.connectionExport}
          onClose={() => setConnectOpen(false)}
        />
      ) : null}
    </main>
  );
}
