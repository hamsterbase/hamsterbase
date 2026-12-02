import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const dialogStyles = {
  ImportArea: 'flex flex-col gap-2',
  FileInput: 'hidden',
  Picker:
    'flex min-h-[112px] w-full items-center justify-center gap-3 rounded-[10px] border border-dashed border-line bg-surface-alt px-4 py-5 text-left transition-colors hover:bg-soft focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50',
  DropIcon: 'size-5 shrink-0 text-muted',
  DropTitle: 'block font-ui text-[13px] font-medium leading-5 text-body',
  Description: 'mt-1 block font-ui text-[12px] leading-5 text-muted',
  Queue: 'mt-2 flex flex-col gap-2',
  File: 'grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-3 rounded-[10px] border border-line bg-surface p-3',
  FileIgnored: 'opacity-45',
  FileDone: 'opacity-65',
  FileError: 'bg-danger/5',
  FileIcon: 'text-muted',
  FileBody: 'min-w-0 flex-1',
  FileName: 'block truncate font-ui text-[13px] font-medium leading-5 text-body',
  FileNameIgnored: 'line-through',
  FileMeta:
    'mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 font-ui text-[12px] leading-4 text-muted [&>span]:min-w-0 [&>span]:max-w-full [&>span]:truncate',
  FileWarning: 'inline-flex items-center gap-1 text-muted [&_svg]:shrink-0',
  FileActions: 'ml-auto flex min-h-6 flex-none items-center gap-1',
  FileStatus: cx(font.UiSmall, 'inline-flex items-center gap-1.5 px-1.5 text-muted'),
  FileEditor: 'relative col-span-3 grid min-w-0 grid-cols-1 gap-3 pt-3',
  EditorField: 'flex min-w-0 flex-col gap-1.5',
  EditorLabel: 'font-ui text-[12px] font-medium leading-4 text-muted',
  EditorInput:
    'h-8 w-full min-w-0 rounded-lg border border-line bg-surface px-2.5 font-ui text-[13px] leading-5 text-body shadow-none outline-none placeholder:text-faint [&:hover:not(:focus)]:border-faint focus:border-accent focus:ring-1 focus:ring-accent/20',
  Notice: cx(font.UiSmall, 'mt-3 rounded-panel bg-soft px-3 py-2 text-body'),
  LimitBanner:
    'mb-3 flex items-center justify-between gap-3 rounded-[10px] border border-line bg-surface-alt px-3.5 py-2.5',
  LimitBannerBody: 'flex min-w-0 items-start gap-2',
  LimitBannerIcon: 'mt-0.5 shrink-0 text-muted',
  LimitBannerText: cx(font.UiSmall, 'm-0 text-body'),
  LimitBannerLink:
    'inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-surface px-2.5 font-ui text-label font-medium text-ink no-underline shadow-[var(--hb-control-shadow)] transition-colors hover:bg-control-hover focus-visible:outline-1 focus-visible:outline-accent',
  FooterActions: 'ml-auto flex items-center gap-2',
  Tabs: 'mb-4 flex',
  FavoriteOption:
    'mt-4 inline-flex cursor-pointer select-none items-center gap-2 font-ui text-[13px] leading-5 text-body',
} as const;
