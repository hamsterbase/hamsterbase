import { clsx } from 'clsx/lite';

const drag = 'hbm:cursor-grab hbm:touch-none hbm:select-none hbm:active:cursor-grabbing';
const handle = clsx(
  'hbm:sticky hbm:top-0 hbm:z-1 hbm:flex hbm:h-7 hbm:justify-center hbm:bg-panel hbm:pt-2.5 hbm:box-border',
  'hbm:after:h-1 hbm:after:w-9 hbm:after:rounded-full hbm:after:bg-line hbm:after:content-[""]',
);

export const sheetLayerStyles = {
  // 只让面板内部滚动，避免打开时聚焦控件带动遮罩滚动。
  Layer: clsx(
    'hbm:pointer-events-auto hbm:fixed hbm:inset-0 hbm:m-0 hbm:h-full hbm:w-full hbm:max-h-none hbm:max-w-none',
    'hbm:box-border hbm:open:flex hbm:justify-center hbm:overflow-clip hbm:[border:0] hbm:outline-none',
    'hbm:bg-overlay hbm:backdrop:bg-transparent hbm:text-fg',
    'hbm:motion-safe:animate-[hbm-overlay-in_var(--hbm-duration-fast)_ease-out]',
  ),
  Placement: {
    bottom: 'hbm:items-end hbm:p-0',
    center: clsx(
      'hbm:items-center hbm:pt-[calc(1rem+var(--hbm-inset-top))] hbm:pb-[calc(1rem+var(--hbm-inset-bottom))]',
      'hbm:pl-[calc(1rem+var(--hbm-inset-left))] hbm:pr-[calc(1rem+var(--hbm-inset-right))]',
    ),
  },
  Panel: 'hbm:box-border hbm:w-full hbm:overflow-y-auto hbm:overscroll-contain hbm:bg-panel hbm:outline-none hbm:[box-shadow:var(--hbm-shadow-modal)]',
  PanelPlacement: {
    bottom: clsx(
      'hbm:max-w-(--hbm-panel-max-width) hbm:max-h-[calc(100dvh-3rem-var(--hbm-inset-top))] hbm:rounded-t-(--hbm-radius-xl)',
      'hbm:pl-[max(1rem,var(--hbm-inset-left))] hbm:pr-[max(1rem,var(--hbm-inset-right))]',
      'hbm:pb-[calc(1rem+var(--hbm-inset-bottom))]',
      'hbm:motion-safe:animate-[hbm-rise_var(--hbm-duration-enter)_cubic-bezier(0.2,0.8,0.2,1)]',
    ),
    center: 'hbm:max-h-full hbm:rounded-(--hbm-radius-xl) hbm:motion-safe:animate-[hbm-fade-in_var(--hbm-duration-enter)_ease-out]',
  },
} as const;

export const sheetStyles = {
  Handle: handle,
  DragHandle: clsx(handle, drag),
  Center: 'hbm:max-w-90 hbm:p-4',
  Header: 'hbm:grid hbm:grid-cols-[minmax(0,1fr)_fit-content(50%)_minmax(0,1fr)] hbm:items-center hbm:gap-x-1 hbm:pb-3',
  BottomHeader: 'hbm:pt-3',
  Close: clsx(
    'hbm:relative hbm:inline-flex hbm:size-9 hbm:items-center hbm:justify-center hbm:justify-self-start hbm:rounded-full',
    'hbm:[border:0] hbm:bg-muted hbm:p-0 hbm:text-fg hbm:after:absolute hbm:after:-inset-1 hbm:after:content-[""]',
    'hbm:outline-none hbm:enabled:active:bg-pressed hbm:disabled:opacity-50',
  ),
  Title: 'hbm:m-0 hbm:flex hbm:min-h-9 hbm:items-center hbm:text-center hbm:text-md hbm:font-semibold hbm:wrap-anywhere',
  Drag: drag,
  HeaderAction: 'hbm:flex hbm:max-w-full hbm:justify-self-end',
  Body: 'hbm:flex hbm:flex-col hbm:gap-3',
} as const;
