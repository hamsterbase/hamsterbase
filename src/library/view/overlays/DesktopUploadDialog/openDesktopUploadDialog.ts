import type { ClipboardLink } from '@/platform/web-import/common/webImportHost';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import {
  DesktopUploadDialogController,
  type DesktopUploadTab,
} from './components/DesktopUploadDialogController';

/** 打开上传对话框；可在组件、命令与 service 中调用。 */
export function openDesktopUploadDialog(
  instantiationService: IInstantiationService,
  clip?: ClipboardLink,
  tab?: DesktopUploadTab,
): void {
  DesktopUploadDialogController.create(instantiationService, clip, tab);
}
