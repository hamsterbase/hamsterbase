import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const utilityStyles = {
  ErrorBox: cx(
    font.UiSmall,
    'mt-4 shrink-0 rounded-[10px] border-[0.5px] border-line bg-surface-alt px-3.5 py-2.5 text-danger',
  ),
} as const;
