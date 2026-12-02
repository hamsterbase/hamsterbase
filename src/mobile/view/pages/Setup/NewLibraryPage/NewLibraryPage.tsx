import { useId, useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@/base/utils/error';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { MOBILE_SETUP_PATH } from '@/mobile/services/routes/mobileRoutes';
import { IMobileSetupService } from '@/mobile/services/setup/mobileSetupService';
import type { MobileS3FormSubmission } from '@/mobile/services/setup/mobileS3FormSchema';
import { MobileCheckbox } from '@/mobile/view/shared/components/MobileCheckbox/MobileCheckbox';
import { MobileRecoveryPhraseGrid } from '@/mobile/view/shared/components/MobileRecoveryPhraseGrid/MobileRecoveryPhraseGrid';
import { MobileS3Form } from '@/mobile/view/shared/components/MobileS3Form/MobileS3Form';
import { MobileTopBar } from '@/mobile/view/shared/components/MobileTopBar/MobileTopBar';

import { MobileSegmented } from '@/mobile/view/shared/components/MobileSegmented/MobileSegmented';
import { LocalLibraryForm } from './LocalLibraryForm/LocalLibraryForm';

type CreateStep = 'credentials' | 'recovery';

/** 移动端新建 S3 资料库流程：凭据验证 -> 备份 12 词恢复短语 -> 创建。 */
export function NewLibraryPage() {
  const setupService = useService(IMobileSetupService);
  const clipboard = useService(IClipboardService);
  const formId = useId();
  const [mode, setMode] = useState<'local' | 's3'>(setupService.createLocal ? 'local' : 's3');
  const [step, setStep] = useState<CreateStep>('credentials');
  const [pending, setPending] = useState<MobileS3FormSubmission>();
  const [phrase, setPhrase] = useState<string>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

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

  return (
    <main className="m-page has-bottom-bar" data-testid="mobile-setup-new-page">
      <MobileTopBar backTo={MOBILE_SETUP_PATH} />

      <div className="m-hero">
        {mode === 's3' && (
          <div className="m-step-label">
            {localize(step === 'credentials' ? 'mobile.stepCredentials' : 'mobile.stepRecovery')}
          </div>
        )}
        <h1 className="m-hero-title">
          {localize(
            mode === 'local'
              ? 'libraryManagement.add'
              : step === 'credentials'
                ? 'mobile.setupNewTitle'
                : 'onboarding.generateTitle',
          )}
        </h1>
      </div>

      {setupService.createLocal && step === 'credentials' && (
        <section className="m-section">
          <MobileSegmented
            label={localize('folder.stepMode')}
            value={mode}
            options={[
              { value: 'local', label: localize('mobile.localOnly'), disabled: busy },
              { value: 's3', label: localize('mobile.localAndS3'), disabled: busy },
            ]}
            onChange={(next) => {
              setMode(next);
              setError(undefined);
            }}
          />
        </section>
      )}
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
            data-testid="mobile-s3-continue"
          >
            {localize(
              mode === 'local'
                ? busy
                  ? 'onboarding.creating'
                  : 'onboarding.createLibrary'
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
