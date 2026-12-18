import { clsx } from 'clsx/lite';

// 1px 的线在热区内水平居中。
const line = 'pointer-events-none absolute inset-y-0 left-[calc((var(--hub-hit-area)_-_1px)_/_2)]';

export const resizeHandleStyles = {
  Root: clsx(
    'group/resize absolute z-(--hub-z-raised) w-(--hub-hit-area) touch-none select-none cursor-col-resize outline-none',
  ),
  edges: {
    left: 'left-[calc(var(--hub-hit-area)_/_-2)]',
    right: 'right-[calc(var(--hub-hit-area)_/_-2)]',
  },
  Line: clsx(line, '[&]:bg-hub-border-control'),
  Feedback: clsx(
    line,
    'w-px origin-left scale-x-50 overflow-hidden bg-hub-border-control opacity-0',
    '[mask-image:linear-gradient(transparent,black_10%,black_90%,transparent)]',
    'transition-opacity duration-(--hub-duration-slow) ease-in-out motion-reduce:transition-none',
    'group-hover/resize:opacity-100 group-data-[dragging=true]/resize:opacity-100',
    'group-focus-visible/resize:opacity-100',
  ),
  Gradient: clsx(
    'absolute -top-1/2 left-0 h-[200%] w-full bg-hub-fg',
    '[mask-image:linear-gradient(transparent_5%,black_40%,black_60%,transparent_95%)]',
  ),
  DragShield: 'fixed inset-0 z-(--hub-z-overlay) cursor-col-resize',
} as const;
