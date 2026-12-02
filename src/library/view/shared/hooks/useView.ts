import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IViewsService, type ViewId } from '@/library/workbench/views/viewsService';
import type { IDisposable } from '@hamsterbase/foundation/lifecycle';
import { useService } from '@/base/react/useService';

/** 读取 views service 中已创建的视图 ViewModel；视图不可用或类型不符时返回 undefined。 */
export function useView<T extends IDisposable, V extends T>(
  id: ViewId<T>,
  // oxlint-disable-next-line typescript/no-explicit-any -- 只用于 instanceof 收窄。
  ctor: abstract new (...args: any[]) => V,
): V | undefined {
  const views = useService(IViewsService);
  useWatchEvent(views.onDidChangeViews);
  const view = views.getView(id);
  return view instanceof ctor ? view : undefined;
}
