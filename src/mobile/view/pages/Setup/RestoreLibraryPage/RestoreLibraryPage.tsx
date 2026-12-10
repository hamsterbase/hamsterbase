import './restoreLibraryPage.css';
import {
  ChevronRight,
  CircleCheck,
  Cloud,
  Database,
  KeyRound,
  ScanLine,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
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
import {
  MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH,
  MOBILE_SETUP_PATH,
  MOBILE_SETUP_RESTORE_GOOGLE_DRIVE_PATH,
  MOBILE_SETUP_RESTORE_PATH,
  MOBILE_SETUP_RESTORE_S3_PATH,
} from '@/mobile/services/routes/mobileRoutes';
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
import { MobileLibraryPairReceiver } from './components/MobileLibraryPairReceiver/MobileLibraryPairReceiver';
import { MobileLibraryQrScanner } from './components/MobileLibraryQrScanner/MobileLibraryQrScanner';
import { MobileGoogleDriveRestoreSection } from './MobileGoogleDriveRestoreSection/MobileGoogleDriveRestoreSection';

type RestoreProvider = 's3' | 'google-drive';

/** 移动端从 S3 或 Google Drive 恢复已有资料库：先以开放式列表选择来源，再进入对应子页完成恢复。 */
export function RestoreLibraryPage({ provider }: { readonly provider?: RestoreProvider }) {
  const analytics = useService(IAnalyticsService);
  const setupService = useService(IMobileSetupService);
  const navigation = useService(ILibraryNavigationService);
  const navigate = useNavigate();
  const [existing, setExisting] = useState<ExistingMobileLibraryError>();
  const formId = useId();
  const phraseSectionRef = useRef<HTMLElement>(null);
  const [restorePhrase, setRestorePhrase] = useState('');
  const [phraseError, setPhraseError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pairReceiverOpen, setPairReceiverOpen] = useState(false);
  const [scan, setScan] = useState<{
    revision: number;
    source: 'qr' | 'pair';
    values: MobileS3FormValues;
  }>();

  const [gdriveTokens, setGdriveTokens] = useState<GoogleDriveTokens>();
  const [gdriveLibraries, setGdriveLibraries] =
    useState<readonly GoogleDriveRemoteLibrarySummary[]>();
  const [gdrivePhase, setGdrivePhase] = useState<'idle' | 'authorizing' | 'loading' | 'restoring'>(
    'idle',
  );
  const [selectedRootId, setSelectedRootId] = useState('');
  const [localName, setLocalName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const abortRef = useRef<AbortController>(undefined);
  const attachCleanup = useCallback(
    (node: HTMLElement | null) => (node ? () => abortRef.current?.abort() : undefined),
    [],
  );

  const applyImportedConnection = useCallback(
    (source: 'qr' | 'pair', { name, config, recoveryPhrase }: LibraryConnection) => {
      if (source === 'qr') analytics.track(ANALYTICS_EVENTS.SYNC_QR_SCANNED);
      else analytics.track(ANALYTICS_EVENTS.SYNC_PAIR_RECEIVED);
      setScan((previous) => ({
        revision: (previous?.revision ?? 0) + 1,
        source,
        values: { ...config, name, prefix: config.prefix ?? '' },
      }));
      setRestorePhrase(recoveryPhrase);
      setPhraseError(undefined);
      setError(undefined);
      setExisting(undefined);
      setScannerOpen(false);
      setPairReceiverOpen(false);
    },
    [analytics],
  );
  const useScannedConnection = useCallback(
    (connection: LibraryConnection) => applyImportedConnection('qr', connection),
    [applyImportedConnection],
  );
  const usePairedConnection = useCallback(
    (connection: LibraryConnection) => applyImportedConnection('pair', connection),
    [applyImportedConnection],
  );

  if (!provider) {
    const choices = [
      {
        id: 'google-drive',
        to: MOBILE_SETUP_RESTORE_GOOGLE_DRIVE_PATH,
        testId: 'mobile-restore-choice-google-drive',
        icon: <Cloud size={18} strokeWidth={1.65} />,
        title: localize('googleDrive.title'),
        subtitle: localize('googleDrive.restoreDescription'),
      },
      {
        id: 's3',
        to: MOBILE_SETUP_RESTORE_S3_PATH,
        testId: 'mobile-restore-choice-s3',
        icon: <Database size={18} strokeWidth={1.65} />,
        title: localize('onboarding.s3Title'),
        subtitle: localize('mobile.restoreFromS3Hint'),
      },
    ];

    return (
      <main className="m-page" data-testid="mobile-setup-restore-choice-page">
        <MobileTopBar backTo={MOBILE_SETUP_PATH} title={localize('folder.restoreChoiceTitle')} />

        <section className="m-section m-nav-section">
          <div className="m-nav-list">
            {choices.map((choice) => (
              <Link
                key={choice.id}
                to={choice.to}
                className="m-nav-row is-top"
                data-testid={choice.testId}
              >
                <span className="m-nav-row-icon" aria-hidden>
                  {choice.icon}
                </span>
                <div className="m-nav-row-body">
                  <div className="m-nav-row-title">{choice.title}</div>
                  <div className="m-nav-row-subtitle is-wrap">{choice.subtitle}</div>
                </div>
                <span className="m-nav-row-trailing" aria-hidden>
                  <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      </main>
    );
  }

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
      await setupService.restore({
        ...submission,
        recoveryPhrase: parsed,
        viaQr: scan?.source === 'qr',
        viaPair: scan?.source === 'pair',
      });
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
    setGdrivePhase('authorizing');
    try {
      const nextTokens = await setupService.authorizeGoogleDrive(controller.signal);
      setGdrivePhase('loading');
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
      setGdrivePhase('idle');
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
    setGdrivePhase('restoring');
    try {
      await setupService.restoreGoogleDrive({
        rootId: submission.rootId,
        name: submission.name,
        tokens: gdriveTokens,
      });
    } catch (cause) {
      if (cause instanceof ExistingMobileLibraryError) setExisting(cause);
      setError(errorMessage(cause));
      setGdrivePhase('idle');
      setBusy(false);
    }
  };

  const hasAvailableGoogleDrive = Boolean(gdriveLibraries?.some((item) => !item.alreadyRegistered));
  const showGoogleDriveSubmit =
    provider === 'google-drive' && Boolean(gdriveTokens && hasAvailableGoogleDrive);
  const showBottomBar = provider === 's3' || showGoogleDriveSubmit;

  return (
    <main
      ref={attachCleanup}
      className={showBottomBar ? 'm-page has-bottom-bar' : 'm-page'}
      data-testid="mobile-setup-restore-page"
    >
      <MobileTopBar
        backTo={MOBILE_SETUP_RESTORE_PATH}
        title={localize(
          provider === 'google-drive' ? 'googleDrive.restoreTitle' : 'mobile.setupConnectTitle',
        )}
      />

      {provider === 's3' ? (
        <>
          <section className="m-section m-form-section">
            <div className="m-restore-quick-actions">
              {setupService.canScanQr && (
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
                      {localize(
                        scan?.source === 'qr'
                          ? 'libraryConnectionQr.rescan'
                          : 'libraryConnectionQr.scan',
                      )}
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
              )}
              <button
                type="button"
                className="m-restore-scan-row"
                disabled={busy}
                data-testid="mobile-restore-pair-code"
                onClick={() => setPairReceiverOpen(true)}
              >
                <span className="m-nav-row-icon" aria-hidden="true">
                  <KeyRound size={18} strokeWidth={1.65} />
                </span>
                <span className="m-nav-row-body">
                  <span className="m-nav-row-title">
                    {localize(
                      scan?.source === 'pair'
                        ? 'libraryConnectionPair.receiveAgain'
                        : 'libraryConnectionPair.receiveTitle',
                    )}
                  </span>
                  <span className="m-nav-row-subtitle is-wrap">
                    {localize('libraryConnectionPair.receiveDescription')}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden
                  size={16}
                  strokeWidth={1.75}
                  className="m-nav-row-chevron"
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
                  <span>
                    {localize('libraryConnectionQr.imported', { name: scan.values.name })}
                  </span>
                </>
              ) : null}
            </p>
          </section>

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
          phase={gdrivePhase}
          tokens={gdriveTokens}
          libraries={gdriveLibraries}
          selectedRootId={selectedRootId}
          localName={localName}
          alreadyAddedLabel={localize(
            setupService.createLocal
              ? 'googleDrive.alreadyAddedOnDevice'
              : 'googleDrive.alreadyAddedBadge',
          )}
          onSignIn={() => void signInGoogleDrive()}
          onCreateNew={() => void navigate(MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH)}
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

      {showBottomBar && (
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
      {provider === 's3' && pairReceiverOpen && (
        <MobileLibraryPairReceiver
          onRead={usePairedConnection}
          onClose={() => setPairReceiverOpen(false)}
        />
      )}
    </main>
  );
}
