// 输入框共用的边框、焦点与尺寸。
export const inputBase =
  'w-full border border-input-line bg-input font-ui text-ui-body text-ink placeholder:text-faint shadow-[var(--hb-panel-shadow)] ' +
  'transition-colors duration-100 hover:border-accent ' +
  'focus:outline-none focus:border-accent ' +
  'disabled:opacity-50 disabled:pointer-events-none';

export const input = {
  md: 'h-7 rounded-control px-2.5',
  lg: 'h-8 rounded-control px-2.5',
} as const;
