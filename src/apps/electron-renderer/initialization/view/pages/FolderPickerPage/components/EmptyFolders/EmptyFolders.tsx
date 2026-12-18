import { SettingsGroup } from '@hamsterbase-modules/ui';
import { CloudDownload, Plus } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { pickerStyles } from '../../styles/pickerStyles';

/** 还没有最近资料库时展示与 Web 端和移动端一致的双入口卡片。 */
export function EmptyFolders({
  busy,
  onCreate,
  onRestore,
}: {
  readonly busy: boolean;
  readonly onCreate: () => void;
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
        <p className={pickerStyles.EmptySectionLabel}>{localize('libraryManagement.otherWays')}</p>
        <SettingsGroup
          aria-busy={busy || undefined}
          layout="separated"
          items={[
            {
              id: 'restore',
              type: 'label',
              title: localize('libraryManagement.restore'),
              description: localize('folder.restoreDesktopEmptyHint'),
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
