import { useId, useState } from 'react';
import { clsx } from 'clsx/lite';
import { Eye, EyeOff } from 'lucide-react';
import type { InputProps } from '../Input/Input';
import { passwordInputStyles as styles } from './styles';

export interface PasswordInputProps extends Omit<InputProps, 'type'> {
  readonly showLabel?: string;
  readonly hideLabel?: string;
}

export function PasswordInput({
  id: providedId, className, disabled, showLabel = '显示密码', hideLabel = '隐藏密码', ...props
}: PasswordInputProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const [visible, setVisible] = useState(false);
  return (
    <span className={clsx(styles.Root, disabled ? styles.Disabled : styles.Enabled, className)} aria-invalid={props['aria-invalid']}>
      <input {...props} id={id} type={visible ? 'text' : 'password'} disabled={disabled} className={styles.Input} />
      <button
        type="button" className={styles.Toggle}
        aria-label={visible ? hideLabel : showLabel} aria-controls={id} disabled={disabled}
        onClick={() => setVisible(current => !current)}
      >
        {visible ? <EyeOff aria-hidden="true" size={14} strokeWidth={1.7} /> : <Eye aria-hidden="true" size={14} strokeWidth={1.7} />}
      </button>
    </span>
  );
}
