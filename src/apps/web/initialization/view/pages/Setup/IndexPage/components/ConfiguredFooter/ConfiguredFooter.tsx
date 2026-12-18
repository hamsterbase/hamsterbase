import { Button } from '@hamsterbase-modules/ui';
import { Plus } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { libraryManagementStyles } from '@/initialization/view/shared/styles/libraryManagementStyles';
import { desktopInitializationTestIds } from '@/initialization/view/shared/initializationTestIds';

export function ConfiguredFooter({
  onAddLibrary,
  onRestoreLibrary,
}: {
  readonly onAddLibrary: () => void;
  readonly onRestoreLibrary: () => void;
}) {
  return (
    <div className={libraryManagementStyles.Actions}>
      <Button
        data-testid={desktopInitializationTestIds.restoreLibraryLink}
        size="lg"
        variant="link"
        onClick={onRestoreLibrary}
      >
        {localize('libraryManagement.restore')}
      </Button>
      <Button
        data-testid={desktopInitializationTestIds.libraryAdd}
        size="lg"
        onClick={onAddLibrary}
      >
        <Plus aria-hidden="true" size={14} strokeWidth={1.8} />
        {localize('libraryManagement.add')}
      </Button>
    </div>
  );
}
