import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IFolderSelectionService } from '@/apps/electron-renderer/services/folder-selection/folderSelectionService';
import { LocaleThemeControls } from '@/initialization/view/shared/components/LocaleThemeControls/LocaleThemeControls';
import { SetupContainer } from '@/initialization/view/shared/components/SetupContainer/SetupContainer';
import { SetupPageLayout } from '@/initialization/view/shared/components/SetupPageLayout/SetupPageLayout';
import { TitleDescription } from '@/initialization/view/shared/components/TitleDescription/TitleDescription';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';
import type { FolderOperation } from '../../shared/hooks/useFolderOperation';
import { EmptyFolders } from './components/EmptyFolders/EmptyFolders';
import { PickerFooter } from './components/PickerFooter/PickerFooter';
import { RecentFolders } from './components/RecentFolders/RecentFolders';

/** 选择资料库：与 Web 资料库管理同一套卡片、列表和底栏；没有最近资料库时显示空态。 */
export function FolderPickerPage({
  onCreate,
  onRestore,
  operation,
}: {
  onCreate: () => void;
  onRestore: () => void;
  operation: FolderOperation;
}) {
  const selection = useService(IFolderSelectionService);
  useWatchEvent(selection.onDidChange);
  const { run, busy } = operation;
  const openExisting = () => void run(() => selection.pickExisting());
  const configured = selection.recent.length > 0;
  return (
    <SetupPageLayout>
      <SetupContainer
        header={<LocaleThemeControls />}
        footer={
          configured ? (
            <PickerFooter
              busy={busy}
              onCreate={onCreate}
              onOpen={openExisting}
              onRestore={onRestore}
            />
          ) : undefined
        }
      >
        <section className={libraryManagementStyles.Surface}>
          {configured ? (
            <div className={libraryManagementStyles.Configured}>
              <TitleDescription
                title={localize('libraryManagement.title')}
                description={localize('folder.pickerDescription')}
              />
              <RecentFolders run={run} busy={busy} />
            </div>
          ) : (
            <EmptyFolders
              busy={busy}
              onCreate={onCreate}
              onOpen={openExisting}
              onRestore={onRestore}
            />
          )}
        </section>
      </SetupContainer>
    </SetupPageLayout>
  );
}
