import { clsx } from 'clsx/lite';

export const switchStyles = {
  // 轨道高 26px，伪元素把触控范围扩大到 44px。
  Root: clsx(
    'hbm:group/switch hbm:relative hbm:box-border hbm:inline-flex hbm:h-6.5 hbm:w-11 hbm:shrink-0 hbm:items-center hbm:rounded-full',
    'hbm:[border:0] hbm:bg-line hbm:p-0.5 hbm:aria-checked:bg-primary hbm:outline-none hbm:disabled:opacity-50',
    'hbm:after:absolute hbm:after:inset-x-0 hbm:after:-inset-y-2.25 hbm:after:content-[""]',
    'hbm:motion-safe:transition-colors hbm:motion-safe:duration-(--hbm-duration-enter)',
  ),
  Thumb: clsx(
    'hbm:size-5.5 hbm:rounded-full hbm:bg-primary-contrast hbm:shadow-sm',
    'hbm:group-aria-checked/switch:translate-x-4.5 hbm:rtl:group-aria-checked/switch:-translate-x-4.5',
    'hbm:motion-safe:transition-transform hbm:motion-safe:duration-(--hbm-duration-enter) hbm:motion-safe:ease-(--hbm-ease-out)',
  ),
} as const;
