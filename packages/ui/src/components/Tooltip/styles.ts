import { clsx } from 'clsx/lite';

export const tooltipStyles = {
  // The margin is the gap to the trigger and to the viewport edge; positioning reads it back.
  // Display is only set while open, otherwise it would override the closed popover's display: none.
  Popup: clsx(
    'fixed inset-auto z-(--hub-z-toast) m-1.5 box-border w-max border-(length:--hub-hairline) border-solid border-hub-border-panel px-2 py-1.25',
    'max-w-[min(var(--hub-float-width),calc(100vw-var(--hub-float-gutter)))]',
    // Content taller than the viewport scrolls inside the popup; safe centering keeps its start reachable.
    'max-h-[calc(100vh-var(--hub-float-gutter))] overflow-x-hidden overflow-y-auto overscroll-contain',
    'hidden data-open:inline-flex items-center-safe gap-2',
    'rounded-(--hub-radius-md) bg-hub-bg-panel text-hub-fg-control shadow-hub-xs',
    'font-sans font-[450] text-hub-xs leading-normal text-left',
    'transition-opacity duration-(--hub-duration-fast) starting:opacity-0 motion-reduce:transition-none',
  ),
  Content: 'min-w-0 whitespace-normal wrap-anywhere',
  Keys: '-mr-0.5 inline-flex shrink-0 items-center gap-0.5',
  Kbd: clsx(
    'inline-flex min-w-4.5 box-border items-center justify-center p-0.5',
    'rounded-(--hub-radius-compact) border-(length:--hub-hairline) border-solid border-hub-border-panel',
    'bg-transparent text-hub-fg-muted font-sans text-hub-xs font-normal leading-[1.1]',
    'transition-colors duration-(--hub-duration-fast) motion-reduce:transition-none',
    'data-pressed:bg-hub-bg-emphasized',
  ),
} as const;
