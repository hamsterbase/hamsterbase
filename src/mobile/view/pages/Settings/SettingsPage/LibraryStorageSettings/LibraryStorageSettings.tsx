import { useCallback, useState } from 'react';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { formatBytes } from '@/base/utils/formatBytes';
import { errorMessage } from '@/base/utils/error';
import { IMobileHostService } from '@/mobile/services/host/mobileHostService';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';
import { MobileSwitch } from '@/mobile/view/shared/components/MobileSwitch/MobileSwitch';

export function LibraryStorageSettings() {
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
  if (!storage) return null;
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
  return (
    <section className="m-section" ref={measure}>
      <h2 className="m-section-title">{localize('library.title')}</h2>
      <div className="m-settings-group">
        <div className="m-settings-row">
          <span className="m-settings-label">{localize('mobile.storageBytes')}</span>
          <span>{bytes === undefined ? '…' : formatBytes(bytes, getCurrentLocale())}</span>
        </div>
        {storage.synced && (
          <>
            <div className="m-settings-row">
              <div className="m-nav-row-body">
                <div className="m-settings-label">{localize('mobile.autoDownload')}</div>
                <div className="m-nav-row-subtitle is-wrap">
                  {localize('mobile.autoDownloadHint')}
                </div>
              </div>
              <MobileSwitch
                checked={storage.backgroundDownload}
                disabled={busy}
                label={localize('mobile.autoDownload')}
                onChange={(enabled) => void run(() => storage.setBackgroundDownload(enabled))}
              />
            </div>
            <div className="m-settings-row">
              <span className="m-settings-label">{localize('mobile.syncStatus')}</span>
              <span role="status">
                {statusText}
                {remaining ? ' · ' + localize('mobile.syncRemaining', { count: remaining }) : ''}
              </span>
            </div>
            <button
              type="button"
              className="m-settings-row"
              disabled={busy || status === 'syncing'}
              onClick={() => void run(() => storage.sync())}
            >
              {localize('folder.syncNow')}
            </button>
          </>
        )}
        <button
          type="button"
          className="m-settings-row is-danger"
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          {localize('mobile.deleteLibrary')}
        </button>
      </div>
      {error && (
        <p className="m-error-box" role="alert">
          {error}
        </p>
      )}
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
    </section>
  );
}
