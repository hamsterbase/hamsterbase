import { Cloud, Compass } from 'lucide-react';
import { useService } from '@/base/react/useService';
import { ILibraryNavigationService } from '@/services/library-navigation/common/libraryNavigationService';
import { ConfiguredFooter } from '@/apps/web/initialization/view/pages/Setup/IndexPage/components/ConfiguredFooter/ConfiguredFooter';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { LocaleThemeControls } from '@/initialization/view/shared/components/LocaleThemeControls/LocaleThemeControls';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import {
  DESKTOP_SETUP_NEW_PATH,
  DESKTOP_SETUP_RESTORE_PATH,
} from '@/apps/web/initialization/view/shared/initializationRoutes';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';
import { formatStorageProviderLabel } from '@/core/storageConnection';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import type { useLibraryInitialization } from '@/apps/web/initialization/view/shared/hooks/useLibraryInitialization';
import { LibraryItem } from '@/apps/web/initialization/view/pages/Setup/IndexPage/components/LibraryItem/LibraryItem';

interface LibrarySetupProps {
  readonly library: ReturnType<typeof useLibraryInitialization>;
}

/** 已配置资料库时展示资料库列表、体验入口与管理操作。 */
export function LibrarySetup({ library }: LibrarySetupProps) {
  const navigation = useService(ILibraryNavigationService);
  const navigate = useNavigate();
  const [busyLibraryId, setBusyLibraryId] = useState<string>();
  const [experienceBusy, setExperienceBusy] = useState(false);
  const [localError, setLocalError] = useState<string>();

  const openLibrary = async (targetLibraryId: string) => {
    if (busyLibraryId || experienceBusy) return;
    setBusyLibraryId(targetLibraryId);
    setLocalError(undefined);
    try {
      await navigation.open(targetLibraryId);
    } catch (cause) {
      setLocalError(errorMessage(cause));
      setBusyLibraryId(undefined);
    }
  };

  const enterExperienceMode = async () => {
    if (busyLibraryId || experienceBusy) return;
    setExperienceBusy(true);
    setLocalError(undefined);
    try {
      await library.enterExperience();
    } catch (cause) {
      setLocalError(errorMessage(cause));
      setExperienceBusy(false);
    }
  };

  const interactionsDisabled = Boolean(busyLibraryId || experienceBusy);
  const error = localError ?? library.error;
  const footer = (
    <ConfiguredFooter
      onAddLibrary={() => navigate(DESKTOP_SETUP_NEW_PATH)}
      onRestoreLibrary={() => navigate(DESKTOP_SETUP_RESTORE_PATH)}
    />
  );

  return (
    <SetupPageLayout data-testid={desktopInitializationTestIds.onboarding}>
      <SetupContainer footer={footer} header={<LocaleThemeControls />}>
        <section
          className={libraryManagementStyles.Surface}
          data-testid={desktopInitializationTestIds.onboardingStorage}
        >
          <div className={libraryManagementStyles.Configured}>
            <TitleDescription
              description={localize('libraryManagement.description')}
              title={localize('libraryManagement.title')}
            />
            <div
              className={libraryManagementStyles.List}
              data-testid={desktopInitializationTestIds.libraryConfigList}
              role="list"
            >
              {library.libraries.map(({ libraryId, name, storage }) => (
                <LibraryItem
                  desc={`${formatStorageProviderLabel(storage.kind)} · ${storage.displayName}`}
                  disabled={interactionsDisabled}
                  icon={<Cloud strokeWidth={1.7} />}
                  id={libraryId}
                  key={libraryId}
                  testId={desktopInitializationTestIds.libraryConfigItem}
                  title={name || storage.displayName}
                  onClick={() => void openLibrary(libraryId)}
                />
              ))}
              <LibraryItem
                desc={localize('libraryManagement.demoDescription')}
                disabled={interactionsDisabled}
                icon={<Compass strokeWidth={1.7} />}
                id="demo"
                testId={desktopInitializationTestIds.experienceEnter}
                title={localize('libraryManagement.demoTitle')}
                onClick={() => void enterExperienceMode()}
              />
            </div>
          </div>
          {error ? (
            <div className={libraryManagementStyles.Error} role="alert">
              {error}
            </div>
          ) : null}
        </section>
      </SetupContainer>
    </SetupPageLayout>
  );
}
