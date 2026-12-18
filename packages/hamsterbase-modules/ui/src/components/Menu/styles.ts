import { clsx } from 'clsx/lite';

export const menuStyles = {
  Popup: clsx(
    'fixed inset-auto z-(--hub-z-overlay) m-0 box-border max-w-[calc(100vw-2*var(--hub-menu-gutter))] overflow-y-auto',
    'rounded-(--hub-radius-lg) border-(length:--hub-hairline) border-solid border-hub-border-panel bg-hub-bg-panel py-1.5',
    'font-sans text-hub-md leading-normal text-hub-fg-control shadow-hub-md outline-none',
  ),
  Size: {
    default: clsx(
      'w-(--hub-popup-width-md) px-0',
      '[&_[role=separator]>[data-divider]]:mx-0! [&_[role=separator]>[data-divider]]:w-full!',
      '[&_[role=separator]>[data-divider]]:bg-hub-border-subtle',
    ),
    small: 'w-(--hub-popup-width-sm) px-1',
  },
  Content: 'flex flex-col gap-1',
  Items: 'relative flex flex-col',
  AfterHeader: 'pt-1',
  Separator: 'my-1.5',
  Item: clsx(
    'relative isolate flex h-8 w-full shrink-0 items-center gap-2 border-0 bg-transparent text-left',
    'font-sans text-hub-md font-[450] whitespace-nowrap outline-none',
    'disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40',
    '[&>svg]:size-4 [&>svg]:shrink-0 [&>span]:min-w-0 [&>span]:truncate',
  ),
  Row: {
    default: clsx(
      'm-0 py-0 pl-3.5 pr-4.5 leading-[normal]',
      "before:pointer-events-none before:absolute before:inset-y-0 before:inset-x-1.5 before:-z-1 before:rounded-(--hub-radius-md) before:content-['']",
      '[&:not(:disabled):not([aria-disabled=true]):hover]:before:bg-hub-bg-muted',
      '[&:not(:disabled):not([aria-disabled=true]):focus-visible]:before:bg-hub-bg-muted',
    ),
    small: clsx(
      'rounded-(--hub-radius-inner) pl-2.5 pr-3.5 leading-5',
      '[&:not(:disabled):not([aria-disabled=true]):hover]:bg-hub-bg-muted',
      '[&:not(:disabled):not([aria-disabled=true]):focus-visible]:bg-hub-bg-muted',
    ),
  },
  Text: {
    default: clsx(
      'text-hub-fg-control',
      '[&:not(:disabled):not([aria-disabled=true]):hover]:text-hub-fg-title',
      '[&:not(:disabled):not([aria-disabled=true]):focus-visible]:text-hub-fg-title',
    ),
    small: clsx(
      'text-hub-fg-control',
      '[&:not(:disabled):not([aria-disabled=true]):hover]:text-hub-fg-title',
      '[&:not(:disabled):not([aria-disabled=true]):focus-visible]:text-hub-fg-title',
    ),
  },
  Danger: 'text-hub-error-solid',
} as const;
