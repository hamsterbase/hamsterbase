import { SettingsGroup, Spinner } from '@hamsterbase/ui';
import { Cloud, Database, HardDrive } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { createFolderStyles as styles } from '../../styles/createFolderStyles';

export function SyncModeChoice({
  busy,
  onCreateLocal,
  onConfigureGoogleDrive,
  onConfigureS3,
}: {
  readonly busy: boolean;
  readonly onCreateLocal: () => void;
  readonly onConfigureGoogleDrive: () => void;
  readonly onConfigureS3: () => void;
}) {
  return (
    <>
      <TitleDescription title={localize('folder.mode')} description={localize('folder.modeHint')} />
      <SettingsGroup
        aria-busy={busy || undefined}
        className={styles.SyncModeGroup}
        layout="separated"
        items={[
          {
            id: 'local',
            type: 'label',
            title: localize('folder.local'),
            description: localize('folder.localHint'),
            icon: <HardDrive strokeWidth={1.7} />,
            value: busy ? <Spinner aria-hidden className="size-[15px]" strokeWidth={1.8} /> : null,
            chevron: !busy,
            disabled: busy,
            variant: 'strong',
            onClick: onCreateLocal,
          },
          {
            id: 'google-drive',
            type: 'label',
            title: localize('folder.syncGoogleDrive'),
            description: localize('folder.syncGoogleDriveHint'),
            icon: <Cloud strokeWidth={1.7} />,
            value: null,
            chevron: true,
            disabled: busy,
            variant: 'strong',
            onClick: onConfigureGoogleDrive,
          },
          {
            id: 's3',
            type: 'label',
            title: localize('folder.sync'),
            description: localize('folder.syncHint'),
            icon: <Database strokeWidth={1.7} />,
            value: null,
            chevron: true,
            disabled: busy,
            variant: 'strong',
            onClick: onConfigureS3,
          },
        ]}
      />
    </>
  );
}
