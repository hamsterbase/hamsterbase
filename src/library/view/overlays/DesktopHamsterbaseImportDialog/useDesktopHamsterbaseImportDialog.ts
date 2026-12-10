import { useService } from '@/base/react/useService';
import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { openDesktopHamsterbaseImportDialog } from './openDesktopHamsterbaseImportDialog';

/** 在组件中打开旧版 HamsterBase 导入弹窗。 */
export function useDesktopHamsterbaseImportDialog(): () => void {
  const instantiationService = useService(IInstantiationService);
  return () => openDesktopHamsterbaseImportDialog(instantiationService);
}
