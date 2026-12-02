import { clsx } from 'clsx/lite';
import { focusRing } from '../../utils/focus';

export const selectStyles = {
  Root: 'inline-flex min-w-0 align-middle',
  Trigger: clsx(
    'relative inline-flex min-w-0 items-center gap-2 box-border cursor-default',
    'rounded-(--hub-radius-md) border-(length:--hub-hairline) border-solid border-transparent shadow-hub-sm',
    'bg-hub-bg-panel text-hub-fg-control font-sans font-normal',
    'px-2.5 outline-none focus-visible:outline-offset-0 enabled:hover:bg-hub-bg-hover enabled:hover:shadow-none aria-expanded:bg-hub-bg-muted',
    'after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] enabled:hover:after:shadow-hub-sm-hover',
    'disabled:opacity-50 disabled:pointer-events-none', focusRing,
  ),
  Size: { small: 'h-(--hub-control-height-sm) text-hub-sm', default: 'h-(--hub-control-height-md) text-hub-md' },
  Font: { small: 'text-hub-sm', default: 'text-hub-md' },
  Row: { small: 'h-(--hub-control-height-sm)', default: 'h-(--hub-row-height-md)' },
  Label: 'min-w-0 flex-1 truncate text-left',
  Icon: 'inline-flex shrink-0 items-center justify-center',
  Chevron: clsx(
    'pointer-events-none h-2 w-2.5 shrink-0 scale-180 text-hub-fg-muted',
    '[&>path]:origin-center [&>path]:scale-x-90 [&>path]:scale-y-80 [&>path]:stroke-[3.5]',
  ),
  Check: 'size-4 shrink-0 text-hub-fg-muted',
  Popup: clsx(
    'fixed inset-auto m-0 p-0 box-border w-max max-w-[calc(100vw-var(--hub-menu-gutter)*2)]',
    'overflow-hidden rounded-hub-lg border-0 bg-hub-bg-panel text-hub-fg-control outline-none',
    'ring-(length:--hub-hairline) ring-hub-border-control shadow-hub-md',
    'font-sans font-normal',
  ),
  // box-border: the library ships no global reset, and positioning treats max-height as the full list height.
  List: 'relative box-border overflow-y-auto overscroll-contain p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
  Option: clsx(
    'relative flex box-border cursor-default items-center gap-2 px-2 aria-[selected=false]:pe-8 rounded-(--hub-radius-md)',
    'whitespace-nowrap outline-none data-active:bg-hub-bg-hover aria-disabled:opacity-40',
    // 在 16px 占位中绘制约 10×8px 的勾号。滚动箭头沿用原尺寸。
    '[&>.lucide-check>path]:origin-center [&>.lucide-check>path]:scale-x-80 [&>.lucide-check>path]:scale-y-89 [&>.lucide-check>path]:translate-y-px',
    '[&>.lucide-check>path]:[vector-effect:non-scaling-stroke] [&>.lucide-check>path]:stroke-[1.5]',
  ),
  Scroll: clsx(
    'absolute inset-x-0 z-(--hub-z-raised) flex h-(--hub-scroll-affordance) items-center justify-center',
    'cursor-default text-hub-fg-muted backdrop-blur-sm',
  ),
  ScrollTop: 'top-0 bg-linear-to-b from-hub-bg-panel via-hub-bg-panel/90 to-hub-bg-panel/50',
  ScrollBottom: 'bottom-0 bg-linear-to-t from-hub-bg-panel via-hub-bg-panel/90 to-hub-bg-panel/50',
} as const;
