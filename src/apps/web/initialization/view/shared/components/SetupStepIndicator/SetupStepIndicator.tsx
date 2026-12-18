import { localize } from '@/base/locales/nls';
import { StepIndicator } from '@hamsterbase-modules/ui';

export type SetupStep = 'storage' | 'credentials' | 'recovery';

export interface SetupStepIndicatorProps {
  readonly active: SetupStep;
  readonly includeRecovery?: boolean;
}

/** 展示创建或恢复资料库流程的当前步骤。 */
export function SetupStepIndicator({ active, includeRecovery = true }: SetupStepIndicatorProps) {
  const steps: Array<{ id: SetupStep; label: string }> = [
    { id: 'storage', label: localize('onboarding.storageStep') },
    { id: 'credentials', label: localize('onboarding.credentialsStep') },
    ...(includeRecovery
      ? [{ id: 'recovery' as const, label: localize('onboarding.recoveryStep') }]
      : []),
  ];

  return (
    <StepIndicator steps={steps} activeId={active} aria-label={localize('onboarding.eyebrow')} />
  );
}
