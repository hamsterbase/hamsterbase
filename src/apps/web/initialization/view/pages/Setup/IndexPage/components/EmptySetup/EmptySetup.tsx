import { Divider, SettingsGroup, Spinner } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { CloudDownload, Compass, Plus } from 'lucide-react';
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
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import type { useLibraryInitialization } from '@/apps/web/initialization/view/shared/hooks/useLibraryInitialization';

interface EmptySetupProps {
  readonly library: ReturnType<typeof useLibraryInitialization>;
}

/** 尚未配置资料库时展示与桌面端一致的左对齐入口卡片。 */
export function EmptySetup({ library }: EmptySetupProps) {
  const navigate = useNavigate();
  const [experienceBusy, setExperienceBusy] = useState(false);
  const [localError, setLocalError] = useState<string>();

  const enterExperienceMode = async () => {
    if (experienceBusy) return;
    setExperienceBusy(true);
    setLocalError(undefined);
    try {
      await library.enterExperience();
    } catch (cause) {
      setLocalError(errorMessage(cause));
      setExperienceBusy(false);
    }
  };

  const error = localError ?? library.error;

  return (
    <SetupPageLayout data-testid={desktopInitializationTestIds.onboarding}>
      <SetupContainer header={<LocaleThemeControls />}>
        <section
          className={libraryManagementStyles.Surface}
          data-testid={desktopInitializationTestIds.onboardingStorage}
        >
          {library.loading ? (
            <div className={libraryManagementStyles.Loading}>
              <Spinner className="size-[18px]" strokeWidth={1.7} />
              {localize('common.loading')}
            </div>
          ) : (
            <div className={libraryManagementStyles.EmptyContainer}>
              <TitleDescription
                title={localize('libraryManagement.emptyTitle')}
                description={localize('libraryManagement.emptyDescription')}
              />
              <SettingsGroup
                aria-busy={experienceBusy || undefined}
                className={libraryManagementStyles.EmptyPrimaryGroup}
                data-testid={desktopInitializationTestIds.libraryAdd}
                layout="separated"
                items={[
                  {
                    id: 'create',
                    type: 'label',
                    title: localize('libraryManagement.add'),
                    description: localize('onboarding.storageS3Description'),
                    icon: <Plus strokeWidth={1.8} />,
                    value: null,
                    chevron: true,
                    disabled: experienceBusy,
                    variant: 'strong',
                    onClick: () => navigate(DESKTOP_SETUP_NEW_PATH),
                  },
                ]}
              />
              <div className={libraryManagementStyles.EmptySecondarySection}>
                <p className={libraryManagementStyles.EmptySectionLabel}>
                  {localize('libraryManagement.otherWays')}
                </p>
                <div className={libraryManagementStyles.EmptySecondaryCard}>
                  <div className={libraryManagementStyles.EmptySecondaryRowWrap}>
                    <SettingsGroup
                      className={libraryManagementStyles.EmptySecondaryRowFirst}
                      data-testid={desktopInitializationTestIds.restoreLibraryLink}
                      layout="separated"
                      items={[
                        {
                          id: 'restore',
                          type: 'label',
                          title: localize('libraryManagement.restore'),
                          description: localize('folder.restoreEmptyHint'),
                          icon: <CloudDownload strokeWidth={1.7} />,
                          value: null,
                          chevron: true,
                          disabled: experienceBusy,
                          variant: 'strong',
                          onClick: () => navigate(DESKTOP_SETUP_RESTORE_PATH),
                        },
                      ]}
                    />
                    <Divider edge="bottom" inset={16} tone="subtle" />
                  </div>
                  <SettingsGroup
                    aria-busy={experienceBusy || undefined}
                    className={libraryManagementStyles.EmptySecondaryRowLast}
                    data-testid={desktopInitializationTestIds.experienceEnter}
                    layout="separated"
                    items={[
                      {
                        id: 'experience',
                        type: 'label',
                        title: experienceBusy
                          ? localize('experience.entering')
                          : localize('experience.enter'),
                        description: localize('libraryManagement.demoDescription'),
                        icon: <Compass strokeWidth={1.7} />,
                        value: experienceBusy ? (
                          <Spinner aria-hidden className="size-[15px]" strokeWidth={1.8} />
                        ) : null,
                        chevron: !experienceBusy,
                        disabled: experienceBusy,
                        variant: 'strong',
                        onClick: () => void enterExperienceMode(),
                      },
                    ]}
                  />
                </div>
              </div>
            </div>
          )}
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
