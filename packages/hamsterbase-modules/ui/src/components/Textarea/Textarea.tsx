import type { ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { textareaStyles as styles } from './styles';

export interface TextareaProps extends ComponentPropsWithRef<'textarea'> {}

export function Textarea({ className, rows = 3, ...props }: TextareaProps) {
  return <textarea {...props} rows={rows} className={clsx(styles.Root, className)} />;
}
