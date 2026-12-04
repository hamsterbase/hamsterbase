import { clsx } from 'clsx/lite';

export const confirmDialogStyles = {
  Panel: 'hbm:max-w-90 hbm:p-4.5',
  Title: 'hbm:m-0 hbm:text-md hbm:font-semibold hbm:wrap-anywhere',
  Description: 'hbm:mt-1 hbm:text-sm hbm:text-muted-fg hbm:wrap-anywhere',
  Actions: 'hbm:mt-4 hbm:flex hbm:gap-2.5',
  Layouts: {
    stacked: 'hbm:flex-col',
    // 取消在左、确认在右；放不下时换行，顺序与 stacked 一致。
    inline: 'hbm:flex-row-reverse hbm:flex-wrap hbm:*:min-w-fit hbm:*:flex-1',
  },
  Button: clsx(
    'hbm:box-border hbm:min-h-(--hbm-touch-size) hbm:rounded-full hbm:[border:0] hbm:px-3 hbm:py-2',
    'hbm:[font-family:inherit] hbm:text-md hbm:font-medium hbm:outline-none hbm:disabled:opacity-50',
  ),
  Primary: 'hbm:bg-primary hbm:text-primary-contrast hbm:enabled:active:opacity-88',
  Danger: 'hbm:bg-[color-mix(in_srgb,var(--hbm-fg-danger)_10%,var(--hbm-bg-panel))] hbm:text-danger hbm:enabled:active:opacity-88',
  Cancel: 'hbm:bg-muted hbm:text-fg hbm:enabled:active:bg-pressed',
} as const;
