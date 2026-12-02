import { cx } from '@/base/styles/cx';
import { typography as font } from '@/base/styles/typography';

export const titleDescriptionStyles = {
  Root: 'flex flex-col gap-1.5',
  Title: cx('m-0', font.PageTitle, 'text-ink'),
  Description: cx(font.Ui, 'm-0 max-w-[470px] text-muted'),
} as const;
