import { ChevronRight, Cloud, Database, HardDrive } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@/base/utils/error';
import { GoogleOAuthCancelledError, type GoogleDriveTokens } from '@/core/googleDrive';
import { generateGoogleDriveRootId } from '@/core/googleDriveFormSchema';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import {
  MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH,
  MOBILE_SETUP_NEW_LOCAL_PATH,
  MOBILE_SETUP_NEW_PATH,
  MOBILE_SETUP_NEW_S3_PATH,
  MOBILE_SETUP_PATH,
} from '@/mobile/services/routes/mobileRoutes';
import { IMobileSetupService } from '@/mobile/services/setup/mobileSetupService';
import type { MobileS3FormSubmission } from '@/mobile/services/setup/mobileS3FormSchema';
import { MobileCheckbox } from '@/mobile/view/shared/components/MobileCheckbox/MobileCheckbox';
import { MobileRecoveryPhraseGrid } from '@/mobile/view/shared/components/MobileRecoveryPhraseGrid/MobileRecoveryPhraseGrid';
import { MobileS3Form } from '@/mobile/view/shared/components/MobileS3Form/MobileS3Form';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';
import { LocalLibraryForm } from './LocalLibraryForm/LocalLibraryForm';
import { MobileGoogleDriveCreateForm } from './MobileGoogleDriveCreateForm/MobileGoogleDriveCreateForm';

type CreateMode = 'local' | 'google-drive' | 's3';
type CreateStep = 'credentials' | 'recovery';

/** 移动端新建资料库流程：先以开放式列表选择存储方式，再进入对应子页完成配置。 */
export function NewLibraryPage({ mode }: { readonly mode?: CreateMode }) {
  const setupService = useService(IMobileSetupService);
  const clipboard = useService(IClipboardService);
  const formId = useId();
  const [step, setStep] = useState<CreateStep>('credentials');
  const [pending, setPending] = useState<MobileS3FormSubmission>();
  const [phrase, setPhrase] = useState<string>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  const [gdriveTokens, setGdriveTokens] = useState<GoogleDriveTokens>();
  const [gdrivePhase, setGdrivePhase] = useState<'idle' | 'authorizing' | 'creating'>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const rootIdRef = useRef<string>(undefined);
  const abortRef = useRef<AbortController>(undefined);
  const attachCleanup = useCallback(
    (node: HTMLElement | null) => (node ? () => abortRef.current?.abort() : undefined),
    [],
  );

  if (!mode) {
    const choices = [
      ...(setupService.createLocal
        ? [
            {
              id: 'local',
              to: MOBILE_SETUP_NEW_LOCAL_PATH,
              testId: 'mobile-setup-choice-local',
              icon: <HardDrive size={18} strokeWidth={1.65} />,
              title: localize('mobile.localOnly'),
              subtitle: localize('mobile.localOnlyHint'),
            },
          ]
        : []),
      {
        id: 'google-drive',
        to: MOBILE_SETUP_NEW_GOOGLE_DRIVE_PATH,
        testId: 'mobile-setup-choice-google-drive',
        icon: <Cloud size={18} strokeWidth={1.65} />,
        title: localize('googleDrive.title'),
        subtitle: localize('googleDrive.storageDescription'),
      },
      {
        id: 's3',
        to: MOBILE_SETUP_NEW_S3_PATH,
        testId: 'mobile-setup-choice-s3',
        icon: <Database size={18} strokeWidth={1.65} />,
        title: localize('onboarding.s3Title'),
        subtitle: localize('onboarding.storageS3Description'),
      },
    ];

    return (
      <main className="m-page" data-testid="mobile-setup-new-choice-page">
        <MobileTopBar backTo={MOBILE_SETUP_PATH} title={localize('onboarding.storageTitle')} />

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

  if (mode === 'local' && !setupService.createLocal) {
    return <Navigate replace to={MOBILE_SETUP_NEW_PATH} />;
  }

  const continueToRecovery = async (submission: MobileS3FormSubmission) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const recoveryPhrase = await setupService.prepare(submission.storage);
      setPending(submission);
      setPhrase(recoveryPhrase);
      setStep('recovery');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const completeCreation = async () => {
    if (busy || !pending || !phrase || !acknowledged) return;
    setBusy(true);
    setError(undefined);
    try {
      await setupService.create({ ...pending, recoveryPhrase: phrase });
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  };

  const createGoogleDriveLibrary = async (submission: { readonly name: string }) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let tokens = gdriveTokens;
      if (!tokens) {
        setGdrivePhase('authorizing');
        tokens = await setupService.authorizeGoogleDrive(controller.signal);
        setGdriveTokens(tokens);
      }
      setGdrivePhase('creating');
      rootIdRef.current ??= generateGoogleDriveRootId();
      await setupService.createGoogleDrive({
        name: submission.name,
        rootId: rootIdRef.current,
        tokens,
      });
    } catch (cause) {
      if (!(cause instanceof GoogleOAuthCancelledError)) {
        setError(errorMessage(cause));
      }
      setGdrivePhase('idle');
      setBusy(false);
    }
  };

  return (
    <main ref={attachCleanup} className="m-page has-bottom-bar" data-testid="mobile-setup-new-page">
      <MobileTopBar
        backTo={MOBILE_SETUP_NEW_PATH}
        title={localize(
          mode === 'local'
            ? 'libraryManagement.add'
            : mode === 'google-drive'
              ? 'googleDrive.newTitle'
              : step === 'credentials'
                ? 'mobile.setupNewTitle'
                : 'onboarding.generateTitle',
        )}
        trailing={
          mode === 's3' ? (
            <span className="m-topbar-step">
              {localize(step === 'credentials' ? 'mobile.stepCredentials' : 'mobile.stepRecovery')}
            </span>
          ) : undefined
        }
      />

      {mode === 'local' ? (
        <LocalLibraryForm
          formId={formId}
          busy={busy}
          onSubmit={async (name) => {
            if (busy) return;
            setBusy(true);
            try {
              await setupService.createLocal!(name);
            } catch (cause) {
              setError(errorMessage(cause));
              setBusy(false);
            }
          }}
        />
      ) : mode === 'google-drive' ? (
        <MobileGoogleDriveCreateForm
          formId={formId}
          busy={busy}
          onSubmit={createGoogleDriveLibrary}
        />
      ) : step === 'credentials' ? (
        <section className="m-section m-form-section">
          <MobileS3Form
            sessionToken={!!setupService.createLocal}
            formId={formId}
            busy={busy}
            onSubmit={continueToRecovery}
          />
        </section>
      ) : phrase ? (
        <>
          <section className="m-section">
            <MobileRecoveryPhraseGrid
              phrase={phrase}
              copied={copied}
              onCopy={() => {
                void clipboard.writeText(phrase).then(
                  () => setCopied(true),
                  (cause) => setError(errorMessage(cause)),
                );
              }}
            />
          </section>

          <section className="m-section">
            <div
              className="m-ack-row"
              onClick={(event) => {
                if (busy) return;
                if (event.target instanceof Element && event.target.closest('button')) return;
                setAcknowledged((prev) => !prev);
              }}
            >
              <MobileCheckbox
                checked={acknowledged}
                disabled={busy}
                label={localize('onboarding.backupAcknowledgement')}
                testId="mobile-recovery-ack"
                onChange={setAcknowledged}
              />
              <div className="m-nav-row-body">
                <div className="m-ack-title">{localize('onboarding.backupAcknowledgement')}</div>
              </div>
            </div>
          </section>
        </>
      ) : null}

      {error ? (
        <div className="m-section">
          <div className="m-error-box" role="alert">
            {error}
          </div>
        </div>
      ) : null}

      <div className="m-bottom-bar">
        {step === 'credentials' ? (
          <button
            type="submit"
            form={formId}
            disabled={busy}
            className="m-float-action is-solid is-full"
            data-testid={
              mode === 'google-drive' ? 'mobile-google-drive-connect-submit' : 'mobile-s3-continue'
            }
          >
            {localize(
              mode === 'local'
                ? busy
                  ? 'onboarding.creating'
                  : 'onboarding.createLibrary'
                : mode === 'google-drive'
                  ? gdrivePhase === 'authorizing'
                    ? 'googleDrive.authorizing'
                    : gdrivePhase === 'creating'
                      ? 'googleDrive.creating'
                      : 'googleDrive.connectAndCreate'
                  : busy
                    ? 'onboarding.checking'
                    : 'onboarding.testAndContinue',
            )}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy || !acknowledged}
            className="m-float-action is-solid is-full"
            data-testid="mobile-create-library"
            onClick={() => void completeCreation()}
          >
            {localize(busy ? 'onboarding.creating' : 'onboarding.createLibrary')}
          </button>
        )}
      </div>
    </main>
  );
}
