import type { ReaderToolLayout } from '@/platform/preferences/common/preferencesService';
import type { MobileReaderTool } from './MobileReaderTools';

export const READER_TOOLBAR_SLOTS = 4;

/**
 * 按本机配置排出常驻项与更多项；未自定义时前几项常驻。
 * 只能放在更多中的操作不参与配置，始终排在最后；配置里没有的新工具排在更多项末尾。
 */
export function arrangeReaderTools(
  tools: readonly MobileReaderTool[],
  layout: ReaderToolLayout | undefined,
): { readonly pinned: readonly MobileReaderTool[]; readonly rest: readonly MobileReaderTool[] } {
  const configurable = tools.filter((tool) => !tool.overflowOnly);
  const fixed = tools.filter((tool) => tool.overflowOnly);
  if (!layout) {
    return {
      pinned: configurable.slice(0, READER_TOOLBAR_SLOTS),
      rest: [...configurable.slice(READER_TOOLBAR_SLOTS), ...fixed],
    };
  }
  const order = [...new Set(layout.order)];
  const pinnedIds = new Set(order.slice(0, layout.visible));
  const ordered = [
    ...order.flatMap((id) => configurable.find((tool) => tool.id === id) ?? []),
    ...configurable.filter((tool) => !order.includes(tool.id)),
  ];
  const pinned = ordered.filter((tool) => pinnedIds.has(tool.id)).slice(0, READER_TOOLBAR_SLOTS);
  return { pinned, rest: [...ordered.filter((tool) => !pinned.includes(tool)), ...fixed] };
}
