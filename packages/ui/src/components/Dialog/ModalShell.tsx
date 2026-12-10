import {
  useCallback,
  useRef,
  type CSSProperties,
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { clsx } from 'clsx/lite';

export interface ModalShellProps extends Omit<ComponentPropsWithRef<'section'>, 'children'> {
  readonly open: boolean;
  readonly busy: boolean;
  readonly onDismiss?: () => void;
  readonly width?: number | string;
  readonly zIndex?: number;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly defaultLayerClassName: string;
  readonly defaultPanelClassName: string;
  readonly layerClassName?: string;
  readonly layerStyle?: CSSProperties;
  readonly children: ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** Dialog 与 ConfirmDialog 共用的模态外壳：遮罩、焦点进入与恢复、Tab 焦点循环、Escape 与遮罩关闭。 */
export function ModalShell({
  open,
  busy,
  onDismiss,
  width,
  zIndex,
  initialFocusRef,
  defaultLayerClassName,
  defaultPanelClassName,
  layerClassName,
  layerStyle,
  ref: hostRef,
  className,
  style,
  role = 'dialog',
  onKeyDown,
  children,
  ...props
}: ModalShellProps) {
  const panelRef = useRef<HTMLElement | null>(null);

  const attachPanel = useCallback(
    (element: HTMLElement | null) => {
      panelRef.current = element;
      const hostCleanup = typeof hostRef === 'function' ? hostRef(element) : undefined;
      if (hostRef && typeof hostRef !== 'function') hostRef.current = element;
      if (!element) return undefined;

      const previous =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const target = initialFocusRef?.current;
      if (target && element.contains(target)) {
        target.focus({ preventScroll: true });
      } else {
        element.focus({ preventScroll: true });
      }

      return () => {
        panelRef.current = null;
        if (typeof hostCleanup === 'function') hostCleanup();
        else if (typeof hostRef === 'function') hostRef(null);
        else if (hostRef) hostRef.current = null;
        if (previous?.isConnected) previous.focus({ preventScroll: true });
      };
    },
    [hostRef, initialFocusRef],
  );

  if (!open) return null;

  const resolvedLayerStyle = zIndex !== undefined ? { zIndex, ...layerStyle } : layerStyle;
  const resolvedPanelStyle = width !== undefined ? { width, ...style } : style;

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onDismiss?.();
      return;
    }

    if (event.key === 'Tab') {
      const panel = event.currentTarget;
      const focusables = [
        ...panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ].filter((el) => el.getClientRects().length > 0);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const active = panel.ownerDocument.activeElement;
      if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <div
      className={clsx(defaultLayerClassName, layerClassName)}
      style={resolvedLayerStyle}
      onMouseDown={(event) => {
        if (event.button === 0 && event.target === event.currentTarget && !busy) {
          onDismiss?.();
        }
      }}
    >
      <section
        {...props}
        ref={attachPanel}
        tabIndex={-1}
        role={role}
        aria-modal={props['aria-modal'] ?? true}
        style={resolvedPanelStyle}
        className={clsx(defaultPanelClassName, className)}
        onKeyDown={handleKeyDown}
      >
        {children}
      </section>
    </div>
  );
}
