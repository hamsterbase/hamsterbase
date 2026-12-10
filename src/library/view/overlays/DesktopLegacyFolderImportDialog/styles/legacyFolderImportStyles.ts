import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const legacyFolderImportStyles = {
  FolderSection: 'mt-2 grid gap-1',
  FolderLabel: cx(font.UiSmall, 'font-medium text-ink'),
  FolderPath: cx(font.Metadata, 'break-all font-mono text-muted'),
  BodyError: cx(font.UiSmall, 'mt-3 text-danger'),
  FooterShell: 'flex w-full flex-col',
  ProgressRail: '-mx-5 flex h-[2px] w-[calc(100%+40px)] items-center overflow-hidden',
  ProgressHairline: 'h-px w-full bg-line',
  ProgressTrack: 'h-[2px] w-full overflow-hidden bg-line',
  ProgressFill: 'h-full bg-accent transition-[width] duration-150 motion-reduce:transition-none',
  ProgressIndeterminate: 'h-full w-1/3 bg-accent/70',
  FooterRow: 'flex min-h-8 items-center justify-between gap-3 pt-3.5',
  StatusSlot: cx(font.UiSmall, 'flex min-w-0 flex-1 items-center gap-1.5 text-body'),
  StatusText: 'min-w-0 truncate',
  StatusSeparator: 'shrink-0 text-muted',
  StatusCount: 'shrink-0 tabular-nums text-muted',
  StatusError: 'min-w-0 truncate text-danger',
  FailureToggle:
    'shrink-0 cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-danger underline decoration-danger/40 underline-offset-2 transition-colors hover:decoration-danger focus-visible:rounded focus-visible:outline-1 focus-visible:outline-accent',
  FooterActions: 'flex shrink-0 items-center gap-2',
  FailureSection: 'relative mt-4 pt-3',
  FailureList: 'flex max-h-40 flex-col divide-y divide-line overflow-y-auto',
  FailureItem: 'grid gap-0.5 py-2 first:pt-0 last:pb-0',
  FailureTitle: cx(font.UiSmall, 'truncate font-medium text-ink'),
  FailureReason: cx(font.Metadata, 'break-words text-muted'),
  FailureMore: cx(font.Metadata, 'pt-2 text-muted'),
} as const;
