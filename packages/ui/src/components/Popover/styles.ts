import { clsx } from 'clsx/lite';

export const popoverStyles = {
  Layer: clsx(
    'fixed inset-auto z-(--hub-z-overlay) m-0 box-border overflow-visible border-0 bg-transparent p-0',
  ),
  Backdrop: 'fixed inset-0 bg-transparent',
  Panel: clsx(
    'm-0 box-border',
    'max-w-[calc(100vw-2*var(--hub-menu-gutter))] max-h-[calc(100vh-2*var(--hub-menu-gutter))]',
    'rounded-(--hub-radius-lg) border-(length:--hub-hairline) border-solid border-hub-border-panel',
    'bg-hub-bg-panel font-sans text-hub-md leading-normal text-hub-fg-control shadow-hub-md outline-none',
  ),
  Standalone: 'fixed inset-auto z-(--hub-z-overlay)',
  Layered: 'relative',
  Padding: {
    default: 'overflow-y-auto overscroll-contain p-3',
    none: 'overflow-hidden p-0',
  },
} as const;
