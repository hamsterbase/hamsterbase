import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { useService } from '@/base/react/useService';
import { openDesktopUploadDialog } from './openDesktopUploadDialog';
import type { DesktopUploadTab } from './components/DesktopUploadDialogController';

export function useDesktopUploadDialog(tab?: DesktopUploadTab): () => void {
  const instantiationService = useService(IInstantiationService);
  return () => openDesktopUploadDialog(instantiationService, undefined, tab);
}
