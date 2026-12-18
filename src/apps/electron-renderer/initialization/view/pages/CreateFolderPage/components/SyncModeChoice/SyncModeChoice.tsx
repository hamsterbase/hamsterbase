import { SettingsGroup } from '@hamsterbase-modules/ui';
import { Cloud, Database, HardDrive } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';
import { createFolderStyles as styles } from '../../styles/createFolderStyles';

export function SyncModeChoice({
  busy,
  onSelectLocal,
  onSelectGoogleDrive,
  onSelectS3,
}: {
  readonly busy: boolean;
  readonly onSelectLocal: () => void;
  readonly onSelectGoogleDrive: () => void;
  readonly onSelectS3: () => void;
}) {
  return (
    <>
      <TitleDescription title={localize('folder.mode')} description={localize('folder.modeHint')} />
      <div className={styles.ChoiceStack}>
        <SettingsGroup
          aria-busy={busy || undefined}
          layout="separated"
          items={[
            {
              id: 'local',
              type: 'label',
              title: localize('folder.local'),
              description: localize('folder.localHint'),
              icon: <HardDrive strokeWidth={1.7} />,
              value: null,
              chevron: true,
              disabled: busy,
              variant: 'strong',
              onClick: onSelectLocal,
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
              description: localize('folder.syncGoogleDriveHint'),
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
              description: localize('folder.syncHint'),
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
