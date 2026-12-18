import {
  cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentPropsWithRef, type ComponentPropsWithoutRef, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode,
} from 'react';
import { clsx } from 'clsx/lite';
import { hidePopoverSafe, isPopoverOpen, showPopoverSafe, supportsNativePopover } from '../../utils/popover';
import { Divider } from '../Divider/Divider';
import { menuStyles as styles } from './styles';

interface MenuActionBase {
  readonly id: string;
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  readonly closeOnSelect?: boolean;
  readonly [attribute: `data-${string}`]: string | number | boolean | undefined;
}
type NativeItem<T> = Omit<T, keyof MenuActionBase | 'type' | 'children' | 'onClick' | 'onSelect' | 'role'>;

export type MenuItem =
  | (MenuActionBase & NativeItem<ComponentPropsWithRef<'button'>> & {
      readonly type?: 'item';
      readonly href?: never;
      readonly onSelect?: (event: MouseEvent<HTMLButtonElement>) => void;
    })
  | (MenuActionBase & NativeItem<ComponentPropsWithRef<'a'>> & {
      readonly type: 'link';
      readonly href: string;
      readonly onSelect?: (event: MouseEvent<HTMLAnchorElement>) => void;
    })
  | { readonly id: string; readonly type: 'separator' };

export interface MenuProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children' | 'role'> {
  readonly children: ReactElement<ComponentPropsWithRef<'button'>>;
  readonly items: readonly MenuItem[];
  readonly header?: ReactNode;
  readonly size?: 'default' | 'small';
  readonly align?: 'start' | 'center' | 'end';
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly disabled?: boolean;
}

/** 纯操作列表使用 menu；带自定义交互区时使用非模态 dialog。 */
export function Menu({
  children, items, header, size = 'default', align = 'start', open: controlledOpen, defaultOpen = false,
  onOpenChange, disabled = false, id: suppliedId, className, onKeyDown, onToggle, onBlur, ...props
}: MenuProps) {
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  const trigger = useRef<HTMLButtonElement | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? internalOpen;
  const withHeader = header != null && header !== false;
  const inactive = disabled || children.props.disabled;
  const initialFocus = useRef<'first' | 'last' | undefined>(undefined);
  const hostRef = children.props.ref;
  const triggerRef = useCallback((node: HTMLButtonElement | null) => {
    trigger.current = node;
    const cleanup = typeof hostRef === 'function' ? hostRef(node) : undefined;
    if (hostRef && typeof hostRef !== 'function') hostRef.current = node;
    return () => {
      trigger.current = null;
      if (typeof cleanup === 'function') cleanup();
      else if (typeof hostRef === 'function') hostRef(null);
      else if (hostRef) hostRef.current = null;
    };
  }, [hostRef]);
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    if (next !== open) onOpenChange?.(next);
  };
  const close = (restoreFocus = true) => {
    hidePopoverSafe(popup.current);
    if (restoreFocus && trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
    setOpen(false);
  };
  const focusAction = (edge: 'first' | 'last') => {
    const panel = popup.current!;
    const targets = Array.from(panel.querySelectorAll<HTMLElement>(
      '[data-menu-action]:not(:disabled):not([aria-disabled=true])',
    ));
    (edge === 'last' ? targets[targets.length - 1] ?? panel : targets[0] ?? panel).focus();
  };
  const openMenu = (focus?: 'first' | 'last') => {
    if (open && focus) { focusAction(focus); return; }
    initialFocus.current = focus;
    setOpen(true);
  };
  const place = () => {
    const panel = popup.current;
    const button = trigger.current;
    if (!panel || !button) return;
    const style = getComputedStyle(panel);
    const gutter = parseFloat(style.getPropertyValue('--hub-menu-gutter')) || 0;
    const gap = parseFloat(style.getPropertyValue('--hub-popup-gap')) || 0;
    const viewport = panel.ownerDocument.documentElement;
    panel.style.maxHeight = `${Math.max(0, viewport.clientHeight - 2 * gutter)}px`;
    const rect = button.getBoundingClientRect();
    const bounds = panel.getBoundingClientRect();
    const start = style.direction === 'rtl' ? align === 'end' : align === 'start';
    const left = align === 'center' ? rect.left + (rect.width - bounds.width) / 2 : start ? rect.left : rect.right - bounds.width;
    const below = rect.bottom + gap;
    const above = rect.top - gap - bounds.height;
    const top = below + bounds.height <= viewport.clientHeight - gutter || above < gutter ? below : above;
    panel.style.left = `${Math.max(gutter, Math.min(left, viewport.clientWidth - bounds.width - gutter))}px`;
    panel.style.top = `${Math.max(gutter, Math.min(top, viewport.clientHeight - bounds.height - gutter))}px`;
  };
  const placeRef = useRef(place);
  const closeRef = useRef(close);
  useLayoutEffect(() => { placeRef.current = place; closeRef.current = close; if (open && !inactive) place(); });
  useLayoutEffect(() => {
    const panel = popup.current!;
    if (!open || inactive) {
      if (isPopoverOpen(panel)) {
        const active = panel.ownerDocument.activeElement;
        if (panel.contains(active) || active === panel.ownerDocument.body) trigger.current?.focus({ preventScroll: true });
        hidePopoverSafe(panel);
      }
      return;
    }
    showPopoverSafe(panel);
    placeRef.current();
    const focus = initialFocus.current ?? (withHeader ? undefined : 'first');
    initialFocus.current = undefined;
    if (focus) focusAction(focus);
    const observer = new ResizeObserver(() => placeRef.current());
    observer.observe(panel);
    if (trigger.current) observer.observe(trigger.current);
    return () => observer.disconnect();
  }, [open, inactive]);
  useEffect(() => {
    if (!open || inactive) return;
    const dismiss = () => closeRef.current(false);
    const scroll = (event: Event) => { if (!popup.current?.contains(event.target as Node)) dismiss(); };
    const pointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (popup.current?.contains(target) || trigger.current?.contains(target))) return;
      dismiss();
    };
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', scroll, true);
    if (!supportsNativePopover()) document.addEventListener('pointerdown', pointerDown, true);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', scroll, true);
      if (!supportsNativePopover()) document.removeEventListener('pointerdown', pointerDown, true);
    };
  }, [open, inactive]);

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (!withHeader && event.key === 'Tab') {
      close();
    } else if (!withHeader && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const targets = Array.from(popup.current!.querySelectorAll<HTMLElement>(
        '[data-menu-action]:not(:disabled):not([aria-disabled=true])',
      ));
      const current = targets.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? targets.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + targets.length) % targets.length;
      targets[next]?.focus();
    }
  };

  return <>
    {cloneElement(children, {
      ref: triggerRef, type: children.props.type ?? 'button', disabled: inactive,
      'aria-haspopup': withHeader ? 'dialog' : 'menu', 'aria-expanded': open && !inactive, 'aria-controls': id,
      onClick: event => {
        children.props.onClick?.(event);
        if (!event.defaultPrevented && !inactive) {
          if (open) close(); else openMenu();
        }
      },
      onKeyDown: event => {
        children.props.onKeyDown?.(event);
        if (event.defaultPrevented || inactive || event.nativeEvent.isComposing) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          openMenu(event.key === 'ArrowUp' ? 'last' : 'first');
        } else if (event.key === 'Escape' && open) {
          event.preventDefault(); event.stopPropagation(); close();
        }
      },
    })}
    <div {...props} id={id} ref={popup} popover="auto" hidden={!supportsNativePopover() && (!open || inactive)} role={withHeader ? 'dialog' : 'menu'} tabIndex={-1}
      aria-label={props['aria-label'] ?? children.props['aria-label']}
      className={clsx(styles.Popup, styles.Size[size], className)} onKeyDown={keyDown}
      onToggle={event => { onToggle?.(event); if (event.newState === 'closed') setOpen(false); }}
      onBlur={event => {
        onBlur?.(event);
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) close(false);
      }}>
      <div className={withHeader ? styles.Content : undefined} role={withHeader ? 'group' : undefined}
        aria-label={withHeader ? props['aria-label'] : undefined}>
        {header}
        <div className={clsx(styles.Items, withHeader && styles.AfterHeader)}>
          {withHeader && <Divider edge="top" inset={8} />}
          {items.map(item => {
            if (item.type === 'separator') return <div key={item.id} role="separator"><Divider inset={size === 'small' ? 8 : 14} className={styles.Separator} /></div>;
            const { id: itemId, type: _type, label, icon, danger, disabled: itemDisabled, closeOnSelect = true, className: itemClassName, ...control } = item;
            const itemClass = clsx(styles.Item, styles.Row[size], danger ? styles.Danger : styles.Text[size], itemClassName);
            const content = <>{icon}<span>{label}</span></>;
            if (control.href !== undefined) {
              const { onSelect, ...link } = control;
              return <a {...link} key={itemId} data-menu-action="" role={withHeader ? undefined : 'menuitem'}
                className={itemClass} aria-disabled={itemDisabled || undefined} tabIndex={itemDisabled ? -1 : withHeader ? undefined : -1}
                onClick={event => {
                  if (itemDisabled) { event.preventDefault(); return; }
                  if (closeOnSelect) close();
                  onSelect?.(event);
                }}>{content}</a>;
            }
            const { onSelect, href: _href, ...button } = control;
            return <button {...button} key={itemId} type="button" data-menu-action="" role={withHeader ? undefined : 'menuitem'}
              className={itemClass} disabled={itemDisabled} tabIndex={withHeader ? undefined : -1}
              onClick={event => { if (closeOnSelect) close(); onSelect?.(event); }}>{content}</button>;
          })}
        </div>
      </div>
    </div>
  </>;
}
