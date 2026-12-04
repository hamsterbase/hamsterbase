import type { ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { switchStyles as styles } from './styles';

export interface SwitchProps
  extends Omit<ComponentPropsWithRef<'button'>, 'type' | 'role' | 'value' | 'children' | 'onChange' | 'aria-checked'> {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function Switch({ checked, onChange, onClick, className, ...props }: SwitchProps) {
  return (
    <button {...props} type="button" role="switch" aria-checked={checked} className={clsx(styles.Root, className)}
      onClick={event => {
        onClick?.(event);
        if (!event.defaultPrevented) onChange(!checked);
      }}
    >
      <span className={styles.Thumb} aria-hidden="true" />
    </button>
  );
}
