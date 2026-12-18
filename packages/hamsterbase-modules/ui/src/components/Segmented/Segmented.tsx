import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { segmentedStyles as styles } from './styles';

export interface SegmentedItem<T extends string = string> extends Omit<ComponentPropsWithRef<'button'>, 'value' | 'children' | 'role' | 'type'> {
  readonly value: T;
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly [attribute: `data-${string}`]: string | number | boolean | undefined;
}

export interface SegmentedProps<T extends string = string> extends Omit<ComponentPropsWithRef<'div'>, 'children' | 'onChange' | 'role'> {
  readonly items: readonly SegmentedItem<T>[];
  readonly value: NoInfer<T>;
  readonly onChange: (value: NoInfer<T>) => void;
  readonly disabled?: boolean;
}

/** 只管理切换条；面板的内容与挂载由调用方决定。 */
export function Segmented<T extends string>({ items, value, onChange, disabled, className, ...props }: SegmentedProps<T>) {
  const id = useId();
  const enabled = items.filter(item => !disabled && !item.disabled);
  const focusedValue = enabled.find(item => item.value === value)?.value ?? enabled[0]?.value;
  return <div {...props} role="tablist" aria-orientation="horizontal" className={clsx(styles.Root, className)}>
    {items.map(({ value: itemValue, label, icon, id: itemId, disabled: itemDisabled, className: itemClass, onClick, onKeyDown, ...button }, index) => (
      <button {...button} key={itemValue} id={itemId ?? `${id}-${index}`} type="button" role="tab"
        className={clsx(styles.Item, itemClass)} disabled={disabled || itemDisabled} aria-selected={value === itemValue}
        tabIndex={focusedValue === itemValue ? 0 : -1}
        onClick={event => { onClick?.(event); if (!event.defaultPrevented && itemValue !== value) onChange(itemValue); }}
        onKeyDown={event => {
          onKeyDown?.(event);
          if (event.defaultPrevented || event.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          const current = enabled.findIndex(item => item.value === itemValue);
          const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
          const forward = (event.key === 'ArrowRight') !== rtl;
          const next = event.key === 'Home' ? enabled[0] : event.key === 'End' ? enabled[enabled.length - 1]
            : enabled[(current + (forward ? 1 : -1) + enabled.length) % enabled.length];
          if (!next) return;
          if (next.value !== value) onChange(next.value);
          const nextIndex = items.findIndex(item => item.value === next.value);
          event.currentTarget.ownerDocument.getElementById(next.id ?? `${id}-${nextIndex}`)?.focus();
        }}>
        {icon}{label}
      </button>
    ))}
  </div>;
}
