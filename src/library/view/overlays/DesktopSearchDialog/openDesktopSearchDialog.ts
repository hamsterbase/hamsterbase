import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { DesktopSearchController } from './components/DesktopSearchController';

/** 打开网页搜索面板；已打开时保持不变。 */
export function openDesktopSearchDialog(instantiationService: IInstantiationService): void {
  DesktopSearchController.open(instantiationService);
}
