import { clsx } from 'clsx/lite';
import { rowStyles } from '../../utils/rowStyles';

export const actionSheetStyles = {
  Groups: 'hbm:flex hbm:flex-col hbm:gap-3 hbm:text-md hbm:[font-weight:450]',
  Group: rowStyles.Group,
  Action: clsx(rowStyles.Row, rowStyles.Interactive, 'hbm:py-0'),
  Default: rowStyles.Default,
  Danger: rowStyles.Danger,
  Icon: 'hbm:inline-flex hbm:shrink-0 hbm:opacity-88',
} as const;
