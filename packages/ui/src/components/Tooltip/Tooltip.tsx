import {
  cloneElement, useCallback, useId, useLayoutEffect, useRef, useState,
  type FocusEvent, type MouseEvent, type PointerEvent, type ReactElement, type ReactNode, type Ref,
} from 'react';
import { hidePopoverSafe, isTopLayerElement, showPopoverSafe } from '../../utils/popover';
import { registerTooltip, type TooltipHandle } from './coordinator';
import { computeTooltipLayout } from './layout';
import { tooltipStyles as styles } from './styles';

export interface TooltipProps {
  readonly children: ReactElement;
  readonly content: ReactNode;
  readonly shortcut?: readonly string[];
  readonly side?: 'top' | 'right' | 'bottom' | 'left';
  readonly align?: 'start' | 'center' | 'end';
  readonly disabled?: boolean;
}

/** 触发元素上会被合并的属性；其余属性原样保留。 */
interface TriggerProps {
  readonly ref?: Ref<Element>;
  readonly 'aria-describedby'?: string;
  readonly onPointerEnter?: (event: PointerEvent<Element>) => void;
  readonly onPointerLeave?: (event: PointerEvent<Element>) => void;
  readonly onPointerDown?: (event: PointerEvent<Element>) => void;
  readonly onPointerUp?: (event: PointerEvent<Element>) => void;
  readonly onPointerCancel?: (event: PointerEvent<Element>) => void;
  readonly onFocus?: (event: FocusEvent<Element>) => void;
  readonly onBlur?: (event: FocusEvent<Element>) => void;
  readonly onClick?: (event: MouseEvent<Element>) => void;
}

/** 先执行宿主原有的事件处理，再执行 Tooltip 的。 */
function chain<E>(host: ((event: E) => void) | undefined, own: (event: E) => void) {
  return (event: E) => {
    host?.(event);
    own(event);
  };
}

/** 触发器是否仍有可见部分：既要在视口内，也不能被祖先滚动容器完全裁剪。 */
function isVisible(node: Element, rect: DOMRect, viewport: { width: number; height: number }) {
  let top = Math.max(rect.top, 0);
  let left = Math.max(rect.left, 0);
  let bottom = Math.min(rect.bottom, viewport.height);
  let right = Math.min(rect.right, viewport.width);
  for (let ancestor: Element | null = node; ancestor && ancestor !== node.ownerDocument.documentElement; ancestor = ancestor.parentElement) {
    if (ancestor !== node) {
      const { overflowX, overflowY } = getComputedStyle(ancestor);
      if (overflowX !== 'visible' || overflowY !== 'visible') {
        const clip = ancestor.getBoundingClientRect();
        if (overflowY !== 'visible') { top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom); }
        if (overflowX !== 'visible') { left = Math.max(left, clip.left); right = Math.min(right, clip.right); }
      }
    }
    // Top-layer elements escape outer clipping, but can still clip their own descendants.
    if (isTopLayerElement(ancestor)) break;
  }
  return bottom > top && right > left;
}

export function Tooltip({ children, content, shortcut, side = 'bottom', align = 'center', disabled = false }: TooltipProps) {
  const trigger = useRef<Element | null>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const handle = useRef<TooltipHandle | null>(null);
  // Focus that follows a pointer press on the trigger is not keyboard focus.
  const pressing = useRef(false);
  const place = useRef<() => boolean>(() => false);
  const [open, setOpen] = useState(false);
  const [, setKeysVersion] = useState(0);
  const id = useId();
  const child = children as ReactElement<TriggerProps>;
  const host = child.props;
  const keys = shortcut?.length ? shortcut : undefined;

  const hostRef = host.ref;
  const ref = useCallback((node: Element | null) => {
    trigger.current = node;
    if (typeof hostRef === 'function') {
      const cleanup = hostRef(node);
      if (typeof cleanup === 'function') return () => { trigger.current = null; cleanup(); };
    } else if (hostRef) hostRef.current = node;
  }, [hostRef]);

  // Always position the popup; report whether the trigger is still inside the viewport.
  useLayoutEffect(() => {
    place.current = () => {
      const node = trigger.current;
      const panel = popup.current;
      if (!node || !panel) return false;
      const root = node.ownerDocument.documentElement;
      const viewport = { width: root.clientWidth, height: root.clientHeight };
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(panel);
      const layout = computeTooltipLayout({
        trigger: rect, panel: panel.getBoundingClientRect(), margin: parseFloat(style.marginTop) || 0,
        viewport, side, align, rtl: style.direction === 'rtl',
      });
      panel.dataset.side = layout.side;
      panel.style.top = `${layout.top}px`;
      panel.style.left = `${layout.left}px`;
      return isVisible(node, rect, viewport);
    };
  });
  useLayoutEffect(() => {
    const node = trigger.current;
    if (!node) return;
    const registered = registerTooltip(node.ownerDocument, {
      trigger: () => trigger.current,
      onOpenChange: setOpen,
      onKeysChange: () => setKeysVersion(version => version + 1),
      reposition: () => place.current(),
    });
    handle.current = registered;
    return () => {
      handle.current = null;
      registered.dispose();
    };
  }, []);
  useLayoutEffect(() => { handle.current?.setShortcut(!!keys); }, [!!keys]);
  useLayoutEffect(() => { handle.current?.setDisabled(disabled); }, [disabled]);
  // Show in the top layer, then measure and position before the first paint.
  useLayoutEffect(() => {
    const panel = popup.current;
    if (!open || !panel) return;
    showPopoverSafe(panel);
    place.current();
    const observer = new ResizeObserver(() => place.current());
    observer.observe(panel);
    return () => {
      observer.disconnect();
      hidePopoverSafe(panel);
    };
  }, [open]);
  // Side or align changed while open.
  useLayoutEffect(() => { if (open) place.current(); }, [side, align]);

  const describedBy = disabled ? host['aria-describedby']
    : [...new Set([...(host['aria-describedby']?.split(/\s+/).filter(Boolean) ?? []), id])].join(' ');
  const release = () => { pressing.current = false; };

  return <>
    {cloneElement(child, {
      ref,
      'aria-describedby': describedBy,
      onPointerEnter: chain(host.onPointerEnter, event => { if (event.pointerType !== 'touch') handle.current?.enter(); }),
      onPointerLeave: chain(host.onPointerLeave, () => { release(); handle.current?.leave(); }),
      onPointerDown: chain(host.onPointerDown, () => { pressing.current = true; }),
      onPointerUp: chain(host.onPointerUp, release),
      onPointerCancel: chain(host.onPointerCancel, release),
      onFocus: chain(host.onFocus, event => {
        if (!pressing.current && event.target.matches(':focus-visible')) handle.current?.focusIn();
      }),
      onBlur: chain(host.onBlur, event => {
        if (!event.currentTarget.contains(event.relatedTarget)) handle.current?.focusOut();
      }),
      onClick: chain(host.onClick, () => handle.current?.dismiss()),
    })}
    {!disabled && (
      <span ref={popup} id={id} role="tooltip" popover="manual" data-open={open || undefined} tabIndex={-1} className={styles.Popup}
        onPointerEnter={() => handle.current?.popupEnter()} onPointerLeave={() => handle.current?.popupLeave()}>
        <span className={styles.Content}>{content}</span>
        {keys && (
          <span className={styles.Keys}>
            {keys.map((key, index) => (
              <kbd key={index} className={styles.Kbd}
                data-pressed={(open && handle.current?.isPressed(key)) || undefined}>{key}</kbd>
            ))}
          </span>
        )}
      </span>
    )}
  </>;
}
