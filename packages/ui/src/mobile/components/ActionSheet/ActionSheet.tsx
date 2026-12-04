import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { SheetHandle } from '../Sheet/SheetHandle';
import { SheetLayer } from '../Sheet/SheetLayer';
import type { DataAttributes } from '../../utils/dataAttributes';
import { actionSheetStyles as styles } from './styles';

export interface ActionSheetItem
  extends Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'onSelect' | 'type'>, DataAttributes {
  readonly id: string;
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly danger?: boolean;
  readonly onSelect?: () => void;
}

export interface ActionSheetProps extends Omit<ComponentPropsWithoutRef<'dialog'>, 'children' | 'open' | 'onClose'> {
  readonly open: boolean;
  readonly items: readonly ActionSheetItem[];
  readonly onClose: () => void;
}

export function ActionSheet({ open, items, onClose, ...props }: ActionSheetProps) {
  if (!open) return null;
  const groups = [items.filter(item => !item.danger), items.filter(item => item.danger)];
  return (
    <SheetLayer {...props} onClose={onClose}>
      <SheetHandle />
      <div className={styles.Groups}>
        {groups.map((group, index) => group.length > 0 && (
          <div className={styles.Group} key={index}>
            {group.map(({ id, label, icon, danger, onSelect, onClick, className, ...button }) => (
              <button
                {...button}
                key={id}
                type="button"
                className={clsx(styles.Action, danger ? styles.Danger : styles.Default, className)}
                onClick={event => {
                  onClick?.(event);
                  if (event.defaultPrevented) return;
                  onClose();
                  onSelect?.();
                }}
              >
                <span>{label}</span>
                {icon && <span className={styles.Icon} aria-hidden="true">{icon}</span>}
              </button>
            ))}
          </div>
        ))}
      </div>
    </SheetLayer>
  );
}
