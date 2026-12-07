import { SettingsGroup, type SettingsItem } from '@hamsterbase/ui/mobile';
import { useCallback, useState } from 'react';
import { Navigate } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { formatBytes } from '@/base/utils/formatBytes';
import { errorMessage } from '@/base/utils/error';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { MOBILE_SETTINGS_PATH } from '@/mobile/services/routes/mobileRoutes';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';

/** 移动端资料库二级页：本机存储占用、同步状态与从此设备删除资料库。 */
export function LibrarySettingsPage() {
  const { storage } = useService(IMobileHostService);
  useWatchEvent(storage?.onDidChange);
  const [bytes, setBytes] = useState<number>();
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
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
      setError(errorMessage(cause));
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
  const syncItems: readonly SettingsItem[] = storage.synced
    ? [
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
