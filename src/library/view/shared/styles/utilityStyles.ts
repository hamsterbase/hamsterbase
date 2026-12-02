import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const utilityStyles = {
  EmptyIcon: 'mx-auto mb-4 text-faint',
  ErrorBox: cx(font.Ui, 'rounded-panel bg-danger/10 px-3 py-2 text-danger'),
  SuccessBox: cx(
    font.Ui,
    'flex items-center gap-2 rounded-panel bg-success/10 px-3 py-2 text-success',
  ),
} as const;
