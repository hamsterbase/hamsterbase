import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { useService } from '@/base/react/useService';
import { openDesktopUploadDialog } from './openDesktopUploadDialog';

/** 在组件中打开上传对话框；导入由对话框通过网页 service 完成。 */
export function useDesktopUploadDialog(): () => void {
  const instantiationService = useService(IInstantiationService);
  return () => openDesktopUploadDialog(instantiationService);
}
