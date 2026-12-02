import { clsx } from 'clsx/lite';

export const emptyStateStyles = {
  Root: 'box-border flex min-w-0 max-w-full flex-col items-center text-center font-sans',
  Sizes: {
    md: 'gap-4',
    sm: 'gap-3',
  },
  Media: 'flex shrink-0 items-center justify-center text-hub-fg-faint [&_img]:block [&_img]:max-w-full [&_img]:object-contain',
  MediaSizes: {
    md: '[&_img]:size-28',
    sm: '[&_img]:size-20',
  },
  Copy: 'flex min-w-0 max-w-full flex-col items-center',
  CopySizes: {
    md: 'gap-2',
    sm: 'gap-1.5',
  },
  Title: 'm-0 max-w-full font-sans text-hub-md font-medium leading-5 text-hub-fg-title [overflow-wrap:anywhere]',
  Description: clsx(
    'm-0 max-w-full font-sans text-hub-md leading-5 text-hub-fg-muted [overflow-wrap:anywhere]',
  ),
  DescriptionSizes: {
    md: 'max-w-[320px]',
    sm: 'max-w-[200px]',
  },
  Action: 'flex flex-wrap items-center justify-center gap-2',
  ActionSizes: {
    md: 'mt-1',
    sm: 'mt-0.5',
  },
} as const;
