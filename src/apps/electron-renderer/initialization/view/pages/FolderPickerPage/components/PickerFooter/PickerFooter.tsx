import { Button } from '@hamsterbase/ui';
import { FolderOpen, Plus } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';
import { pickerStyles } from '../../styles/pickerStyles';

/** 资料库列表底栏：左侧从 S3 恢复，右侧打开已有文件夹和新建。 */
export function PickerFooter({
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
    <div className={libraryManagementStyles.Actions}>
      <Button disabled={busy} size="lg" variant="link" onClick={onRestore}>
        {localize('folder.restore')}
      </Button>
      <div className={pickerStyles.FooterActions}>
        <Button
          disabled={busy}
          size="lg"
          title={localize('folder.openHint')}
          variant="secondary"
          onClick={onOpen}
        >
          <FolderOpen aria-hidden size={14} strokeWidth={1.8} />
          {localize('folder.open')}
        </Button>
        <Button disabled={busy} size="lg" onClick={onCreate}>
          <Plus aria-hidden size={14} strokeWidth={1.8} />
          {localize('folder.new')}
        </Button>
      </div>
    </div>
  );
}
