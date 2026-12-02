import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { DesktopUploadDialogController } from './components/DesktopUploadDialogController';

/** 打开上传对话框；可在组件、命令与 service 中调用。 */
export function openDesktopUploadDialog(instantiationService: IInstantiationService): void {
  DesktopUploadDialogController.create(instantiationService);
}
