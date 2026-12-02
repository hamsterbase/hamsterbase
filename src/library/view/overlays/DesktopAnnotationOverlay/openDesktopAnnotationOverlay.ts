import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';
import {
  DesktopAnnotationController,
  type DesktopAnnotationOptions,
} from '@/library/view/overlays/DesktopAnnotationOverlay/components/DesktopAnnotationController';

export type { DesktopAnnotationOptions };

/** 打开批注浮层；返回值用于在内容切换时关闭它。 */
export function openDesktopAnnotationOverlay(
  instantiationService: IInstantiationService,
  options: DesktopAnnotationOptions,
): IDisposable {
  return DesktopAnnotationController.create(options, instantiationService);
}
