import {
  useId,
  type CSSProperties,
  type ComponentPropsWithRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button } from '../Button/Button';
import { ModalShell } from '../Dialog/ModalShell';
import { confirmDialogStyles as styles } from './styles';

export interface ConfirmDialogProps
  extends Omit<ComponentPropsWithRef<'section'>, 'title' | 'children'> {
  readonly open?: boolean;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly error?: ReactNode;
  readonly confirmLabel: ReactNode;
  readonly cancelLabel?: ReactNode;
  readonly danger?: boolean;
  readonly loading?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly width?: number | string;
  readonly zIndex?: number;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly layerClassName?: string;
  readonly layerStyle?: CSSProperties;
}

export function ConfirmDialog({
  open = true,
  title,
  description,
  children,
  error,
  confirmLabel,
  cancelLabel = '取消',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
  width,
  zIndex,
  initialFocusRef,
  layerClassName,
  layerStyle,
  ...props
}: ConfirmDialogProps) {
  const id = useId();
  const titleId = title != null ? `${id}-title` : undefined;
  const descriptionId = description != null ? `${id}-description` : undefined;
  const hasError = error != null && error !== false && error !== '';

  return (
    <ModalShell
      {...props}
      open={open}
      busy={loading}
      onDismiss={onCancel}
      width={width}
      zIndex={zIndex}
      initialFocusRef={initialFocusRef}
      defaultLayerClassName={styles.Layer}
      defaultPanelClassName={styles.Panel}
      layerClassName={layerClassName}
      layerStyle={layerStyle}
      aria-labelledby={
        props['aria-labelledby'] ?? (props['aria-label'] ? undefined : titleId)
      }
      aria-describedby={props['aria-describedby'] ?? descriptionId}
    >
      {titleId != null && (
        <h2 id={titleId} className={styles.Title}>
          {title}
        </h2>
      )}
      {descriptionId != null && (
        <div id={descriptionId} className={styles.Description}>
          {description}
        </div>
      )}
      {children}
      {hasError && (
        <p role="alert" className={styles.Error}>
          {error}
        </p>
      )}
      <footer className={styles.Footer}>
        <Button variant="secondary" disabled={loading} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          loading={loading}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </footer>
    </ModalShell>
  );
}
