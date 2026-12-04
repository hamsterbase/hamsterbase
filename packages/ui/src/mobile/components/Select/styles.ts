import { clsx } from 'clsx/lite';

export const selectStyles = {
  Trigger: clsx(
    'hbm:relative hbm:box-border hbm:inline-flex hbm:h-8 hbm:min-w-0 hbm:max-w-full hbm:shrink-0 hbm:items-center hbm:gap-1.25',
    'hbm:rounded-(--hbm-radius-md) hbm:border hbm:border-solid hbm:border-line hbm:bg-panel hbm:px-2.5 hbm:py-0 hbm:shadow-sm',
    'hbm:[font-family:inherit] hbm:text-sm hbm:font-medium hbm:text-fg hbm:outline-none hbm:enabled:active:bg-pressed hbm:disabled:opacity-50',
    'hbm:after:absolute hbm:after:inset-x-0 hbm:after:-inset-y-1.5 hbm:after:content-[""]',
  ),
  Value: 'hbm:min-w-0 hbm:truncate',
  Chevron: 'hbm:shrink-0 hbm:text-muted-fg',
  Layer: 'hbm:backdrop-blur-[6px]',
  Panel: 'hbm:max-w-80 hbm:p-2',
  Option: clsx(
    'hbm:box-border hbm:flex hbm:min-h-(--hbm-touch-size) hbm:w-full hbm:items-center hbm:gap-2.5 hbm:rounded-(--hbm-radius-lg)',
    'hbm:[border:0] hbm:bg-transparent hbm:px-3 hbm:py-2 hbm:text-start hbm:[font-family:inherit] hbm:text-md hbm:text-fg',
    'hbm:enabled:active:bg-pressed hbm:outline-none hbm:disabled:opacity-50',
  ),
  Radio: clsx(
    'hbm:box-border hbm:size-4 hbm:shrink-0 hbm:rounded-full hbm:border-[1.5px] hbm:border-solid hbm:border-faint',
    'hbm:in-aria-pressed:border-fg hbm:in-aria-pressed:bg-[radial-gradient(circle,var(--hbm-fg)_0_42%,transparent_46%)]',
  ),
  OptionLabel: 'hbm:min-w-0 hbm:flex-1 hbm:wrap-anywhere',
  Meta: 'hbm:shrink-0 hbm:text-sm hbm:text-muted-fg',
} as const;
