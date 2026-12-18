import type {
  WebpageAnnotation,
  WebpageAnnotationChanges,
  WebpageAnnotationColor,
  WebpageAnnotationInput,
} from '@hamsterbase/domain';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';
import type { FrameSelection } from '@hamsterbase-modules/webpage-reader';
import { DesktopAnnotationController } from '@/library/view/overlays/DesktopAnnotationOverlay/components/DesktopAnnotationController';

export interface DesktopAnnotationOptions {
  readonly selection: FrameSelection;
  readonly annotation?: WebpageAnnotation;
  readonly container: HTMLElement;
  readonly frame: HTMLIFrameElement;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly color: WebpageAnnotationColor;
  readonly onColor: (color: WebpageAnnotationColor) => void;
  readonly onAnnotationClick: (id: string) => void;
  readonly onCreateAnnotation: (input: WebpageAnnotationInput) => Promise<WebpageAnnotation>;
  readonly onUpdateAnnotation: (id: string, changes: WebpageAnnotationChanges) => Promise<void>;
}

/** 打开批注浮层；返回值用于在内容切换时关闭它。 */
export function openDesktopAnnotationOverlay(
  instantiationService: IInstantiationService,
  options: DesktopAnnotationOptions,
): IDisposable {
  return DesktopAnnotationController.create(options, instantiationService);
}
