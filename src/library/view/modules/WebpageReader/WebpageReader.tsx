import { ReaderViewId } from '@/library/services/webpage-interaction/webpageInteractionService';
import { ReaderSurface } from '@/library/view/modules/WebpageReader/components/ReaderSurface/ReaderSurface';
import { WebpageReaderViewModel } from '@/library/view/modules/WebpageReader/view-models/WebpageReaderViewModel';
import { useView } from '@/library/view/shared/hooks/useView';

export interface WebpageReaderProps {
  /** 是否显示正文自带的标题栏；页面自行摆放标题与模式开关时关闭。 */
  readonly showHeader?: boolean;
}

/** 正文模块：快照或阅读模式的正文与批注选区。 */
export function WebpageReader({ showHeader = true }: WebpageReaderProps) {
  const viewModel = useView(ReaderViewId, WebpageReaderViewModel);
  return viewModel ? <ReaderSurface viewModel={viewModel} showHeader={showHeader} /> : null;
}
