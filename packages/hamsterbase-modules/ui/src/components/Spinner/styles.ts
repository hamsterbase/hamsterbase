import { clsx } from 'clsx/lite';

export const spinnerStyles = {
  // keyframes 定义在同目录的 spinner.css；减少动态效果时停止旋转，保留静态图标。
  Root: clsx(
    'shrink-0',
    'animate-[hub-spin_var(--hub-duration-loop)_linear_infinite] motion-reduce:animate-none',
  ),
} as const;
