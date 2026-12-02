import type { ServicesAccessor } from '@hamsterbase/foundation/instantiation';
import type { ShowToastOptions } from '@/library/services/toast/showToastCommand';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { DesktopToastController } from './components/DesktopToastController';

export type DesktopToastOptions = ShowToastOptions;

/** 显示一条提示；相同内容重复出现时重新计时。 */
export function openDesktopToast(accessor: ServicesAccessor, options: DesktopToastOptions): void {
  DesktopToastController.create(options, accessor.get(IDesktopOverlayService));
}
