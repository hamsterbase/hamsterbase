import { useId, useState, type ComponentPropsWithRef } from 'react';
import { clsx } from 'clsx/lite';
import { ChevronsUpDown } from 'lucide-react';
import { SelectDialog, type SelectOption } from './SelectDialog';
import { selectStyles as styles } from './styles';

export interface SelectProps<T extends string = string>
  extends Omit<ComponentPropsWithRef<'button'>, 'value' | 'children' | 'type' | 'onChange' | 'aria-haspopup'> {
  readonly options: readonly SelectOption<T>[];
  readonly value: NoInfer<T>;
  readonly onChange: (value: NoInfer<T>) => void;
}

/** 显示当前值的紧凑按钮，点按后在居中弹层里单选。 */
export function Select<T extends string>({ options, value, onChange, id, className, onClick, ...props }: SelectProps<T>) {
  const fallbackId = useId();
  const triggerId = id ?? fallbackId;
  const valueId = `${fallbackId}-value`;
  const [open, setOpen] = useState(false);
  const selected = options.find(option => option.value === value);
  // 名称由标签和当前值组成；引用自身时，浏览器读取触发器的 aria-label。
  const labelledBy = props['aria-labelledby'] ?? (props['aria-label'] ? triggerId : undefined);
  return (
    <>
      <button {...props} id={triggerId} type="button" aria-haspopup="dialog"
        aria-labelledby={labelledBy && `${labelledBy} ${valueId}`} className={clsx(styles.Trigger, className)}
        onClick={event => {
          onClick?.(event);
          if (!event.defaultPrevented) setOpen(true);
        }}
      >
        <span id={valueId} className={styles.Value}>{selected?.label}</span>
        {selected?.meta != null && <span className={styles.Meta}>{selected.meta}</span>}
        <ChevronsUpDown size={13} strokeWidth={1.9} className={styles.Chevron} aria-hidden="true" />
      </button>
      {open && (
        <SelectDialog aria-label={props['aria-label']} aria-labelledby={props['aria-labelledby']}
          options={options} value={value} onChange={onChange} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
