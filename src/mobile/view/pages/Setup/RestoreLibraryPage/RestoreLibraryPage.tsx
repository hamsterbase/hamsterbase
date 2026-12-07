import './restoreLibraryPage.css';
import { ChevronRight, CircleCheck, ScanLine, ShieldCheck } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { IAnalyticsService } from '@/platform/analytics/common/analytics';
import { ANALYTICS_EVENTS } from '@/platform/analytics/common/analyticsEvents';
import { errorMessage } from '@/base/utils/error';
import {
  GoogleOAuthCancelledError,
  type GoogleDriveRemoteLibrarySummary,
  type GoogleDriveTokens,
} from '@/core/googleDrive';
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
import { MobileSegmented } from '@/mobile/view/shared/components/MobileSegmented/MobileSegmented';
import { MobileS3Form } from '@/mobile/view/shared/components/MobileS3Form/MobileS3Form';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { MobileLibraryQrScanner } from './components/MobileLibraryQrScanner/MobileLibraryQrScanner';
import { MobileGoogleDriveRestoreSection } from './MobileGoogleDriveRestoreSection/MobileGoogleDriveRestoreSection';

/** 移动端从 S3 或 Google Drive 恢复已有资料库。 */
export function RestoreLibraryPage() {
  const analytics = useService(IAnalyticsService);
  const setupService = useService(IMobileSetupService);
  const navigation = useService(ILibraryNavigationService);
  const [provider, setProvider] = useState<'s3' | 'google-drive'>('s3');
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

  const [gdriveTokens, setGdriveTokens] = useState<GoogleDriveTokens>();
  const [gdriveLibraries, setGdriveLibraries] =
    useState<readonly GoogleDriveRemoteLibrarySummary[]>();
  const [selectedRootId, setSelectedRootId] = useState('');
  const [localName, setLocalName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const abortRef = useRef<AbortController>(undefined);
  const attachCleanup = useCallback(
    (node: HTMLElement | null) => (node ? () => abortRef.current?.abort() : undefined),
    [],
  );

  const useScannedConnection = useCallback(
    ({ name, config, recoveryPhrase }: LibraryConnection) => {
      analytics.track(ANALYTICS_EVENTS.SYNC_QR_SCANNED);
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
    [analytics],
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
      await setupService.restore({ ...submission, recoveryPhrase: parsed, viaQr: Boolean(scan) });
    } catch (cause) {
      if (cause instanceof ExistingMobileLibraryError) setExisting(cause);
      setError(errorMessage(cause));
      setBusy(false);
    }
  };

  const signInGoogleDrive = async () => {
    if (busy) return;
    setError(undefined);
    setExisting(undefined);
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try {
      const nextTokens = await setupService.authorizeGoogleDrive(controller.signal);
      const items = await setupService.listGoogleDriveLibraries(nextTokens);
      const firstAvailable = items.find((item) => !item.alreadyRegistered);
      setGdriveTokens(nextTokens);
      setGdriveLibraries(items);
      setSelectedRootId(firstAvailable?.rootId ?? '');
      setLocalName(firstAvailable?.name ?? '');
      setNameEdited(false);
    } catch (cause) {
      if (!(cause instanceof GoogleOAuthCancelledError)) {
        setError(errorMessage(cause));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleDriveRestore = async (submission: {
    readonly rootId: string;
    readonly name: string;
  }) => {
    if (busy || !gdriveTokens) return;
    setError(undefined);
    setExisting(undefined);
    setBusy(true);
    try {
      await setupService.restoreGoogleDrive({
        rootId: submission.rootId,
        name: submission.name,
        tokens: gdriveTokens,
      });
    } catch (cause) {
      if (cause instanceof ExistingMobileLibraryError) setExisting(cause);
      setError(errorMessage(cause));
      setBusy(false);
    }
  };

  const showGoogleDriveSubmit =
    provider === 'google-drive' && Boolean(gdriveTokens && gdriveLibraries?.length);

  return (
    <main
      ref={attachCleanup}
      className="m-page has-bottom-bar"
      data-testid="mobile-setup-restore-page"
    >
      <MobileTopBar backTo={MOBILE_SETUP_PATH} />

      <div className="m-hero">
        <h1 className="m-hero-title">
          {localize(
            provider === 'google-drive' ? 'googleDrive.restoreTitle' : 'mobile.setupConnectTitle',
          )}
        </h1>
      </div>

      <section className="m-section">
        <MobileSegmented
          label={localize('onboarding.storageTitle')}
          value={provider}
          options={[
            { value: 's3', label: 'S3', disabled: busy },
            { value: 'google-drive', label: localize('googleDrive.title'), disabled: busy },
          ]}
          onChange={(next) => {
            abortRef.current?.abort();
            setProvider(next);
            setError(undefined);
            setExisting(undefined);
          }}
        />
      </section>

      {provider === 's3' ? (
        <>
          {setupService.canScanQr && (
            <section className="m-section m-form-section">
              <button
                type="button"
                className="m-restore-scan-row"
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
                  className="m-nav-row-chevron"
                />
              </button>
              <p
                className="m-restore-scan-result"
                role="status"
                data-testid="mobile-restore-scan-result"
                hidden={!scan}
              >
                {scan ? (
                  <>
                    <CircleCheck aria-hidden size={16} strokeWidth={1.75} />
                    <span>
                      {localize('libraryConnectionQr.imported', { name: scan.values.name })}
                    </span>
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
        </>
      ) : (
        <MobileGoogleDriveRestoreSection
          formId={formId}
          busy={busy}
          tokens={gdriveTokens}
          libraries={gdriveLibraries}
          selectedRootId={selectedRootId}
          localName={localName}
          onSignIn={() => void signInGoogleDrive()}
          onSelectLibrary={(item) => {
            setSelectedRootId(item.rootId);
            if (!nameEdited || !localName.trim()) {
              setLocalName(item.name);
            }
          }}
          onLocalNameChange={(next) => {
            setLocalName(next);
            setNameEdited(true);
          }}
          onSubmit={(submission) => void handleGoogleDriveRestore(submission)}
        />
      )}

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

      {(provider === 's3' || showGoogleDriveSubmit) && (
        <div className="m-bottom-bar">
          <button
            type="submit"
            form={formId}
            disabled={busy}
            className="m-float-action is-solid is-full"
            data-testid={
              provider === 'google-drive'
                ? 'mobile-google-drive-restore-submit'
                : 'mobile-restore-submit'
            }
          >
            <ShieldCheck aria-hidden size={17} strokeWidth={2} />
            <span>
              {localize(
                provider === 'google-drive'
                  ? busy
                    ? 'googleDrive.restoring'
                    : 'googleDrive.restoreSubmit'
                  : busy
                    ? 'restore.restoring'
                    : 'restore.submit',
              )}
            </span>
          </button>
        </div>
      )}
      {provider === 's3' && setupService.canScanQr && scannerOpen && (
        <MobileLibraryQrScanner
          onRead={useScannedConnection}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </main>
  );
}
