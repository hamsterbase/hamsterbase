import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { focusOnOpen, SheetLayer, type SheetLayerProps } from '../Sheet/SheetLayer';
import type { DataAttributes } from '../../utils/dataAttributes';
import { selectStyles as styles } from './styles';

export interface SelectOption<T extends string = string>
  extends Omit<ComponentPropsWithoutRef<'button'>, 'value' | 'children' | 'type' | 'aria-pressed'>, DataAttributes {
  readonly value: T;
  readonly label: ReactNode;
  readonly meta?: ReactNode;
}

interface SelectDialogProps<T extends string> extends Pick<SheetLayerProps, 'aria-label' | 'aria-labelledby' | 'onClose'> {
  readonly options: readonly SelectOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

/** Select 与 SettingsGroup 共用的居中单选弹层，打开时聚焦当前项。 */
export function SelectDialog<T extends string>({ options, value, onChange, onClose, ...props }: SelectDialogProps<T>) {
  return (
    <SheetLayer {...props} placement="center" className={styles.Layer} panelClassName={styles.Panel} onClose={onClose}>
      {options.map(({ value: optionValue, label, meta, className, onClick, ...button }) => (
        <button {...button} key={optionValue} type="button" aria-pressed={optionValue === value}
          ref={optionValue === value ? focusOnOpen : undefined} className={clsx(styles.Option, className)}
          onClick={event => {
            onClick?.(event);
            if (event.defaultPrevented) return;
            onClose();
            if (optionValue !== value) onChange(optionValue);
          }}
        >
          <span className={clsx(styles.Radio, optionValue === value && styles.RadioSelected)} aria-hidden="true" />
          <span className={styles.OptionLabel}>{label}</span>
          {meta != null && <span className={styles.Meta}>{meta}</span>}
        </button>
      ))}
    </SheetLayer>
  );
}
