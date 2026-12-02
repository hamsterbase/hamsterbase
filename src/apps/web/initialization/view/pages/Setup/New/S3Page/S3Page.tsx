import { useService } from '@/base/react/useService';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import { errorMessage } from '@/base/utils/error';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import {
  SetupStepIndicator,
  type SetupStep,
} from '@/apps/web/initialization/view/shared/components/SetupStepIndicator/SetupStepIndicator';
import type { S3FormSubmission } from '@/initialization/view/shared/components/S3Fields/S3Fields';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { useLibraryInitialization } from '@/apps/web/initialization/view/shared/hooks/useLibraryInitialization';
import { useId, useState } from 'react';
import { CreateFlow } from '@/apps/web/initialization/view/pages/Setup/New/S3Page/components/CreateFlow/CreateFlow';
import { CreateFooter } from '@/apps/web/initialization/view/pages/Setup/New/S3Page/components/CreateFooter/CreateFooter';

type CreateStep = Exclude<SetupStep, 'storage'>;

/** 使用 S3 创建资料库的凭据与恢复短语页面。 */
export function S3Page() {
  const clipboard = useService(IClipboardService);
  const library = useLibraryInitialization();
  const formId = useId();
  const [step, setStep] = useState<CreateStep>('credentials');
  const [phrase, setPhrase] = useState<string>();
  // 生成短语时的存储与名称；确认后才用它们创建 Library。
  const [pending, setPending] = useState<S3FormSubmission>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [copied, setCopied] = useState(false);
  const [operationBusy, setOperationBusy] = useState(false);
  const [localError, setLocalError] = useState<string>();
  const error = localError ?? library.error;

  const continueToRecovery = async (submission: S3FormSubmission) => {
    if (operationBusy) return;
    setLocalError(undefined);

    try {
      setOperationBusy(true);
      const recoveryPhrase = await library.prepare(submission.storage);
      setPending(submission);
      setPhrase(recoveryPhrase);
      setStep('recovery');
    } catch (cause) {
      setLocalError(errorMessage(cause));
    } finally {
      setOperationBusy(false);
    }
  };

  const completeCreation = async () => {
    if (operationBusy || !pending || !phrase) return;
    setLocalError(undefined);
    try {
      setOperationBusy(true);
      // 失败时停留在恢复短语页，重试沿用同一短语，用户的备份保持有效。
      await library.create({ ...pending, recoveryPhrase: phrase });
    } catch (cause) {
      setLocalError(errorMessage(cause));
      setOperationBusy(false);
      return;
    }
  };

  const footer = (
    <CreateFooter
      acknowledged={acknowledged}
      busy={operationBusy}
      formId={formId}
      phrase={phrase}
      step={step}
      onComplete={() => void completeCreation()}
    />
  );

  return (
    <SetupPageLayout data-testid={desktopInitializationTestIds.onboarding}>
      <SetupContainer
        footer={footer}
        header={
          <div className={onboardingStyles.PageHeader}>
            <SetupStepIndicator active={step} />
          </div>
        }
      >
        <CreateFlow
          acknowledged={acknowledged}
          busy={operationBusy}
          copied={copied}
          error={error}
          formId={formId}
          phrase={phrase}
          step={step}
          onAcknowledgedChange={setAcknowledged}
          onCopy={() => {
            if (phrase)
              void clipboard.writeText(phrase).then(
                () => setCopied(true),
                (cause) => setLocalError(errorMessage(cause)),
              );
          }}
          onDownload={() => {
            if (phrase) library.downloadRecoveryFile(phrase);
          }}
          onSubmit={continueToRecovery}
        />
      </SetupContainer>
    </SetupPageLayout>
  );
}
