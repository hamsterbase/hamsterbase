import { Button, SettingsGroup } from '@hamsterbase/ui';
import { CircleAlert, Cloud, Database, HardDrive } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { cx } from '@/base/styles/cx';
import type { RecentFolder } from '@/core/folderLibrary';
import { formatStorageProviderLabel } from '@/core/storageConnection';
import { IRecentFolderActions } from '@/apps/electron-renderer/services/folder-selection/folderSelectionService';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';
import { pickerStyles } from '../../styles/pickerStyles';

/** 一个最近资料库：正常时直接使用 SettingsGroup 行点击打开；不可用时在行末提供移除按钮并在底部展示诊断信息。 */
export function RecentFolderItem({
  entry,
  busy,
  run,
}: {
  readonly entry: RecentFolder;
  readonly busy: boolean;
  readonly run: (operation: () => Promise<unknown>) => Promise<void>;
}) {
  const actions = useService(IRecentFolderActions);
  const provider = entry.syncProvider ?? (entry.synced ? 's3' : undefined);
  const storage = provider ? formatStorageProviderLabel(provider) : localize('folder.local');
  const StorageIcon =
    provider === 'google-drive' ? Cloud : provider === 's3' ? Database : HardDrive;
  if (entry.error) {
    return (
      <div className={pickerStyles.UnavailableItem} role="listitem">
        <div className={pickerStyles.UnavailableHeader} title={entry.folder}>
          <div className={pickerStyles.UnavailableIdentity}>
            <span aria-hidden className={pickerStyles.UnavailableIconFrame}>
              <StorageIcon size={16} strokeWidth={1.7} />
            </span>
            <span className={pickerStyles.UnavailableCopy}>
              <span className={cx(libraryManagementStyles.ItemName, pickerStyles.UnavailableName)}>
                {entry.name}
              </span>
              <span
                className={cx(
                  libraryManagementStyles.ItemDescription,
                  pickerStyles.UnavailableDescription,
                )}
              >
                {storage} · {entry.folder}
              </span>
            </span>
          </div>
          <Button
            className={pickerStyles.ErrorAction}
            disabled={busy}
            size="md"
            variant="secondary"
            onClick={() => void run(() => actions.forget(entry.folder))}
          >
            {localize('folder.forget')}
          </Button>
        </div>
        <div className={pickerStyles.ErrorBar}>
          <CircleAlert aria-hidden className={pickerStyles.ErrorIcon} size={13} strokeWidth={1.8} />
          <span className={pickerStyles.ErrorText} role="status">
            {entry.error}
          </span>
        </div>
      </div>
    );
  }
  return (
    <SettingsGroup
      data-library-row
      layout="separated"
      role="listitem"
      title={undefined}
      items={[
        {
          id: entry.folder,
          type: 'label',
          title: entry.name,
          description: (
            <span className={pickerStyles.RecentDescription} title={entry.folder}>
              {storage} · {entry.folder}
            </span>
          ),
          icon: <StorageIcon strokeWidth={1.7} />,
          value: null,
          chevron: true,
          disabled: busy,
          variant: 'strong',
          onClick: () => void run(() => actions.open(entry.folder)),
        },
      ]}
    />
  );
}
