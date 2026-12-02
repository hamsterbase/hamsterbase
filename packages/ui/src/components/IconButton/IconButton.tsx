import type { ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { Spinner } from '../Spinner/Spinner';
import { iconButtonStyles as styles } from './styles';

export type IconButtonSize = keyof typeof styles.sizes;
export type IconButtonVariant = keyof typeof styles.variants;

export interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'aria-label' | 'aria-pressed'> {
  readonly 'aria-label': string;
  readonly pressed?: boolean;
  readonly size?: IconButtonSize;
  readonly variant?: IconButtonVariant;
  readonly loading?: boolean;
}

export function IconButton({
  className,
  size = 'md',
  type = 'button',
  variant = 'surface',
  pressed,
  loading = false,
  children,
  onClick,
  ...props
}: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      aria-pressed={pressed}
      // 与 Button 一致：加载中保留焦点，拦截点击，图标替换为加载图标。
      aria-busy={loading || props['aria-busy']}
      aria-disabled={loading || props['aria-disabled']}
      data-loading={loading || undefined}
      onClick={loading ? event => event.preventDefault() : onClick}
      className={clsx(styles.Root, styles.sizes[size], styles.variants[variant], className)}
    >
      {loading ? <Spinner /> : children}
    </button>
  );
}
