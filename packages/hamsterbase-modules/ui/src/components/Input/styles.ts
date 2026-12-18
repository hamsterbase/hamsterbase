import { clsx } from 'clsx/lite';

const frame = 'h-(--hub-row-height-md) rounded-(--hub-radius-md) border-(length:--hub-hairline) border-solid border-hub-border-control';
const focus = clsx(
  'focus-within:outline-1 focus-within:outline-solid focus-within:-outline-offset-1',
  'focus-within:outline-hub-focus-ring aria-invalid:focus-within:outline-hub-error-solid',
);

export const inputStyles = {
  Base: clsx(
    'box-border min-w-0 w-full bg-hub-bg-control font-sans text-hub-md font-normal text-hub-fg-title',
    'outline-none transition-colors duration-(--hub-duration-fast) motion-reduce:transition-none',
    'aria-invalid:border-hub-error-solid disabled:cursor-not-allowed disabled:opacity-50',
  ),
  Frame: frame,
  Focus: focus,
  Input: clsx(
    frame, focus, 'block px-3 py-1.5 placeholder:text-hub-fg-placeholder',
    'enabled:not-focus:not-aria-invalid:hover:border-hub-border-control-hover',
  ),
} as const;
