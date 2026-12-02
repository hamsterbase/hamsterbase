import './restoreLibraryPage.css';
import { ChevronRight, CircleCheck, ScanLine, ShieldCheck } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@/base/utils/error';
import type { LibraryConnection } from '@/core/libraryConnectionQr';
import { parseRecoveryPhrase } from '@/core/recoveryPhrase';
import { MOBILE_SETUP_PATH } from '@/mobile/services/routes/mobileRoutes';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import {
  ExistingMobileLibraryError,
  IMobileSetupService,
} from '@/mobile/services/setup/mobileSetupService';
import type {
  MobileS3FormSubmission,
  MobileS3FormValues,
} from '@/mobile/services/setup/mobileS3FormSchema';
import { MobileS3Form } from '@/mobile/view/shared/components/MobileS3Form/MobileS3Form';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileLibraryQrScanner } from './components/MobileLibraryQrScanner/MobileLibraryQrScanner';

/** 移动端从 S3 与 12 词恢复短语还原已有资料库。 */
export function RestoreLibraryPage() {
  const setupService = useService(IMobileSetupService);
  const navigation = useService(ILibraryNavigationService);
  const [existing, setExisting] = useState<ExistingMobileLibraryError>();
  const formId = useId();
  const phraseSectionRef = useRef<HTMLElement>(null);
  const [restorePhrase, setRestorePhrase] = useState('');
  const [phraseError, setPhraseError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scan, setScan] = useState<{
    revision: number;
    values: MobileS3FormValues;
  }>();
  const useScannedConnection = useCallback(
    ({ name, config, recoveryPhrase }: LibraryConnection) => {
      setScan((previous) => ({
        revision: (previous?.revision ?? 0) + 1,
        values: { ...config, name, prefix: config.prefix ?? '' },
      }));
      setRestorePhrase(recoveryPhrase);
      setPhraseError(undefined);
      setError(undefined);
      setExisting(undefined);
      setScannerOpen(false);
    },
    [],
  );

  const handleSubmit = async (submission: MobileS3FormSubmission) => {
    if (busy) return;
    setError(undefined);
    setExisting(undefined);
    setPhraseError(undefined);
    const parsed = parseRecoveryPhrase(restorePhrase);
    if (!parsed) {
      setPhraseError(localize('restore.invalidPhrase'));
      requestAnimationFrame(() => {
        phraseSectionRef.current?.scrollIntoView({ block: 'end' });
      });
      return;
    }
    setBusy(true);
    try {
      await setupService.restore({ ...submission, recoveryPhrase: parsed });
    } catch (cause) {
      if (cause instanceof ExistingMobileLibraryError) setExisting(cause);
      setError(errorMessage(cause));
      setBusy(false);
    }
  };

  return (
    <main className="m-page has-bottom-bar" data-testid="mobile-setup-restore-page">
      <MobileTopBar backTo={MOBILE_SETUP_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">{localize('mobile.setupConnectTitle')}</h1>
      </div>

      {setupService.canScanQr && (
        <section className="m-section m-form-section">
          <div className="m-settings-group">
            <button
              type="button"
              className="m-settings-row m-restore-scan-row"
              disabled={busy}
              data-testid="mobile-restore-scan-qr"
              onClick={() => setScannerOpen(true)}
            >
              <span className="m-nav-row-icon" aria-hidden="true">
                <ScanLine size={18} strokeWidth={1.65} />
              </span>
              <span className="m-nav-row-body">
                <span className="m-nav-row-title">
                  {localize(scan ? 'libraryConnectionQr.rescan' : 'libraryConnectionQr.scan')}
                </span>
                <span className="m-nav-row-subtitle is-wrap">
                  {localize('libraryConnectionQr.scanDescription')}
                </span>
              </span>
              <ChevronRight
                aria-hidden
                size={16}
                strokeWidth={1.75}
                className="m-settings-trailing-icon"
              />
            </button>
          </div>
          <p
            className="m-restore-scan-result"
            role="status"
            data-testid="mobile-restore-scan-result"
            hidden={!scan}
          >
            {scan ? (
              <>
                <CircleCheck aria-hidden size={16} strokeWidth={1.75} />
                <span>{localize('libraryConnectionQr.imported', { name: scan.values.name })}</span>
              </>
            ) : null}
          </p>
        </section>
      )}

      <section className="m-section m-form-section">
        <MobileS3Form
          key={scan?.revision}
          sessionToken={!!setupService.createLocal || !!scan?.values.sessionToken}
          initialValues={scan?.values}
          formId={formId}
          busy={busy}
          onSubmit={handleSubmit}
        />
      </section>

      <section ref={phraseSectionRef} className="m-section m-form-section">
        <label className="m-field">
          <span className="m-field-label">{localize('restore.phraseLabel')}</span>
          <div
            className={
              phraseError ? 'm-input-box is-textarea is-invalid' : 'm-input-box is-textarea'
            }
          >
            <textarea
              className="m-textarea m-mono"
              rows={3}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={busy}
              form={formId}
              placeholder={localize('restore.phrasePlaceholder')}
              value={restorePhrase}
              data-testid="mobile-restore-phrase"
              onChange={(event) => {
                setRestorePhrase(event.target.value);
                if (phraseError) setPhraseError(undefined);
              }}
            />
          </div>
          {phraseError ? (
            <p className="m-field-error" role="alert">
              {phraseError}
            </p>
          ) : null}
        </label>
      </section>

      {error ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            <strong>{localize('restore.errorTitle')}</strong>
            <br />
            {error}
            {existing && (
              <button
                className="m-button"
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await navigation.open(existing.libraryId);
                  } catch (cause) {
                    setError(errorMessage(cause));
                    setBusy(false);
                  }
                }}
              >
                {localize('mobile.openExisting', { name: existing.libraryName })}
              </button>
            )}
          </div>
        </div>
      ) : null}

      <div className="m-bottom-bar">
        <button
          type="submit"
          form={formId}
          disabled={busy}
          className="m-float-action is-solid is-full"
          data-testid="mobile-restore-submit"
        >
          <ShieldCheck aria-hidden size={17} strokeWidth={2} />
          <span>{localize(busy ? 'restore.restoring' : 'restore.submit')}</span>
        </button>
      </div>
      {setupService.canScanQr && scannerOpen && (
        <MobileLibraryQrScanner
          onRead={useScannedConnection}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </main>
  );
}
