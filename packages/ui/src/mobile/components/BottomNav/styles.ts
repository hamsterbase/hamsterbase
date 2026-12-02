import { clsx } from 'clsx/lite';

const focus = 'hbm:focus-visible:outline-2 hbm:focus-visible:-outline-offset-2 hbm:focus-visible:outline-focus';

export const bottomNavStyles = {
  Root: 'hbm:relative hbm:isolate hbm:w-full hbm:max-w-(--hbm-panel-max-width)',
  Backdrop: 'hbm:fixed hbm:inset-0 hbm:bg-overlay hbm:opacity-25',
  Surface: clsx(
    'hbm:relative hbm:box-border hbm:rounded-(--hbm-radius-xl) hbm:border hbm:border-line hbm:border-solid',
    'hbm:bg-panel hbm:p-1 hbm:text-fg hbm:shadow-float',
  ),
  Reveal: clsx(
    'hbm:grid hbm:motion-safe:transition-[grid-template-rows,opacity]',
    'hbm:motion-safe:duration-(--hbm-duration-normal) hbm:motion-safe:ease-(--hbm-ease-out)',
  ),
  Expanded: 'hbm:grid-rows-[1fr] hbm:opacity-100',
  Collapsed: 'hbm:pointer-events-none hbm:grid-rows-[0fr] hbm:opacity-0',
  PanelReveal: '',
  BarReveal: '',
  Clip: 'hbm:min-h-0 hbm:overflow-hidden',
  Row: 'hbm:relative hbm:grid hbm:gap-0.5',
  Indicator: clsx(
    'hbm:pointer-events-none hbm:absolute hbm:inset-0 hbm:col-start-1 hbm:col-end-2 hbm:rounded-full hbm:bg-selected',
    'hbm:data-inactive:opacity-0 hbm:rtl:[--hbm-inline-direction:-1] hbm:motion-safe:transition-[transform,opacity]',
    'hbm:motion-safe:duration-(--hbm-duration-normal) hbm:motion-safe:ease-(--hbm-ease-out)',
  ),
  Item: clsx(
    'hbm:relative hbm:box-border hbm:flex hbm:h-12 hbm:min-w-0 hbm:items-center hbm:justify-center',
    'hbm:rounded-full hbm:border-0 hbm:bg-transparent hbm:p-0 hbm:no-underline',
    'hbm:text-muted-fg hbm:aria-[current=page]:text-fg hbm:active:bg-selected',
    focus,
  ),
  Icon: 'hbm:relative hbm:inline-flex hbm:shrink-0',
  OverflowButton: '',
  OverflowIcon: 'hbm:inline-flex hbm:shrink-0',
  OverflowChevron: '',
  ActiveChevron: 'hbm:absolute hbm:start-[calc(50%+0.5rem)] hbm:size-3 hbm:text-muted-fg',
  Panel: clsx(
    'hbm:max-h-[calc(100dvh-max(10px,env(safe-area-inset-bottom))-env(safe-area-inset-top)-1.5rem)]',
    'hbm:overflow-y-auto hbm:overscroll-contain hbm:px-1 hbm:py-1.5 hbm:outline-none',
  ),
  Header: clsx(
    'hbm:mx-1.5 hbm:mb-1.5 hbm:flex hbm:min-h-(--hbm-touch-size) hbm:items-center hbm:justify-between hbm:gap-2',
    'hbm:border-0 hbm:border-b hbm:border-solid hbm:border-line hbm:pt-1.5 hbm:pb-2 hbm:ps-2.5',
  ),
  Title: 'hbm:min-w-0 hbm:truncate hbm:text-md hbm:font-semibold',
  List: 'hbm:flex hbm:flex-col',
  PanelItem: clsx(
    'hbm:box-border hbm:flex hbm:min-h-(--hbm-row-height) hbm:items-center hbm:gap-3.5',
    'hbm:rounded-full hbm:px-3.5 hbm:text-md hbm:text-fg hbm:no-underline',
    'hbm:aria-[current=page]:bg-selected hbm:aria-[current=page]:font-medium hbm:active:bg-selected',
    focus,
  ),
  Label: 'hbm:min-w-0 hbm:break-words',
} as const;
