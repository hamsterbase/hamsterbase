import { clsx } from 'clsx/lite';
import { focusRing } from '../../utils/focus';

const standardInteraction =
  'duration-(--hub-duration-fast) disabled:cursor-not-allowed disabled:opacity-50';

export const iconButtonStyles = {
  Root: clsx(
    'flex-none select-none place-items-center border-0 p-0 focus-visible:outline-offset-0',
    'transition-colors motion-reduce:transition-none',
    focusRing,
    'aria-pressed:bg-hub-bg-muted aria-pressed:text-hub-fg-title aria-pressed:shadow-[0_0_0_var(--hub-hairline)_var(--hub-border-emphasized)]',
    'aria-pressed:enabled:hover:bg-hub-bg-muted aria-pressed:enabled:hover:text-hub-fg-title aria-pressed:enabled:active:bg-hub-bg-muted',
    'aria-pressed:enabled:hover:shadow-[0_0_0_var(--hub-hairline)_var(--hub-border-emphasized)]',
    // 加载中保留键盘焦点，但不响应指针，外观与禁用一致。
    'data-loading:pointer-events-none data-loading:opacity-50',
  ),
  sizes: {
    xs: 'size-4 [&_svg]:size-3',
    sm: 'size-6 [&_svg]:size-3.5',
    md: clsx(
      'size-7 [&_svg]:size-3.5',
      '[&_.lucide-search]:scale-90 [&_.lucide-list-filter]:scale-95 [&_.lucide-square-pen]:scale-97',
      '[&_.lucide-settings-2]:scale-x-115 [&_.lucide-settings-2]:scale-y-95 [&_.lucide-panel-right]:scale-x-105 [&_.lucide-panel-right]:scale-y-90',
    ),
    lg: 'size-8 [&_svg]:size-4',
  },
  variants: {
    surface: clsx(
      'inline-grid rounded-full bg-hub-bg-panel text-hub-fg-muted shadow-hub-sm',
      standardInteraction,
      'enabled:hover:bg-hub-bg-hover enabled:hover:text-hub-fg-control enabled:hover:shadow-hub-sm-hover enabled:active:bg-hub-bg-emphasized',
    ),
    ghost: clsx(
      'inline-grid rounded-full bg-transparent text-hub-fg-secondary',
      standardInteraction,
      'enabled:hover:bg-hub-bg-overlay-hover enabled:hover:text-hub-fg-title enabled:active:bg-hub-bg-muted',
    ),
    inline: clsx(
      'relative inline-flex justify-center rounded-(--hub-radius-compact) bg-transparent align-[-2.5px] text-hub-fg-faint',
      'duration-(--hub-duration-normal) disabled:cursor-default disabled:opacity-60',
      'enabled:cursor-pointer enabled:hover:bg-hub-bg-muted enabled:hover:text-hub-fg-strong',
      'before:absolute before:-inset-0.5 before:content-[""]',
    ),
  },
} as const;
