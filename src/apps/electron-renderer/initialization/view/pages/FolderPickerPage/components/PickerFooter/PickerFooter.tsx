import { Button } from '@hamsterbase-modules/ui';
import { Plus } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';

/** 资料库列表底栏：与 Web 端保持一致，左侧恢复已有资料库，右侧新建资料库。 */
export function PickerFooter({
  busy,
  onCreate,
  onRestore,
}: {
  readonly busy: boolean;
  readonly onCreate: () => void;
  readonly onRestore: () => void;
}) {
  return (
    <div className={libraryManagementStyles.Actions}>
      <Button disabled={busy} size="lg" variant="link" onClick={onRestore}>
        {localize('libraryManagement.restore')}
      </Button>
      <Button disabled={busy} size="lg" onClick={onCreate}>
        <Plus aria-hidden size={14} strokeWidth={1.8} />
        {localize('folder.new')}
      </Button>
    </div>
  );
}
