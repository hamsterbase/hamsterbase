import { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { useService } from '@/base/react/useService';
import { openDesktopToast, type DesktopToastOptions } from './openDesktopToast';

/** 在组件中显示提示。 */
export function useDesktopToast(): (options: DesktopToastOptions) => void {
  const instantiationService = useService(IInstantiationService);
  return (options) =>
    instantiationService.invokeFunction((accessor) => openDesktopToast(accessor, options));
}
