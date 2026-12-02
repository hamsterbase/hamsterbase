import type { ComponentPropsWithRef, ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { Spinner } from '../Spinner/Spinner';
import { buttonStyles as styles } from './styles';

export type ButtonVariant = keyof typeof styles.variants;
export type ButtonSize = keyof typeof styles.sizes;

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly icon?: ReactNode;
  readonly loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  icon,
  loading = false,
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      // 加载中用 aria-disabled 代替 disabled，正在操作的按钮不丢失焦点；点击和表单提交在这里拦截。
      aria-busy={loading || props['aria-busy']}
      aria-disabled={loading || props['aria-disabled']}
      data-loading={loading || undefined}
      onClick={loading ? event => event.preventDefault() : onClick}
      className={clsx(
        styles.Root, styles.variants[variant], styles.sizes[size],
        variant !== 'link' && styles.frames[size], className,
      )}
    >
      {loading ? <Spinner className={styles.spinners[size]} /> : icon}
      {children}
    </button>
  );
}
