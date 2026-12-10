import { Button, Textarea } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { SetupStepIndicator } from '@/apps/web/initialization/view/shared/components/SetupStepIndicator/SetupStepIndicator';
import {
  S3Fields,
  type S3FieldValues,
  type S3FormSubmission,
} from '@/initialization/view/shared/components/S3Fields/S3Fields';
import { S3PairReceiveButton } from '@/initialization/view/shared/components/S3PairReceiveButton/S3PairReceiveButton';
import { DESKTOP_SETUP_RESTORE_PATH } from '@/apps/web/initialization/view/shared/initializationRoutes';
import { setupStyles } from '@/initialization/view/shared/styles/setupStyles';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import type { LibraryConnection } from '@/core/libraryConnectionQr';
import { parseRecoveryPhrase } from '@/core/recoveryPhrase';
import { useLibraryInitialization } from '@/apps/web/initialization/view/shared/hooks/useLibraryInitialization';
import { ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';

/** 使用 S3 恢复资料库的凭据与恢复短语页面。 */
export function S3Page() {
  const library = useLibraryInitialization();
  const navigate = useNavigate();
  const formId = useId();
  const [restorePhrase, setRestorePhrase] = useState('');
  const [phraseError, setPhraseError] = useState<string>();
  const [operationBusy, setOperationBusy] = useState(false);
  const [localError, setLocalError] = useState<string>();
  const [paired, setPaired] = useState<{
    readonly revision: number;
    readonly values: S3FieldValues;
  }>();
  const error = localError ?? library.error;

  const applyPairedConnection = ({ name, config, recoveryPhrase }: LibraryConnection) => {
    setPaired((previous) => ({
      revision: (previous?.revision ?? 0) + 1,
      values: { ...config, name, prefix: config.prefix ?? '' },
    }));
    setRestorePhrase(recoveryPhrase);
    setPhraseError(undefined);
    setLocalError(undefined);
  };

  const restoreLibrary = async (submission: S3FormSubmission) => {
    if (operationBusy) return;
    setLocalError(undefined);
    setPhraseError(undefined);

    try {
      const recoveryPhrase = parseRecoveryPhrase(restorePhrase);
      if (!recoveryPhrase) {
        setPhraseError(localize('restore.invalidPhrase'));
        return;
      }

      setOperationBusy(true);
      await library.restore({
        ...submission,
        recoveryPhrase,
        viaPair: Boolean(paired),
      });
    } catch (cause) {
      setLocalError(errorMessage(cause));
    } finally {
      setOperationBusy(false);
    }
  };

  return (
    <SetupPageLayout data-testid={desktopInitializationTestIds.onboarding}>
      <SetupContainer
        className={setupStyles.RestoreContainer}
        footer={
          <div className={onboardingStyles.Footer}>
            <Button variant="link" onClick={() => navigate(DESKTOP_SETUP_RESTORE_PATH)}>
              {localize('common.back')}
            </Button>
            <div className={onboardingStyles.FooterActions}>
              <Button
                data-testid={desktopInitializationTestIds.restoreSubmit}
                loading={operationBusy}
                icon={<ShieldCheck size={15} strokeWidth={1.8} />}
                form={formId}
                size="lg"
                type="submit"
              >
                {operationBusy ? localize('restore.restoring') : localize('restore.submit')}
              </Button>
            </div>
          </div>
        }
        header={
          <div className={onboardingStyles.PageHeader}>
            <SetupStepIndicator active="credentials" />
          </div>
        }
      >
        <div
          className={onboardingStyles.Content}
          data-testid={desktopInitializationTestIds.restore}
        >
          <TitleDescription
            title={localize('restore.title')}
            description={localize('restore.description')}
          />
          <S3PairReceiveButton
            busy={operationBusy}
            importedName={paired?.values.name}
            onRead={applyPairedConnection}
          />
          <S3Fields
            key={paired?.revision}
            initialValues={paired?.values}
            formId={formId}
            busy={operationBusy}
            onSubmit={restoreLibrary}
          />
          <label className={onboardingStyles.PhraseField}>
            <span className={onboardingStyles.PhraseLabel}>{localize('restore.phraseLabel')}</span>
            <Textarea
              aria-invalid={phraseError ? true : undefined}
              rows={2}
              autoCapitalize="none"
              autoCorrect="off"
              className={onboardingStyles.PhraseArea}
              data-testid={desktopInitializationTestIds.restorePhrase}
              disabled={operationBusy}
              form={formId}
              placeholder={localize('restore.phrasePlaceholder')}
              spellCheck={false}
              value={restorePhrase}
              onChange={(event) => {
                setRestorePhrase(event.target.value);
                if (phraseError) setPhraseError(undefined);
              }}
            />
            {phraseError ? (
              <p className={onboardingStyles.PhraseError} role="alert">
                {phraseError}
              </p>
            ) : null}
          </label>
          {error ? (
            <div className={utilityStyles.ErrorBox} role="alert">
              <strong>{localize('restore.errorTitle')}</strong>
              <br />
              {error}
            </div>
          ) : null}
        </div>
      </SetupContainer>
    </SetupPageLayout>
  );
}
