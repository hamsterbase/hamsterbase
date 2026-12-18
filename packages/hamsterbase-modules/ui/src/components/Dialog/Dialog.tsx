import {
  useId,
  type CSSProperties,
  type ComponentPropsWithRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { X } from 'lucide-react';
import { Divider } from '../Divider/Divider';
import { IconButton } from '../IconButton/IconButton';
import { ModalShell } from './ModalShell';
import { dialogStyles as styles } from './styles';

export interface DialogProps
  extends Omit<ComponentPropsWithRef<'section'>, 'title' | 'children'> {
  readonly open?: boolean;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  readonly onClose?: () => void;
  readonly busy?: boolean;
  readonly showClose?: boolean;
  readonly closeLabel?: string;
  readonly width?: number | string;
  readonly dividers?: boolean;
  readonly zIndex?: number;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly layerClassName?: string;
  readonly layerStyle?: CSSProperties;
}

export function Dialog({
  open = true,
  title,
  description,
  children,
  footer,
  onClose,
  busy = false,
  showClose = true,
  closeLabel = '关闭',
  width,
  dividers = false,
  zIndex,
  initialFocusRef,
  layerClassName,
  layerStyle,
  ...props
}: DialogProps) {
  const id = useId();
  const titleId = title != null ? `${id}-title` : undefined;
  const descriptionId = description != null ? `${id}-description` : undefined;

  return (
    <ModalShell
      {...props}
      open={open}
      busy={busy}
      onDismiss={onClose}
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
      <header className={styles.Header}>
        {titleId != null && (
          <h2 id={titleId} className={styles.Title}>
            {title}
          </h2>
        )}
        {showClose && onClose != null ? (
          <IconButton
            variant="ghost"
            aria-label={closeLabel}
            disabled={busy}
            onClick={onClose}
          >
            <X size={15} aria-hidden />
          </IconButton>
        ) : null}
        {dividers ? <Divider edge="bottom" /> : null}
      </header>
      <div className={dividers ? styles.BodyDivided : styles.Body}>
        {descriptionId != null && (
          <div id={descriptionId} className={styles.Description}>
            {description}
          </div>
        )}
        {children}
      </div>
      {footer != null && (
        <footer className={dividers ? styles.FooterDivided : styles.Footer}>
          {dividers ? <Divider edge="top" /> : null}
          {footer}
        </footer>
      )}
    </ModalShell>
  );
}
