import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { contentHeader, headerTitleStyles } from '@/library/view/shared/styles/contentHeader';

export const ebookShelfStyles = {
  Root: '@container/shelf flex h-full min-h-0 flex-col bg-surface',
  Header: cx(contentHeader, 'justify-between'),
  HeaderTitleGroup: headerTitleStyles.Group,
  HeaderTitle: headerTitleStyles.Title,
  HeaderCount: headerTitleStyles.Count,
  Scroll: 'min-h-0 flex-1 overflow-y-auto',
  Empty: 'grid h-full place-items-center px-5 text-center',
  List: 'flex flex-col gap-1 px-2 pb-3 pt-2',
  Row: 'relative flex items-center gap-3 rounded-control px-3 py-2.5 transition-colors hover:bg-soft data-[selected=true]:bg-selected',
  RowLink:
    'absolute inset-0 rounded-control border-0 bg-transparent p-0 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent',
  RowCover: 'pointer-events-none relative flex-none',
  RowBody: 'pointer-events-none relative flex min-w-0 flex-1 flex-col',
  RowTitle: cx(font.Ui, 'line-clamp-2 break-words font-medium text-ink'),
  RowMeta: cx(
    font.Metadata,
    'mt-1.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-muted',
  ),
  RowAuthors: 'min-w-0 truncate',
  RowMetaDot: '-mx-0.5 shrink-0 text-faint',
  RowMetaTrail: 'ml-auto flex shrink-0 items-center gap-1.5',
  FavoriteIcon: 'shrink-0 text-muted',
  RowProgressLabel: 'shrink-0 tabular-nums',
  Progress: 'mt-2 h-[2px] w-full overflow-hidden rounded-full bg-[rgba(var(--hb-ink-rgb),0.08)]',
  ProgressBar: 'block h-full rounded-full bg-accent',
} as const;
