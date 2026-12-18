import { useCallback, useLayoutEffect, useRef, type ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { Check, Minus } from 'lucide-react';
import { checkboxStyles as styles } from './styles';

export interface CheckboxProps extends Omit<ComponentPropsWithRef<'input'>, 'type'> {
  readonly indeterminate?: boolean;
}

export function Checkbox({ indeterminate = false, className, ref, ...props }: CheckboxProps) {
  const input = useRef<HTMLInputElement>(null);
  // 组件自己需要 input 节点来设置 indeterminate，同时把节点交给调用方的 ref。
  const setInput = useCallback(
    (node: HTMLInputElement | null) => {
      input.current = node;
      if (typeof ref === 'function') return ref(node);
      if (ref) ref.current = node;
    },
    [ref],
  );
  useLayoutEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <span className={clsx(styles.Root, className)}>
      <input {...props} ref={setInput} type="checkbox" className={styles.Input} />
      <span className={styles.Surface} aria-hidden="true">
        <Check className={styles.Check} size={12} strokeWidth={2.5} />
        <Minus className={styles.Mixed} size={12} strokeWidth={2.5} />
      </span>
    </span>
  );
}
