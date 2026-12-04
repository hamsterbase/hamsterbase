import { ConfirmDialog } from '@hamsterbase/ui/mobile';
import { useCallback, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { formatBytes } from '@/base/utils/formatBytes';
import { MOBILE_SETUP_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileSetupService } from '@/mobile/services/setup/mobileSetupService';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import './legacyDataPage.css';

/** 旧版历史数据页面：展示说明、页内导出进度（仅在退出页面时确认取消）、导出与删除操作。 */
export function LegacyDataPage() {
  const setupService = useService(IMobileSetupService);
  const toastService = useService(IMobileToastService);
  const navigate = useNavigate();
  useWatchEvent(setupService.onDidChange);

  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const { hasLegacyData, hasExportedLegacyData, legacyExport } = setupService.state;
  const progress =
    legacyExport?.status === 'preparing' || legacyExport?.status === 'exporting'
      ? legacyExport
      : undefined;
  const deleting = legacyExport?.status === 'deleting';
  const exportBusy = legacyExport?.status === 'choosing' || Boolean(progress);
  const busy = exportBusy || deleting || leaving;

  const bindPage = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      const unregister = setupService.registerBackInterceptor?.(() => {
        const status = setupService.state.legacyExport?.status;
        if (status === 'deleting') return true;
        if (status === 'preparing' || status === 'exporting') {
          setLeaveConfirmOpen(true);
          return true;
        }
        return false;
      });
      return () => {
        unregister?.();
        const status = setupService.state.legacyExport?.status;
        if (status === 'preparing' || status === 'exporting') {
          void setupService.cancelLegacyDataExport?.();
        }
      };
    },
    [setupService],
  );

  if (!hasLegacyData && !deleting) {
    return <Navigate replace to={MOBILE_SETUP_PATH} />;
  }

  const leavePage = () => {
    if (
      window.history.state &&
      typeof window.history.state.idx === 'number' &&
      window.history.state.idx > 0
    ) {
      void navigate(-1);
    } else {
      void navigate(MOBILE_SETUP_PATH, { replace: true });
    }
  };

  const handleBack = () => {
    if (deleting || leaving) return;
    if (progress) {
      setLeaveConfirmOpen(true);
      return;
    }
    leavePage();
  };

  const confirmLeave = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await setupService.cancelLegacyDataExport?.();
    } finally {
      setLeaving(false);
      setLeaveConfirmOpen(false);
      leavePage();
    }
  };

  const confirmDelete = async () => {
    const deleted = await setupService.deleteLegacyData?.();
    setDeleteConfirmOpen(false);
    if (deleted) {
      void navigate(MOBILE_SETUP_PATH, { replace: true });
    }
  };

  let percent: number | undefined;
  let progressText = localize('mobile.legacyDataPreparing');
  if (progress?.status === 'exporting') {
    const fraction =
      progress.totalBytes > 0
        ? progress.processedBytes / progress.totalBytes
        : progress.processedFiles / Math.max(1, progress.totalFiles);
    percent = Math.min(100, Math.floor(100 * fraction));
    const locale = getCurrentLocale();
    progressText = localize('mobile.legacyDataProgress', {
      exported: formatBytes(progress.processedBytes, locale),
      total: formatBytes(progress.totalBytes, locale),
      percent,
    });
  }

  return (
    <main className="m-page has-bottom-bar" ref={bindPage} data-testid="mobile-setup-legacy-page">
      <MobileTopBar
        backTo={MOBILE_SETUP_PATH}
        backDisabled={deleting || leaving}
        onBack={handleBack}
      />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('mobile.legacyDataTitle')}</h1>
        <p className="m-legacy-page-desc">{localize('mobile.legacyDataPageDescription')}</p>
      </div>

      {progress && (
        <section className="m-section">
          <div className="m-legacy-progress-card" data-testid="mobile-legacy-export-progress">
            <div className="m-legacy-progress-title">
              {localize('mobile.legacyDataExportingTitle')}
            </div>
            <div
              className="m-legacy-export-track"
              role="progressbar"
              aria-label={localize('mobile.legacyDataExportingTitle')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-valuetext={progressText}
            >
              <span
                className={percent === undefined ? 'is-indeterminate' : undefined}
                style={percent === undefined ? undefined : { width: `${percent}%` }}
              />
            </div>
            <p className="m-legacy-export-count">{progressText}</p>
            <p className="m-legacy-export-hint">{localize('mobile.legacyDataKeepOpen')}</p>
          </div>
        </section>
      )}

      {legacyExport?.status === 'error' && (
        <section className="m-section">
          <div className="m-error-box" role="alert">
            {legacyExport.message}
          </div>
        </section>
      )}

      <div className="m-bottom-bar m-legacy-bottom-bar">
        <button
          type="button"
          className="m-float-action is-solid is-full"
          disabled={busy}
          data-testid="mobile-legacy-export-action"
          onClick={() => {
            toastService.dismiss();
            void setupService.exportLegacyData?.();
          }}
        >
          {localize(
            exportBusy
              ? 'mobile.legacyDataExportingAction'
              : hasExportedLegacyData
                ? 'mobile.legacyDataExportAgain'
                : 'mobile.legacyDataExportAction',
          )}
        </button>
        <button
          type="button"
          className="m-button is-danger is-full"
          disabled={busy}
          data-testid="mobile-legacy-delete-action"
          onClick={() => {
            toastService.dismiss();
            setDeleteConfirmOpen(true);
          }}
        >
          {localize(deleting ? 'mobile.legacyDataDeleting' : 'mobile.legacyDataDeleteAction')}
        </button>
      </div>

      <ConfirmDialog
        layout="inline"
        open={leaveConfirmOpen && Boolean(progress)}
        title={localize('mobile.legacyDataLeaveTitle')}
        description={localize('mobile.legacyDataLeaveDescription')}
        cancelLabel={localize('mobile.legacyDataLeaveStay')}
        confirmLabel={localize('mobile.legacyDataLeaveConfirm')}
        loading={leaving}
        data-testid="mobile-legacy-leave-alert"
        cancelButtonProps={{ 'data-testid': 'mobile-legacy-leave-stay' }}
        confirmButtonProps={{ 'data-testid': 'mobile-legacy-leave-confirm' }}
        onCancel={() => setLeaveConfirmOpen(false)}
        onConfirm={() => void confirmLeave()}
      />

      <ConfirmDialog
        layout="inline"
        open={deleteConfirmOpen && !progress}
        title={localize('mobile.legacyDataDeleteAction')}
        description={localize(
          hasExportedLegacyData
            ? 'mobile.legacyDataDeleteExportedHint'
            : 'mobile.legacyDataDeleteHint',
        )}
        cancelLabel={localize('common.cancel')}
        confirmLabel={localize('mobile.legacyDataDeleteConfirm')}
        danger
        loading={deleting}
        data-testid="mobile-legacy-delete-alert"
        cancelButtonProps={{ 'data-testid': 'mobile-legacy-delete-cancel' }}
        confirmButtonProps={{ 'data-testid': 'mobile-legacy-delete-confirm' }}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => void confirmDelete()}
      />
    </main>
  );
}
