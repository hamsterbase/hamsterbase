import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { Input, type InputProps } from '../Input/Input';
import { PasswordInput, type PasswordInputProps } from '../PasswordInput/PasswordInput';
import { Textarea, type TextareaProps } from '../Textarea/Textarea';
import { formStyles as styles } from './styles';

interface FormItemBase {
  readonly id: string;
  readonly label: ReactNode;
  readonly col?: number;
  readonly description?: ReactNode;
  readonly error?: ReactNode;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly [attribute: `data-${string}`]: string | number | boolean | undefined;
}

type ControlProps<T> = Omit<T, keyof FormItemBase | 'type' | 'defaultValue' | 'children'>;

export type FormItem = FormItemBase & (
  | (ControlProps<InputProps> & {
      readonly type: 'input';
      readonly inputType?: 'text' | 'email' | 'url' | 'tel' | 'search' | 'number';
    })
  | (ControlProps<PasswordInputProps> & { readonly type: 'password' })
  | (ControlProps<TextareaProps> & { readonly type: 'textarea' })
);

export interface FormProps extends Omit<ComponentPropsWithRef<'form'>, 'children'> {
  readonly items: readonly FormItem[];
  readonly footer?: ReactNode;
}

/** 每项独立接收值与回调，校验和提交由调用方管理。 */
export function Form({ items, footer, className, ...props }: FormProps) {
  const formId = useId();
  return (
    <form {...props} className={clsx(styles.Root, className)}>
      {items.map(({ id, label, col = 24, description, error, ...item }) => {
        const controlId = `${formId}-${id}`;
        const descriptionId = description != null ? `${controlId}-description` : undefined;
        const hasError = error != null && error !== false && error !== '';
        const errorId = hasError ? `${controlId}-error` : undefined;
        const accessibility = {
          id: controlId,
          name: item.name ?? id,
          'aria-describedby': [item['aria-describedby'], descriptionId, errorId].filter(Boolean).join(' ') || undefined,
          'aria-invalid': hasError ? true : item['aria-invalid'],
        };
        let control: ReactNode;
        if (item.type === 'textarea') {
          const { type: _type, onChange, ...controlProps } = item;
          control = <Textarea {...controlProps} {...accessibility} onChange={event => onChange(event.currentTarget.value)} />;
        } else if (item.type === 'password') {
          const { type: _type, onChange, ...controlProps } = item;
          control = <PasswordInput {...controlProps} {...accessibility} onChange={event => onChange(event.currentTarget.value)} />;
        } else {
          const { type: _type, inputType, onChange, ...controlProps } = item;
          control = <Input {...controlProps} {...accessibility} type={inputType} onChange={event => onChange(event.currentTarget.value)} />;
        }
        return (
          <div key={id} data-form-field className={styles.Field}
            style={{ gridColumn: `span ${Number.isFinite(col) ? Math.max(1, Math.min(24, Math.trunc(col))) : 24}` }}>
            <label htmlFor={controlId} className={styles.Label}>
              {label}
            </label>
            {control}
            {descriptionId && <p id={descriptionId} className={styles.Description}>{description}</p>}
            {errorId && <p id={errorId} role="alert" className={styles.Error}>{error}</p>}
          </div>
        );
      })}
      {footer != null && <div className={styles.Footer}>{footer}</div>}
    </form>
  );
}
