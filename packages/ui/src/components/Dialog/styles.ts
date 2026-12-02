import { clsx } from 'clsx/lite';

export const dialogPanelBase = clsx(
  'box-border flex max-w-full flex-col',
  'border-(length:--hub-hairline) border-solid border-hub-border-panel bg-hub-bg-panel',
  'font-sans text-hub-fg shadow-hub-lg outline-none',
  'animate-[hub-dialog-in_var(--hub-duration-normal)_ease-out] motion-reduce:animate-none',
);

export const dialogStyles = {
  Layer: clsx(
    'fixed inset-0 z-(--hub-z-modal) flex items-start justify-center overflow-y-auto',
    'bg-hub-bg-overlay px-3 py-[clamp(16px,13vh,108px)]',
  ),
  Panel: clsx(
    dialogPanelBase,
    'w-[750px] max-h-[calc(100dvh-clamp(16px,13vh,108px)*2)] overflow-hidden rounded-(--hub-radius-xl)',
  ),
  Header: 'relative flex h-[52px] shrink-0 items-center gap-1.5 px-5 py-3',
  Title: 'm-0 min-w-0 flex-1 truncate font-sans text-hub-md font-medium leading-6 text-hub-fg',
  Body: 'min-h-0 flex-1 overflow-y-auto px-5 pb-5',
  BodyDivided: 'min-h-0 flex-1 overflow-y-auto px-5 py-4',
  Description: 'm-0 mb-3 font-sans text-hub-md leading-5 text-hub-fg-muted break-words',
  Footer: 'relative flex shrink-0 flex-wrap items-center justify-between gap-3 px-5 pb-4',
  FooterDivided: 'relative flex shrink-0 flex-wrap items-center justify-between gap-3 px-5 py-3',
} as const;
