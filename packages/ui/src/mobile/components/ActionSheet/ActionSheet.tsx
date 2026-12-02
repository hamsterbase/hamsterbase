import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { actionSheetStyles as styles } from './styles';

export interface ActionSheetItem extends Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'onSelect' | 'type'> {
  readonly id: string;
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly danger?: boolean;
  readonly onSelect?: () => void;
  readonly [attribute: `data-${string}`]: string | number | boolean | undefined;
}

export interface ActionSheetProps extends Omit<ComponentPropsWithoutRef<'dialog'>, 'children' | 'open' | 'onClose'> {
  readonly open: boolean;
  readonly items: readonly ActionSheetItem[];
  readonly onClose: () => void;
}

export function ActionSheet({ open, items, onClose, className, onCancel, onClick, ...props }: ActionSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const owner = dialog.ownerDocument;
    const previousFocus = owner.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      // React 可能先卸载 dialog，此时浏览器已把焦点放回 body。
      if (owner.activeElement === owner.body && previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;
  const groups = [items.filter(item => !item.danger), items.filter(item => item.danger)];
  return (
    <dialog {...props} ref={ref} className={clsx(styles.Layer, className)}
      onCancel={event => {
        onCancel?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        onClick?.(event);
        if (!event.defaultPrevented && event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.Panel}>
        <div className={styles.Handle} aria-hidden="true" />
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
      </div>
    </dialog>
  );
}
