import { clsx } from 'clsx/lite';

/** ActionSheet 与 SettingsGroup 共用的圆角分组和行。 */
export const rowStyles = {
  Group: 'hbm:flex hbm:flex-col hbm:overflow-hidden hbm:rounded-(--hbm-radius-lg) hbm:bg-muted',
  Row: clsx(
    'hbm:flex hbm:w-full hbm:min-h-(--hbm-row-height) hbm:items-center hbm:justify-between hbm:gap-3',
    'hbm:box-border hbm:[border:0] hbm:not-first:[border-top:1px_solid_var(--hbm-bg-panel)] hbm:bg-transparent hbm:px-4',
    'hbm:text-start hbm:[font:inherit]',
  ),
  Interactive: 'hbm:not-disabled:active:bg-pressed hbm:outline-none hbm:disabled:opacity-50',
  Default: 'hbm:text-fg',
  Danger: 'hbm:text-danger',
} as const;
