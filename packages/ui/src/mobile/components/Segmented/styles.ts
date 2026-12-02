import { clsx } from 'clsx/lite';

export const segmentedStyles = {
  Root: 'hbm:relative hbm:isolate hbm:inline-grid hbm:max-w-full hbm:grid-flow-col hbm:auto-cols-fr',
  Thumb: clsx(
    'hbm:pointer-events-none hbm:absolute hbm:inset-x-0 hbm:inset-y-1 hbm:col-start-1 hbm:col-end-2',
    'hbm:rounded-full hbm:bg-panel hbm:shadow-sm hbm:rtl:[--hbm-inline-direction:-1]',
    'hbm:motion-safe:transition-transform hbm:motion-safe:duration-(--hbm-duration-enter) hbm:motion-safe:ease-(--hbm-ease-out)',
  ),
  Item: clsx(
    'hbm:relative hbm:flex hbm:min-h-(--hbm-touch-size) hbm:min-w-0 hbm:items-center hbm:justify-center hbm:gap-1',
    'hbm:rounded-full hbm:border-0 hbm:bg-transparent hbm:px-3 hbm:py-0',
    'hbm:text-sm hbm:font-medium hbm:text-muted-fg hbm:aria-pressed:text-fg hbm:disabled:opacity-40',
    'hbm:focus-visible:outline-2 hbm:focus-visible:-outline-offset-2 hbm:focus-visible:outline-focus',
  ),
  Icon: 'hbm:inline-flex hbm:shrink-0',
  Label: 'hbm:truncate',
} as const;
