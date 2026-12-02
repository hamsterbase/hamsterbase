import { clsx } from 'clsx/lite';
import { focusRing } from '../../utils/focus';

export const segmentedStyles = {
  Root: 'relative -my-0.5 flex w-full items-center gap-0.5 bg-hub-bg-panel font-sans',
  Item: clsx(
    'relative m-0.5 flex h-7 min-w-0 flex-auto items-center justify-center gap-1.5 rounded-full border-(length:--hub-hairline) border-solid border-transparent px-3 py-1',
    'bg-hub-bg-panel font-sans text-hub-sm font-medium leading-[normal] whitespace-nowrap text-hub-fg-muted',
    'transition-[border,background-color,color] duration-(--hub-duration-normal)',
    "before:absolute before:-inset-0.5 before:content-['']",
    "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:shadow-hub-sm after:transition-shadow after:duration-(--hub-duration-normal) after:content-['']",
    'aria-selected:bg-hub-bg-selected aria-selected:text-hub-fg-title aria-selected:after:shadow-[0_0_0_var(--hub-hairline)_var(--hub-border-emphasized)]',
    '[&:not([aria-selected=true]):enabled:hover]:bg-hub-bg-hover-subtle [&:not([aria-selected=true]):enabled:hover]:text-hub-fg-control',
    '[&:not([aria-selected=true]):enabled:hover]:duration-0 [&:not([aria-selected=true]):enabled:hover]:after:duration-0',
    '[&:not([aria-selected=true]):enabled:hover]:after:shadow-hub-sm-hover',
    'focus:outline-none focus-visible:-outline-offset-1', focusRing,
    'disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:after:transition-none',
  ),
} as const;
