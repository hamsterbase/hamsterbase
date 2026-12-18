import type { ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { inputStyles as styles } from './styles';

export interface InputProps extends ComponentPropsWithRef<'input'> {}

export function Input({ className, type = 'text', ...props }: InputProps) {
  return <input {...props} type={type} className={clsx(styles.Base, styles.Input, className)} />;
}
