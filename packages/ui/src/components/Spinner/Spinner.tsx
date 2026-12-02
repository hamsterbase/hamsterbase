import type { ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { LoaderCircle } from 'lucide-react';
import { spinnerStyles as styles } from './styles';

const SPINNER_SIZES = {
  sm: 14,
  md: 16,
  lg: 20,
} as const;

export type SpinnerSize = keyof typeof SPINNER_SIZES;

export interface SpinnerProps extends Omit<ComponentPropsWithRef<'svg'>, 'children'> {
  /** 预设尺寸；使用 className 中的宽高类时优先生效。 */
  readonly size?: SpinnerSize;
  /** 可选无障碍状态文案；传入后自动附加 role="status"，未传时作为纯装饰图标隐藏。 */
  readonly label?: string;
}

export function Spinner({
  size = 'md',
  label,
  strokeWidth = 1.8,
  className,
  ...props
}: SpinnerProps) {
  const decorative = label === undefined && props['aria-label'] === undefined && props['aria-labelledby'] === undefined;
  return (
    <LoaderCircle
      {...props}
      size={SPINNER_SIZES[size]}
      strokeWidth={strokeWidth}
      role={decorative ? props.role : (props.role ?? 'status')}
      aria-label={label ?? props['aria-label']}
      aria-hidden={decorative ? (props['aria-hidden'] ?? true) : undefined}
      className={clsx(styles.Root, className)}
    />
  );
}
