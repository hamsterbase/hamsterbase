import { RecoveryPhraseCard } from '@/base/react/RecoveryPhraseCard/RecoveryPhraseCard';
import { localize } from '@/base/locales/nls';
import {
  S3Fields,
  type S3FormSubmission,
} from '@/initialization/view/shared/components/S3Fields/S3Fields';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { titleDescriptionStyles } from '@/initialization/view/shared/components/TitleDescription/styles/titleDescriptionStyles';
import type { SetupStep } from '@/apps/web/initialization/view/shared/components/SetupStepIndicator/SetupStepIndicator';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export interface CreateFlowProps {
  readonly acknowledged: boolean;
  readonly busy: boolean;
  readonly copied: boolean;
  readonly error?: string;
  readonly formId: string;
  readonly phrase?: string;
  readonly step: Exclude<SetupStep, 'storage'>;
  readonly onAcknowledgedChange: (checked: boolean) => void;
  readonly onCopy: () => void;
  readonly onDownload: () => void;
  readonly onSubmit: (submission: S3FormSubmission) => Promise<void>;
}

/** S3Page 中创建资料库的凭据与恢复短语内容。 */
export function CreateFlow({
  acknowledged,
  busy,
  copied,
  error,
  formId,
  phrase,
  step,
  onAcknowledgedChange,
  onCopy,
  onDownload,
  onSubmit,
}: CreateFlowProps) {
  if (step === 'credentials') {
    return (
      <div
        className={onboardingStyles.Content}
        data-testid={desktopInitializationTestIds.onboardingCredentials}
      >
        <h1 className={titleDescriptionStyles.Title}>{localize('onboarding.s3Title')}</h1>
        <S3Fields formId={formId} busy={busy} onSubmit={onSubmit} />
        {error ? (
          <div className={utilityStyles.ErrorBox} role="alert">
            {error}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={onboardingStyles.Content}
      data-testid={desktopInitializationTestIds.onboardingRecovery}
    >
      <TitleDescription
        title={localize('onboarding.generateTitle')}
        description={localize('onboarding.generateDescription')}
      />
      <RecoveryPhraseCard
        {...{ phrase, busy, copied, acknowledged, onCopy, onDownload, onAcknowledgedChange }}
        ackLabel={localize('onboarding.backupAcknowledgement')}
        hint={localize('onboarding.lossWarning')}
        wordsTestId={desktopInitializationTestIds.recoveryWords}
        ackTestId={desktopInitializationTestIds.recoveryAcknowledgement}
      />
      {error ? (
        <div className={utilityStyles.ErrorBox} role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
