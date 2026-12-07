import { SettingsGroup, type SettingsItem } from '@hamsterbase/ui/mobile';
import { useCallback, useState } from 'react';
import { Navigate } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { formatBytes } from '@/base/utils/formatBytes';
import { errorMessage } from '@/base/utils/error';
import { GoogleOAuthCancelledError } from '@/core/googleDrive';
import { shortGoogleDriveRootId } from '@/core/googleDriveFormSchema';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { ILibraryService } from '@/services/library/common/libraryService';

/** 移动端资料库二级页：本机存储占用、同步状态、本地名称修改、Google Drive 重授权与从此设备删除资料库。 */
export function LibrarySettingsPage() {
  const { storage } = useService(IMobileHostService);
  const toast = useService(IMobileToastService);
  const libraryService = useService(ILibraryService);
  useWatchEvent(storage?.onDidChange);
  const [bytes, setBytes] = useState<number>();
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editedName, setEditedName] = useState<string>();

  const measure = useCallback(
    (node: HTMLElement | null) => {
      if (!node || !storage) return;
      let mounted = true;
      void storage.size().then(
        (value) => {
          if (mounted) setBytes(value);
        },
        (cause) => {
          if (mounted) setError(errorMessage(cause));
        },
      );
      return () => {
        mounted = false;
      };
    },
    [storage],
  );
  if (!storage) return <Navigate replace to={MOBILE_SETTINGS_PATH} />;
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (cause) {
      if (!(cause instanceof GoogleOAuthCancelledError)) {
        setError(errorMessage(cause));
      }
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  const { status, remaining } = storage.syncState;
  const statusText =
    status === 'error'
      ? (storage.syncState.error ?? localize('error.syncFailed'))
      : localize(
          status === 'syncing'
            ? 'library.syncing'
            : status === 'pending'
              ? 'folder.pending'
              : storage.backgroundDownload
                ? 'folder.ready'
                : 'folder.onDemandReady',
        );
  const syncItems: SettingsItem[] = storage.synced
    ? [
        ...(storage.googleDriveTarget
          ? [
              {
                id: 'gdrive-root',
                type: 'label' as const,
                title: localize('googleDrive.settingsRootId'),
                value: shortGoogleDriveRootId(storage.googleDriveTarget.rootId),
              },
              {
                id: 'gdrive-account',
                type: 'label' as const,
                title: localize('googleDrive.settingsAccount'),
                value:
                  storage.googleDriveTarget.email ?? localize('googleDrive.settingsAccountUnknown'),
              },
              ...(storage.reauthorizeGoogleDrive
                ? [
                    {
                      id: 'gdrive-reauthorize',
                      type: 'button' as const,
                      title: localize('googleDrive.settingsReauthorize'),
                      disabled: busy,
                      onClick: () =>
                        void run(async () => {
                          await storage.reauthorizeGoogleDrive!();
                          toast.show({
                            variant: 'success',
                            message: localize('googleDrive.settingsReauthorized'),
                          });
                        }),
                    },
                  ]
                : []),
            ]
          : []),
        {
          id: 'auto-download',
          type: 'switch',
          title: localize('mobile.autoDownload'),
          description: localize('mobile.autoDownloadHint'),
          checked: storage.backgroundDownload,
          disabled: busy,
          onChange: (enabled) => void run(() => storage.setBackgroundDownload(enabled)),
        },
        {
          id: 'sync-status',
          type: 'label',
          title: localize('mobile.syncStatus'),
          value: (
            <span role="status">
              {statusText}
              {remaining ? ' · ' + localize('mobile.syncRemaining', { count: remaining }) : ''}
            </span>
          ),
        },
        {
          id: 'sync-now',
          type: 'button',
          title: localize('folder.syncNow'),
          disabled: busy || status === 'syncing',
          onClick: () => void run(() => storage.sync()),
        },
      ]
    : [];

  const baseName = storage.libraryName ?? '';
  const nameDraft = editedName ?? baseName;
  const trimmedName = nameDraft.trim();
  const canSaveName = Boolean(
    storage.renameLibrary && trimmedName && trimmedName !== baseName.trim() && !busy,
  );

  return (
    <main ref={measure} className="m-page" data-testid="mobile-library-settings-page">
      <MobileTopBar backTo={MOBILE_SETTINGS_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('library.title')}</h1>
      </div>

      <section className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'storage',
              type: 'label',
              title: localize('mobile.storageBytes'),
              value: (
                <span data-testid="mobile-storage-bytes">
                  {bytes === undefined ? '…' : formatBytes(bytes, getCurrentLocale())}
                </span>
              ),
            },
            ...syncItems,
          ]}
        />
      </section>

      {storage.googleDriveTarget && storage.renameLibrary ? (
        <section className="m-section m-form-section">
          <div className="m-form-group">
            <label className="m-field">
              <span className="m-field-label">{localize('googleDrive.settingsLocalName')}</span>
              <div className="m-input-box">
                <input
                  type="text"
                  className="m-input"
                  disabled={busy}
                  value={nameDraft}
                  onChange={(event) => setEditedName(event.target.value)}
                />
              </div>
            </label>
            <button
              type="button"
              className="m-button"
              disabled={!canSaveName}
              onClick={() =>
                void run(async () => {
                  await storage.renameLibrary!(trimmedName);
                  setEditedName(undefined);
                  libraryService.updateLibraryName?.(trimmedName);
                  toast.show({
                    variant: 'success',
                    message: localize('googleDrive.settingsNameSaved'),
                  });
                })
              }
            >
              {localize('googleDrive.settingsSaveName')}
            </button>
          </div>
        </section>
      ) : null}

      <section className="m-section">
        <SettingsGroup
          items={[
            {
              id: 'delete',
              type: 'button',
              title: localize('mobile.deleteLibrary'),
              danger: true,
              disabled: busy,
              onClick: () => setConfirm(true),
            },
          ]}
        />
      </section>

      {error ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {error}
          </div>
        </div>
      ) : null}

      <MobileConfirmSheet
        open={confirm}
        title={localize('mobile.deleteLibrary')}
        danger
        busy={busy}
        description={localize(
          storage.synced ? 'mobile.deleteSyncedHint' : 'mobile.deleteLocalHint',
        )}
        confirmLabel={localize('mobile.deleteFromDevice')}
        onConfirm={() => void run(() => storage.deleteLibrary())}
        onClose={() => setConfirm(false)}
      />
    </main>
  );
}
