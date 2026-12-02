import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';
import { contentHeader } from '@/library/view/shared/styles/contentHeader';

export const readerStyles = {
  Root: 'relative flex h-full min-h-0 flex-col overflow-hidden',
  Header: contentHeader,
  Actions: 'relative ml-auto flex items-center gap-1',
  ActionError: cx(
    font.UiSmall,
    'absolute right-0 top-7 z-10 w-56 rounded-control border border-line bg-surface p-2 text-danger shadow-sm',
  ),
  Scroll: 'min-h-0 flex-1 overflow-y-auto',
  SnapshotFrame: 'h-full min-h-0 w-full border-0 bg-snapshot-canvas data-[mode=reader]:bg-canvas',
  Placeholder: 'grid min-h-0 flex-1 place-items-center px-5 text-center',
} as const;
