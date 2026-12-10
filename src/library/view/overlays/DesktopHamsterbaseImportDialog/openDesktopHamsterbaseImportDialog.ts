import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { DesktopHamsterbaseImportController } from './components/DesktopHamsterbaseImportController';

/** 打开旧版 HamsterBase 导入弹窗；打开后自动暂停同步，关闭后触发全量同步。 */
export function openDesktopHamsterbaseImportDialog(
  instantiationService: IInstantiationService,
): void {
  DesktopHamsterbaseImportController.create(instantiationService);
}
