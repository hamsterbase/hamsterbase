import { clsx } from 'clsx/lite';
import { focusRing } from '../../utils/focus';

export const toastStyles = {
  Viewport: clsx(
    'fixed bottom-6 right-6 z-(--hub-z-toast)',
    'flex max-w-[calc(100vw_-_var(--hub-float-gutter)_*_2)] flex-col items-end gap-2',
  ),
  // keyframes 定义在同目录的 toast.css。
  Root: clsx(
    'max-w-full',
    'animate-[hub-toast-in_var(--hub-duration-enter)_ease]',
    'data-closing:pointer-events-none data-closing:animate-[hub-toast-out_var(--hub-duration-exit)_ease_forwards]',
    'motion-reduce:animate-none motion-reduce:data-closing:animate-none',
  ),
  Card: clsx(
    'relative box-border flex w-96 max-w-[min(100%,calc(100vw_-_var(--hub-float-gutter)_*_2))] items-start gap-2',
    'rounded-hub-lg border-(length:--hub-hairline) border-solid border-transparent bg-hub-bg-panel p-3',
    'after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[""]',
    'after:shadow-hub-md after:ring-(length:--hub-hairline) after:ring-hub-border-subtle',
    'font-sans text-hub-md leading-4 text-hub-fg-muted antialiased',
  ),
  icons: {
    info: clsx(
      'size-4 shrink-0 text-hub-fg-muted [&_circle]:fill-current',
      '[&_path]:stroke-hub-bg-panel [&_line]:stroke-hub-bg-panel',
    ),
    success: clsx(
      'grid size-4 shrink-0 place-items-center rounded-full',
      'bg-hub-success-solid text-hub-success-contrast',
    ),
    error: 'size-4 shrink-0 text-hub-error-solid',
  },
  Content: 'min-w-0 flex-1 break-words',
  Message: 'font-medium leading-[normal] text-hub-fg-title',
  Description: 'mt-2 line-clamp-2 leading-5 text-hub-fg-muted',
  Action: clsx(
    'mt-3 block cursor-pointer border-0 bg-transparent p-0',
    'font-sans text-hub-md leading-5 text-hub-primary-solid',
    'enabled:hover:underline',
    focusRing,
    'disabled:cursor-not-allowed disabled:opacity-50',
  ),
  Close: '-m-1 enabled:hover:bg-hub-bg-hover-subtle enabled:hover:text-hub-fg-control',
} as const;
