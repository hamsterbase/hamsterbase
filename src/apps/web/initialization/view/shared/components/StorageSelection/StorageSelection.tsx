import { SettingsGroup } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { Cloud, Database } from 'lucide-react';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { utilityStyles } from '@/initialization/view/shared/styles/utilityStyles';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export interface StorageSelectionProps {
  readonly error?: string;
  readonly onSelectGoogleDrive: () => void;
  readonly onSelectS3: () => void;
}

/** 创建与恢复资料库共用的存储类型选择内容。 */
export function StorageSelection({
  error,
  onSelectGoogleDrive,
  onSelectS3,
}: StorageSelectionProps) {
  return (
    <div
      className={onboardingStyles.Content}
      data-testid={desktopInitializationTestIds.onboardingStorage}
    >
      <TitleDescription
        title={localize('onboarding.storageTitle')}
        description={localize('onboarding.storageDescription')}
      />
      <div className="mt-6 flex flex-col gap-2.5 pb-1">
        <SettingsGroup
          data-testid={desktopInitializationTestIds.googleDriveChoice}
          layout="separated"
          items={[
            {
              id: 'google-drive',
              type: 'label',
              title: localize('googleDrive.title'),
              description: localize('googleDrive.storageDescription'),
              icon: <Cloud strokeWidth={1.7} />,
              value: null,
              chevron: true,
              variant: 'strong',
              onClick: onSelectGoogleDrive,
            },
          ]}
        />
        <SettingsGroup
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
      </div>
      {error ? (
        <div className={utilityStyles.ErrorBox} role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
