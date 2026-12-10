import { clsx } from 'clsx/lite';
import { peerFocusRing } from '../../utils/focus';

export const checkboxStyles = {
  Root: 'relative inline-flex size-3.5 flex-none align-middle',
  Input: clsx(
    'peer absolute inset-0 z-(--hub-z-raised) m-0 size-full cursor-pointer opacity-0',
    'disabled:cursor-default',
  ),
  Surface: clsx(
    'pointer-events-none box-border grid size-full place-items-center rounded-hub-sm border border-solid',
    'border-hub-border-strong bg-transparent text-hub-primary-contrast',
    'transition-colors duration-(--hub-duration-fast) ease-out motion-reduce:transition-none',
    'peer-checked:border-hub-primary-solid peer-checked:bg-hub-primary-solid',
    'peer-indeterminate:border-hub-primary-solid peer-indeterminate:bg-hub-primary-solid',
    'peer-[:enabled:hover]:border-hub-primary-solid-hover', peerFocusRing,
    'peer-disabled:opacity-50',
    'peer-[:checked:not(:indeterminate)]:[&>.hub-checkbox-check]:block',
    'peer-indeterminate:[&>.hub-checkbox-mixed]:block',
  ),
  Check: 'hub-checkbox-check hidden [grid-area:1/1]',
  Mixed: 'hub-checkbox-mixed hidden [grid-area:1/1]',
} as const;
