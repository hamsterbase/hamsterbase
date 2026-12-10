import { useService } from '@/base/react/useService';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { openDesktopLegacyFolderImportDialog } from './openDesktopLegacyFolderImportDialog';

export function useDesktopLegacyFolderImportDialog(): () => void {
  const instantiationService = useService(IInstantiationService);
  return () => {
    void openDesktopLegacyFolderImportDialog(instantiationService);
  };
}
