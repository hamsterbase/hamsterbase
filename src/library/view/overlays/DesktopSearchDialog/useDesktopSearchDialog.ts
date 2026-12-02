import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { useService } from '@/base/react/useService';
import { openDesktopSearchDialog } from './openDesktopSearchDialog';

/** 在组件中打开网页搜索面板。 */
export function useDesktopSearchDialog(): () => void {
  const instantiationService = useService(IInstantiationService);
  return () => openDesktopSearchDialog(instantiationService);
}
