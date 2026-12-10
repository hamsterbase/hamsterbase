import { clsx } from 'clsx/lite';
import { focusRing } from '../../utils/focus';

export const buttonStyles = {
  Root: clsx(
    'inline-flex items-center justify-center gap-1.5',
    'box-border select-none whitespace-nowrap rounded-full',
    'border-(length:--hub-hairline) border-solid border-transparent',
    'font-sans leading-[normal]',
    'transition-colors duration-(--hub-duration-normal) motion-reduce:transition-none',
    focusRing,
    'disabled:cursor-not-allowed disabled:opacity-50',
    // 加载中保留键盘焦点，但不响应指针，外观与禁用一致。
    'data-loading:pointer-events-none data-loading:opacity-50',
  ),
  variants: {
    primary: 'bg-hub-primary-solid text-hub-primary-contrast shadow-hub-xs enabled:hover:bg-hub-primary-solid-hover focus-visible:outline-offset-2',
    secondary: clsx(
      'relative bg-hub-bg-panel text-hub-fg-control focus-visible:outline-offset-0',
      'enabled:hover:bg-hub-bg-hover',
      'after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[""]',
      'after:shadow-hub-sm enabled:hover:after:shadow-hub-sm-hover',
    ),
    ghost: 'bg-transparent text-hub-fg-control enabled:hover:bg-hub-bg-hover focus-visible:outline-offset-0',
    danger: 'bg-hub-error-solid text-hub-error-contrast shadow-hub-xs enabled:hover:bg-hub-error-solid-hover focus-visible:outline-offset-2',
    'danger-ghost': 'bg-transparent text-hub-error-solid enabled:hover:bg-hub-error-solid/10 focus-visible:outline-offset-0',
    // 文字链接：无背景、外框和内边距，悬停时文字加深。
    link: 'bg-transparent font-normal text-hub-fg-muted enabled:hover:text-hub-fg-title focus-visible:outline-offset-2',
  },
  sizes: {
    sm: 'text-hub-sm',
    md: 'text-hub-sm',
    lg: 'text-hub-md',
  },
  // 按钮外框的高度、水平内边距与字重；文字链接只沿用字号。
  frames: {
    sm: 'h-6 px-2 font-medium',
    md: 'h-7 px-2.5 font-medium',
    lg: 'h-8 px-3 font-medium',
  },
  // 加载图标随字号缩放，与按钮内常用的图标同尺寸。
  spinners: {
    sm: 'size-3',
    md: 'size-3.25',
    lg: 'size-3.5',
  },
} as const;
