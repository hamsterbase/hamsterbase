import { SettingsGroup } from '@hamsterbase/ui';
import { CloudDownload, FolderOpen, Plus } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { pickerStyles } from '../../styles/pickerStyles';

/** 还没有最近资料库时展示与选库、向导同一视觉轴线的 Linear 风格入口卡片。 */
export function EmptyFolders({
  busy,
  onCreate,
  onOpen,
  onRestore,
}: {
  readonly busy: boolean;
  readonly onCreate: () => void;
  readonly onOpen: () => void;
  readonly onRestore: () => void;
}) {
  return (
    <div className={pickerStyles.EmptyContainer}>
      <TitleDescription
        title={localize('libraryManagement.emptyTitle')}
        description={localize('folder.emptyDescription')}
      />
      <SettingsGroup
        aria-busy={busy || undefined}
        className={pickerStyles.EmptyPrimaryGroup}
        layout="separated"
        items={[
          {
            id: 'create',
            type: 'label',
            title: localize('folder.new'),
            description: localize('folder.newEmptyHint'),
            icon: <Plus strokeWidth={1.8} />,
            value: null,
            chevron: true,
            disabled: busy,
            variant: 'strong',
            onClick: onCreate,
          },
        ]}
      />
      <div className={pickerStyles.EmptySecondarySection}>
        <p className={pickerStyles.EmptySectionLabel}>{localize('folder.existingGroup')}</p>
        <SettingsGroup
          aria-busy={busy || undefined}
          layout="card"
          items={[
            {
              id: 'open',
              type: 'label',
              title: localize('folder.open'),
              description: localize('folder.openHint'),
              icon: <FolderOpen strokeWidth={1.7} />,
              value: null,
              chevron: true,
              disabled: busy,
              variant: 'strong',
              onClick: onOpen,
            },
            {
              id: 'restore',
              type: 'label',
              title: localize('folder.restore'),
              description: localize('folder.restoreEmptyHint'),
              icon: <CloudDownload strokeWidth={1.7} />,
              value: null,
              chevron: true,
              disabled: busy,
              variant: 'strong',
              onClick: onRestore,
            },
          ]}
        />
      </div>
    </div>
  );
}
