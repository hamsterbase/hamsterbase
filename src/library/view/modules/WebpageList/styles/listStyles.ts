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
  Item: 'relative h-full w-full overflow-hidden rounded-control border-0 px-3 py-2.5 text-left transition-colors',
  ItemRest: 'bg-transparent hover:bg-soft',
  ItemSelected: 'bg-selected',
  ItemSelectedFocused: 'bg-selection-active',
  /** 与首行标题同行排布，仅占首行前缀宽度（5px + 6px 间距），行高测量同步扣除。 */
  UnopenedDot: 'mr-1.5 inline-block size-[5px] rounded-full bg-accent align-[0.16em]',
  ItemTitle: cx(font.Ui, 'line-clamp-2 break-words font-medium'),
  ItemTitleInk: 'text-ink',
  ItemTitleMuted: 'text-muted',
  ItemMeta: cx(
    font.Metadata,
    'mt-1.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-muted',
  ),
  ItemDomain: 'min-w-0 overflow-hidden text-ellipsis whitespace-nowrap',
  ItemMetaTrail: 'ml-auto flex shrink-0 items-center gap-1.5',
  FavoriteIcon: 'shrink-0 text-muted',
  ItemDate: 'shrink-0 tabular-nums',
  Empty: 'grid min-h-0 flex-1 place-items-center px-5 text-center',
  EmptyTitle: cx(font.PanelTitle, 'text-ink'),
  EmptyDescription: cx(font.Ui, 'mt-2 max-w-[240px] text-muted'),
} as const;
