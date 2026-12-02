import { localize } from '@/base/locales/nls';
import { StepIndicator } from '@hamsterbase/ui';

export type SetupStep = 'storage' | 'credentials' | 'recovery';

export interface SetupStepIndicatorProps {
  readonly active: SetupStep;
}

/** 展示创建或恢复资料库流程的当前步骤。 */
export function SetupStepIndicator({ active }: SetupStepIndicatorProps) {
  const steps: Array<{ id: SetupStep; label: string }> = [
    { id: 'storage', label: localize('onboarding.storageStep') },
    { id: 'credentials', label: localize('onboarding.credentialsStep') },
    { id: 'recovery', label: localize('onboarding.recoveryStep') },
  ];

  return (
    <StepIndicator steps={steps} activeId={active} aria-label={localize('onboarding.eyebrow')} />
  );
}
