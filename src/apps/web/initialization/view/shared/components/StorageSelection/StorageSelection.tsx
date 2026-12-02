import { SettingsGroup } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { Database } from 'lucide-react';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export interface StorageSelectionProps {
  readonly error?: string;
  readonly onSelectS3: () => void;
}

/** 创建与恢复资料库共用的存储类型选择内容。 */
export function StorageSelection({ error, onSelectS3 }: StorageSelectionProps) {
  return (
    <div
      className={onboardingStyles.Content}
      data-testid={desktopInitializationTestIds.onboardingStorage}
    >
      <TitleDescription
        title={localize('onboarding.storageTitle')}
        description={localize('onboarding.storageDescription')}
      />
      <SettingsGroup
        className={onboardingStyles.ActionGroup}
        data-testid={desktopInitializationTestIds.s3Choice}
        layout="separated"
        items={[
          {
            id: 's3',
            type: 'label',
            title: localize('onboarding.s3Title'),
            description: localize('onboarding.storageS3Description'),
            icon: <Database strokeWidth={1.7} />,
            value: null,
            chevron: true,
            variant: 'strong',
            onClick: onSelectS3,
          },
        ]}
      />
      {error ? (
        <div className={utilityStyles.ErrorBox} role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
