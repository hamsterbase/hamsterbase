import { useId, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { X } from 'lucide-react';
import { bindSheetDrag } from './bindSheetDrag';
import { SheetHandle } from './SheetHandle';
import { SheetLayer, type SheetLayerProps } from './SheetLayer';
import { sheetStyles as styles } from './styles';

export interface SheetProps extends Omit<SheetLayerProps, 'title'> {
  readonly open: boolean;
  readonly title?: ReactNode;
  readonly action?: ReactNode;
  readonly closeLabel?: string;
}

/** 底部抽屉或居中弹层。有标题时从标题下拉，没有标题时从手柄下拉。 */
export function Sheet({
  open, title, action, closeLabel = '关闭', placement = 'bottom', dismissible = true, panelClassName, children, ...props
}: SheetProps) {
  const titleId = useId();
  if (!open) return null;
  const draggable = placement === 'bottom' && dismissible;
  return (
    <SheetLayer {...props} placement={placement} dismissible={dismissible}
      panelClassName={clsx(placement === 'center' && styles.Center, panelClassName)}
      aria-labelledby={props['aria-labelledby'] ?? (title != null && !props['aria-label'] ? titleId : undefined)}
    >
      {title != null ? (
        <header className={clsx(styles.Header, placement === 'bottom' && styles.BottomHeader)}>
          <button type="button" className={styles.Close} aria-label={closeLabel} disabled={!dismissible} onClick={props.onClose}>
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <h2 id={titleId} ref={draggable ? bindSheetDrag : undefined} className={clsx(styles.Title, draggable && styles.Drag)}>{title}</h2>
          {action != null && <div className={styles.HeaderAction}>{action}</div>}
        </header>
      ) : placement === 'bottom' && <SheetHandle disabled={!dismissible} />}
      <div className={styles.Body}>{children}</div>
    </SheetLayer>
  );
}
