import type { ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { switchStyles as styles } from './styles';

export interface SwitchProps extends Omit<ComponentPropsWithRef<'input'>, 'type' | 'role' | 'children' | 'onChange'> {
  readonly onChange?: (checked: boolean) => void;
}

export function Switch({ onChange, className, ...props }: SwitchProps) {
  return (
    <span className={styles.Root}>
      <input {...props} type="checkbox" role="switch" className={clsx(styles.Input, className)}
        onChange={event => onChange?.(event.currentTarget.checked)} />
      <span className={styles.Track} aria-hidden="true">
        <span className={styles.Thumb} />
      </span>
    </span>
  );
}
