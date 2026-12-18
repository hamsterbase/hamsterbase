import { Button } from '@hamsterbase-modules/ui';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router';
import { localize } from '@/base/locales/nls';
import type { SetupStep } from '@/apps/web/initialization/view/shared/components/SetupStepIndicator/SetupStepIndicator';
import { DESKTOP_SETUP_NEW_PATH } from '@/apps/web/initialization/view/shared/initializationRoutes';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export function CreateFooter({
  acknowledged,
  busy,
  formId,
  phrase,
  step,
  onComplete,
}: {
  readonly acknowledged: boolean;
  readonly busy: boolean;
  readonly formId: string;
  readonly phrase?: string;
  readonly step: Exclude<SetupStep, 'storage'>;
  readonly onComplete: () => void;
}) {
  const navigate = useNavigate();
  if (step === 'credentials') {
    return (
      <div className={onboardingStyles.Footer}>
        <Button variant="link" onClick={() => navigate(DESKTOP_SETUP_NEW_PATH)}>
          {localize('common.back')}
        </Button>
        <div className={onboardingStyles.FooterActions}>
          <Button
            data-testid={desktopInitializationTestIds.s3Continue}
            loading={busy}
            icon={<KeyRound aria-hidden size={15} strokeWidth={1.8} />}
            form={formId}
            size="lg"
            type="submit"
          >
            {localize(busy ? 'onboarding.checking' : 'onboarding.testAndContinue')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={onboardingStyles.Footer}>
      <div className={onboardingStyles.FooterActions}>
        <Button
          disabled={!acknowledged || !phrase}
          loading={busy}
          icon={<ShieldCheck size={15} strokeWidth={1.8} />}
          data-testid={desktopInitializationTestIds.createLibrarySubmit}
          size="lg"
          onClick={onComplete}
        >
          {localize('onboarding.createLibrary')}
        </Button>
      </div>
    </div>
  );
}
