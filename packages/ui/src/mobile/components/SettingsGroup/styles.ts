import { clsx } from 'clsx/lite';
import { rowStyles } from '../../utils/rowStyles';

const icon = 'hbm:inline-flex hbm:shrink-0';

export const settingsGroupStyles = {
  GroupTitle: 'hbm:m-0 hbm:mb-1.5 hbm:px-4 hbm:text-xs hbm:font-medium hbm:text-muted-fg hbm:wrap-anywhere',
  Group: clsx(rowStyles.Group, 'hbm:text-md hbm:text-fg'),
  Row: clsx(rowStyles.Row, 'hbm:py-2.5 hbm:no-underline'),
  Interactive: rowStyles.Interactive,
  Default: rowStyles.Default,
  Danger: rowStyles.Danger,
  Action: 'hbm:text-primary',
  Text: 'hbm:flex hbm:min-w-0 hbm:grow hbm:flex-col hbm:gap-0.5',
  Title: 'hbm:wrap-anywhere',
  Description: 'hbm:text-sm hbm:text-muted-fg hbm:wrap-anywhere',
  Value: 'hbm:min-w-0 hbm:text-end hbm:text-muted-fg hbm:wrap-anywhere',
  Trailing: 'hbm:inline-flex hbm:min-w-0 hbm:max-w-[60%] hbm:shrink-0 hbm:items-center hbm:gap-1 hbm:text-muted-fg',
  ShortValue: 'hbm:min-w-0 hbm:truncate',
  Icon: clsx(icon, 'hbm:text-faint'),
  DangerIcon: clsx(icon, 'hbm:text-danger'),
  Spinner: clsx(icon, 'hbm:text-faint hbm:motion-safe:animate-[hbm-spin_1s_linear_infinite]'),
} as const;
