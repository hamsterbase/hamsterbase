import type { ComponentPropsWithRef, CSSProperties, ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { segmentedStyles as styles } from './styles';

export interface SegmentedItem<T extends string = string>
  extends Omit<ComponentPropsWithRef<'button'>, 'value' | 'children' | 'role' | 'type'> {
  readonly value: T;
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly [attribute: `data-${string}`]: string | number | boolean | undefined;
}

export interface SegmentedProps<T extends string = string>
  extends Omit<ComponentPropsWithRef<'div'>, 'children' | 'onChange' | 'role'> {
  readonly items: readonly SegmentedItem<T>[];
  readonly value: NoInfer<T>;
  readonly onChange: (value: NoInfer<T>) => void;
  readonly disabled?: boolean;
  readonly classNames?: Partial<Record<keyof typeof styles, string>>;
}

/** 等宽单选按钮组。选项可切换设置或视图，内容由调用方渲染。 */
export function Segmented<T extends string>({ items, value, onChange, disabled, classNames, className, ...props }: SegmentedProps<T>) {
  const classes = { ...styles, ...classNames };
  const activeIndex = items.findIndex(item => item.value === value);
  const thumbStyle: CSSProperties = { transform: `translateX(calc(${activeIndex * 100}% * var(--hbm-inline-direction, 1)))` };

  return (
    <div {...props} role="group" className={clsx(classes.Root, className)}>
      {activeIndex >= 0 && <span aria-hidden="true" className={classes.Thumb} style={thumbStyle} />}
      {items.map(({ value: itemValue, label, icon, disabled: itemDisabled, className: itemClass, onClick, ...button }) => (
        <button
          {...button}
          key={itemValue}
          type="button"
          className={clsx(classes.Item, itemClass)}
          aria-pressed={itemValue === value}
          disabled={disabled || itemDisabled}
          onClick={event => {
            onClick?.(event);
            if (!event.defaultPrevented && itemValue !== value) onChange(itemValue);
          }}
        >
          {icon && <span className={classes.Icon} aria-hidden="true">{icon}</span>}
          <span className={classes.Label}>{label}</span>
        </button>
      ))}
    </div>
  );
}
