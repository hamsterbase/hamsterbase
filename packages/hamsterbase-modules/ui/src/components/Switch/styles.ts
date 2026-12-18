import { clsx } from 'clsx/lite';
import { peerFocusRing } from '../../utils/focus';

export const switchStyles = {
  Root: 'relative inline-flex h-5 w-7.5 flex-none align-middle',
  Input: 'peer absolute inset-0 z-(--hub-z-raised) m-0 size-full cursor-pointer opacity-0 disabled:cursor-default',
  Track: clsx(
    'pointer-events-none box-border flex size-full items-center rounded-full bg-hub-bg-inactive p-0.75',
    'transition-colors duration-(--hub-duration-normal) motion-reduce:transition-none',
    'peer-checked:bg-hub-primary-solid peer-disabled:opacity-50', peerFocusRing,
    'peer-[:enabled:hover:not(:checked)]:bg-hub-bg-inactive-hover peer-[:enabled:hover:checked]:bg-hub-primary-solid-hover',
    'peer-checked:[&>span]:translate-x-2.5',
    'peer-[:enabled:hover]:[&>span]:w-4 peer-[:enabled:hover:checked]:[&>span]:translate-x-2',
  ),
  Thumb: clsx(
    'block size-3.5 rounded-full bg-hub-primary-contrast',
    'transition-transform duration-(--hub-duration-normal) motion-reduce:transition-none',
  ),
} as const;
