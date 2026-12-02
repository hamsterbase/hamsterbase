import { WebpageListViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { WebpageListSurface } from '@/library/view/modules/WebpageList/components/WebpageListSurface/WebpageListSurface';
import { WebpageListViewModel } from '@/library/view/modules/WebpageList/view-models/WebpageListViewModel';
import { useView } from '@/library/view/shared/hooks/useView';

export interface WebpageListProps {
  /** 列表宽度，由页面根据布局决定。 */
  readonly width: number;
}

/** 网页列表模块：按当前筛选列出网页，支持键盘导航。 */
export function WebpageList({ width }: WebpageListProps) {
  const viewModel = useView(WebpageListViewId, WebpageListViewModel);
  return viewModel ? <WebpageListSurface viewModel={viewModel} width={width} /> : null;
}
