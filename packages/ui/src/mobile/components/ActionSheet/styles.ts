import { clsx } from 'clsx/lite';

export const actionSheetStyles = {
  Layer: clsx(
    'hbm:fixed hbm:inset-0 hbm:m-0 hbm:h-full hbm:w-full hbm:max-h-none hbm:max-w-none',
    'hbm:box-border hbm:open:flex hbm:items-end hbm:justify-center hbm:[border:0] hbm:p-0',
    'hbm:bg-overlay hbm:backdrop:bg-transparent hbm:text-fg',
    'hbm:motion-safe:animate-[hbm-fade-in_var(--hbm-duration-fast)_ease-out]',
  ),
  Panel: clsx(
    'hbm:box-border hbm:w-full hbm:max-w-(--hbm-panel-max-width)',
    'hbm:max-h-[calc(100dvh-3rem-env(safe-area-inset-top))] hbm:overflow-y-auto hbm:overscroll-contain',
    'hbm:rounded-t-(--hbm-radius-xl) hbm:bg-panel hbm:[box-shadow:var(--hbm-shadow-modal)] hbm:pt-2.5',
    'hbm:pl-[max(1rem,env(safe-area-inset-left))] hbm:pr-[max(1rem,env(safe-area-inset-right))]',
    'hbm:pb-[calc(1rem+env(safe-area-inset-bottom))]',
    'hbm:motion-safe:animate-[hbm-rise_var(--hbm-duration-enter)_cubic-bezier(0.2,0.8,0.2,1)]',
  ),
  Handle: 'hbm:mx-auto hbm:mb-3.5 hbm:h-1 hbm:w-9 hbm:rounded-full hbm:bg-line',
  Groups: 'hbm:flex hbm:flex-col hbm:gap-3 hbm:text-md hbm:[font-weight:450]',
  Group: 'hbm:flex hbm:flex-col hbm:overflow-hidden hbm:rounded-(--hbm-radius-lg) hbm:bg-muted',
  Action: clsx(
    'hbm:flex hbm:w-full hbm:min-h-(--hbm-row-height) hbm:items-center hbm:justify-between hbm:gap-3',
    'hbm:box-border hbm:[border:0] hbm:not-first:[border-top:1px_solid_var(--hbm-bg-panel)] hbm:bg-transparent hbm:px-4 hbm:py-0',
    'hbm:text-start hbm:[font:inherit]',
    'hbm:enabled:active:bg-pressed hbm:focus-visible:outline-offset-[-3px] hbm:disabled:opacity-50',
  ),
  Default: 'hbm:text-fg',
  Danger: 'hbm:text-danger',
  Icon: 'hbm:inline-flex hbm:shrink-0 hbm:opacity-88',
} as const;
