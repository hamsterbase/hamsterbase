import { SettingsGroup } from '@hamsterbase-modules/ui';
import { Cloud, Database, FolderOpen } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export function RestoreSourceChoice({
  busy,
  onOpenLocal,
  onSelectGoogleDrive,
  onSelectS3,
}: {
  readonly busy: boolean;
  readonly onOpenLocal: () => void;
  readonly onSelectGoogleDrive: () => void;
  readonly onSelectS3: () => void;
}) {
  return (
    <>
      <TitleDescription
        title={localize('folder.restoreChoiceTitle')}
        description={localize('folder.restoreChoiceDescription')}
      />
      <div className="mt-6 flex flex-col gap-2.5 pb-1">
        <SettingsGroup
          aria-busy={busy || undefined}
          layout="separated"
          items={[
            {
              id: 'local',
              type: 'label',
              title: localize('folder.open'),
              description: localize('folder.openHint'),
              icon: <FolderOpen strokeWidth={1.7} />,
              value: null,
              chevron: true,
              disabled: busy,
              variant: 'strong',
              onClick: onOpenLocal,
            },
          ]}
        />
        <SettingsGroup
          aria-busy={busy || undefined}
          data-testid={desktopInitializationTestIds.googleDriveChoice}
          layout="separated"
          items={[
            {
              id: 'google-drive',
              type: 'label',
              title: localize('googleDrive.title'),
              description: localize('googleDrive.restoreDescription'),
              icon: <Cloud strokeWidth={1.7} />,
              value: null,
              chevron: true,
              disabled: busy,
              variant: 'strong',
              onClick: onSelectGoogleDrive,
            },
          ]}
        />
        <SettingsGroup
          aria-busy={busy || undefined}
          data-testid={desktopInitializationTestIds.s3Choice}
          layout="separated"
          items={[
            {
              id: 's3',
              type: 'label',
              title: localize('onboarding.s3Title'),
              description: localize('mobile.restoreFromS3Hint'),
              icon: <Database strokeWidth={1.7} />,
              value: null,
              chevron: true,
              disabled: busy,
              variant: 'strong',
              onClick: onSelectS3,
            },
          ]}
        />
      </div>
    </>
  );
}
