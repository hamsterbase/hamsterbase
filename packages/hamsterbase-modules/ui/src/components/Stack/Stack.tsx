import type { ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { stackStyles as styles } from './styles';

export type StackGap = keyof typeof styles.Gap;

export interface StackProps extends ComponentPropsWithRef<'div'> {
  readonly gap: StackGap;
}

export function Stack({ gap, className, ...props }: StackProps) {
  return <div {...props} className={clsx(styles.Root, styles.Gap[gap], className)} />;
}
