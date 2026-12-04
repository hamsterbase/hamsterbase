import { useId, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { focusOnOpen, SheetLayer, type SheetLayerProps } from '../Sheet/SheetLayer';
import type { DataAttributes } from '../../utils/dataAttributes';
import { confirmDialogStyles as styles } from './styles';

export interface ConfirmDialogProps
  extends Omit<SheetLayerProps, 'title' | 'children' | 'placement' | 'dismissible' | 'panelClassName' | 'onClose'> {
  readonly open: boolean;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly confirmLabel: ReactNode;
  readonly cancelLabel?: ReactNode;
  readonly layout?: 'stacked' | 'inline';
  readonly danger?: boolean;
  readonly loading?: boolean;
  readonly confirmButtonProps?: DataAttributes;
  readonly cancelButtonProps?: DataAttributes;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** 居中确认弹层。打开时聚焦取消，避免回车误触。 */
export function ConfirmDialog({
  open, title, description, confirmLabel, cancelLabel = '取消', layout = 'stacked', danger = false, loading = false,
  confirmButtonProps, cancelButtonProps, onConfirm, onCancel, ...props
}: ConfirmDialogProps) {
  const id = useId();
  if (!open) return null;
  const descriptionId = description != null ? `${id}-description` : undefined;
  return (
    <SheetLayer {...props} placement="center" dismissible={!loading} panelClassName={styles.Panel} onClose={onCancel}
      aria-labelledby={props['aria-labelledby'] ?? (props['aria-label'] ? undefined : id)}
      aria-describedby={props['aria-describedby'] ?? descriptionId}
    >
      <h2 id={id} className={styles.Title}>{title}</h2>
      {descriptionId && <div id={descriptionId} className={styles.Description}>{description}</div>}
      <div className={clsx(styles.Actions, styles.Layouts[layout])}>
        <button {...confirmButtonProps} type="button" disabled={loading} onClick={onConfirm}
          className={clsx(styles.Button, danger ? styles.Danger : styles.Primary)}>{confirmLabel}</button>
        <button {...cancelButtonProps} type="button" disabled={loading} onClick={onCancel} ref={focusOnOpen}
          className={clsx(styles.Button, styles.Cancel)}>{cancelLabel}</button>
      </div>
    </SheetLayer>
  );
}
