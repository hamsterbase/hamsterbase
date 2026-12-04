import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { contentHeader } from '@/library/view/shared/styles/contentHeader';

export const listStyles = {
  Root: 'flex h-full min-h-0 flex-col',
  Header: contentHeader,
  HeaderRow: 'flex w-full items-center gap-2',
  Title: 'truncate font-ui text-[13px] font-medium leading-5 text-body',
  Items: 'min-h-0 flex-1 pt-2',
  Window: 'h-full pb-3',
  ItemRow: 'px-2 pb-1',
  Item: 'relative h-full w-full overflow-hidden rounded-control border-0 px-3 py-2 text-left transition-colors',
  ItemRest: 'bg-transparent hover:bg-soft',
  ItemSelected: 'bg-selected',
  ItemSelectedFocused: 'bg-selection-active',
  /** 放在条目左侧留白内，不占标题宽度，行高测量不受影响。 */
  UnopenedDot: 'absolute left-[3px] top-[15px] size-1.5 rounded-full bg-ink',
  ItemTitle: cx(font.Ui, 'line-clamp-2 break-words text-body'),
  ItemMeta: cx(
    font.Metadata,
    'mt-1 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-muted',
  ),
  ItemDomain: 'min-w-0 overflow-hidden text-ellipsis whitespace-nowrap',
  Kind: 'text-faint',
  Empty: 'grid min-h-0 flex-1 place-items-center px-5 text-center',
  EmptyTitle: cx(font.PanelTitle, 'text-ink'),
  EmptyDescription: cx(font.Ui, 'mt-2 max-w-[240px] text-muted'),
} as const;
