import { Button } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { SetupStepIndicator } from '@/apps/web/initialization/view/shared/components/SetupStepIndicator/SetupStepIndicator';
import { StorageSelection } from '@/apps/web/initialization/view/shared/components/StorageSelection/StorageSelection';
import {
  DESKTOP_SETUP_PATH,
  DESKTOP_SETUP_RESTORE_GOOGLE_DRIVE_PATH,
  DESKTOP_SETUP_RESTORE_S3_PATH,
} from '@/apps/web/initialization/view/shared/initializationRoutes';
import { onboardingStyles } from '@/initialization/view/shared/styles/onboardingStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { useNavigate } from 'react-router';

/** 恢复资料库的存储类型选择页。 */
export function IndexPage() {
  const navigate = useNavigate();

  return (
    <SetupPageLayout data-testid={desktopInitializationTestIds.onboarding}>
      <SetupContainer
        footer={
          <div className={onboardingStyles.Footer}>
            <Button variant="link" onClick={() => navigate(DESKTOP_SETUP_PATH)}>
              {localize('common.back')}
            </Button>
          </div>
        }
        header={
          <div className={onboardingStyles.PageHeader}>
            <SetupStepIndicator active="storage" />
          </div>
        }
      >
        <StorageSelection
          onSelectGoogleDrive={() => navigate(DESKTOP_SETUP_RESTORE_GOOGLE_DRIVE_PATH)}
          onSelectS3={() => navigate(DESKTOP_SETUP_RESTORE_S3_PATH)}
        />
      </SetupContainer>
    </SetupPageLayout>
  );
}
