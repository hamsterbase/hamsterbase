import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type ComponentPropsWithoutRef, type KeyboardEvent, type MouseEvent, type ReactNode, type ToggleEvent,
} from 'react';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { clsx } from 'clsx/lite';
import { hidePopoverSafe, showPopoverSafe, supportsNativePopover } from '../../utils/popover';
import { computeMenuLayout, readMenuMetrics, type MenuMetrics } from './layout';
import { selectStyles as styles } from './styles';
import { useScrollAffordance } from './useScrollAffordance';
import { useSelectValue } from './useSelectValue';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
}
export interface SelectProps
  extends Omit<ComponentPropsWithoutRef<'button'>, 'value' | 'defaultValue' | 'onChange' | 'children' | 'size'> {
  readonly options: readonly SelectOption[];
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onValueChange?: (value: string) => void;
  readonly size?: 'small' | 'default';
  readonly placement?: 'auto' | 'bottom';
  readonly placeholder?: string;
  readonly name?: string;
}

/** Closed: only these keys open the menu; everything else (Escape, Tab, shortcuts) bubbles to the host. */
const OPEN_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Enter', ' ']);
/** Open: keys the menu handles and stops from reaching the host. */
const MENU_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape']);
const AFFORDANCES = [
  { side: 'top', className: styles.ScrollTop, Icon: ChevronUp },
  { side: 'bottom', className: styles.ScrollBottom, Icon: ChevronDown },
] as const;

function OptionContent({ icon, label }: { icon?: ReactNode; label: string }) {
  return <>
    {icon && <span className={styles.Icon}>{icon}</span>}
    <span className={styles.Label}>{label}</span>
  </>;
}

export function Select({
  options, value, defaultValue, onValueChange, size = 'default', placement = 'auto', placeholder = '请选择',
  name, disabled, className, onKeyDown, onClick, ...props
}: SelectProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const metrics = useRef<MenuMetrics | undefined>(undefined);
  const { current, commit } = useSelectValue({ value, defaultValue, onValueChange, trigger, form: props.form });
  const scroll = useScrollAffordance(list);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const selected = options.findIndex(option => option.value === current);
  const selectedOption = options[selected];
  const inactive = disabled || !options.length;
  const enabled = options.map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0);
  // Content key: equivalent inline arrays keep the open menu as is; real content changes lay it out again.
  const content = options.map(option => [option.value, option.label, option.disabled ? 1 : 0].join('\u0000')).join('\u0001');

  const markClosed = () => {
    scroll.stop();
    setOpen(false);
  };
  const close = (restoreFocus = true) => {
    markClosed();
    hidePopoverSafe(popup.current);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  };
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    commit(option.value);
    close();
  };
  /** Highlight a row and scroll it clear of the scroll affordances. */
  const move = (index: number) => {
    setActive(index);
    const node = list.current;
    const item = node?.children[index] as HTMLElement | undefined;
    if (!node || !item) return;
    const edge = metrics.current?.affordance ?? 0;
    const top = item.offsetTop;
    if (top < node.scrollTop + edge) node.scrollTop = Math.max(0, top - edge);
    else if (top + item.offsetHeight > node.scrollTop + node.clientHeight - edge) {
      node.scrollTop = top + item.offsetHeight - node.clientHeight + edge;
    }
    scroll.update();
  };
  const keyDown = (event: KeyboardEvent) => {
    const { key } = event;
    if (!open) {
      if (OPEN_KEYS.has(key)) { event.preventDefault(); setOpen(true); }
      return;
    }
    if (key === 'Tab') { close(); return; }
    if (!MENU_KEYS.has(key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === 'Escape') close();
    else if (key === 'Enter' || key === ' ') choose(active);
    else if (key === 'Home') move(enabled[0] ?? -1);
    else if (key === 'End') move(enabled[enabled.length - 1] ?? -1);
    else {
      const next = enabled.indexOf(active) + (key === 'ArrowDown' ? 1 : -1);
      move(enabled[Math.max(0, Math.min(enabled.length - 1, next))] ?? -1);
    }
  };
  const onTriggerClick = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    if (open) close();
    else setOpen(true);
  };
  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(event);
    if (!event.defaultPrevented) keyDown(event);
  };
  const onPopupToggle = (event: ToggleEvent<HTMLDivElement>) => {
    if (event.newState === 'closed') markClosed();
  };

  // Lay out when the menu opens or its content changes. Parent re-renders with an equivalent inline
  // options array must not reset highlight or scroll.
  useLayoutEffect(() => {
    if (!open || inactive) return;
    const panel = popup.current!;
    const viewport = list.current!;
    showPopoverSafe(panel);
    // Reset to the natural size before measuring.
    panel.style.visibility = 'hidden';
    panel.style.width = '';
    viewport.style.maxHeight = '';
    viewport.scrollTop = 0;
    const initial = selectedOption && !selectedOption.disabled ? selected : enabled[0] ?? -1;
    setActive(initial);
    metrics.current = readMenuMetrics(panel);
    const item = viewport.children[Math.max(0, initial)] as HTMLElement | undefined;
    const panelRect = panel.getBoundingClientRect();
    const layout = computeMenuLayout({
      placement,
      trigger: trigger.current!.getBoundingClientRect(),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      metrics: metrics.current,
      panelWidth: panelRect.width,
      borderHeight: panelRect.height - viewport.getBoundingClientRect().height,
      contentHeight: viewport.scrollHeight,
      row: item && { top: item.offsetTop, height: item.offsetHeight, hasNext: !!item.nextElementSibling },
    });
    panel.dataset.placement = layout.placement;
    panel.style.top = `${layout.top}px`;
    panel.style.left = `${layout.left}px`;
    panel.style.width = `${layout.width}px`;
    viewport.style.maxHeight = `${layout.maxHeight}px`;
    viewport.scrollTop = layout.scrollTop;
    panel.style.visibility = '';
    panel.focus({ preventScroll: true });
    scroll.update();
    return scroll.stop;
  }, [open, inactive, content, placement]);
  // Close on resize or when scrolling can move the trigger.
  useEffect(() => {
    const anchor = trigger.current;
    if (!open || inactive || !anchor) return;
    const dismiss = () => close(false);
    const onScroll = ({ target }: Event) => {
      // An unrelated scroll, such as one caused by an input losing focus, leaves the trigger in place.
      if (target === window || (target instanceof Node && target.contains(anchor))) dismiss();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (popup.current?.contains(target) || trigger.current?.contains(target))) return;
      dismiss();
    };
    window.addEventListener('resize', dismiss);
    window.addEventListener('scroll', onScroll, true);
    if (!supportsNativePopover()) document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('scroll', onScroll, true);
      if (!supportsNativePopover()) document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open, inactive]);
  useEffect(() => {
    if (inactive) close(false);
  }, [inactive]);

  return (
    <span className={styles.Root}>
      {name && <input type="hidden" name={name} form={props.form} value={current} disabled={inactive} />}
      <button {...props} ref={trigger} type="button" role="combobox" aria-haspopup="listbox"
        aria-expanded={open} aria-controls={id} disabled={inactive}
        className={clsx(styles.Trigger, styles.Size[size], className)} data-size={size}
        onClick={onTriggerClick} onKeyDown={onTriggerKeyDown}>
        <OptionContent icon={selectedOption?.icon} label={selectedOption?.label ?? placeholder} />
        <ChevronDown className={styles.Chevron} aria-hidden="true" />
      </button>
      <div ref={popup} popover="auto" hidden={!supportsNativePopover() && (!open || inactive)} id={id} role="listbox" tabIndex={-1}
        aria-label={props['aria-label']} aria-labelledby={props['aria-labelledby']}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        className={clsx(styles.Popup, styles.Font[size])} data-size={size}
        onKeyDown={keyDown} onToggle={onPopupToggle}>
        <div ref={list} className={styles.List} onScroll={scroll.update}>
          {options.map((option, index) => (
            <div key={option.value} id={`${id}-${index}`} role="option" aria-selected={current === option.value}
              aria-disabled={option.disabled || undefined} data-active={active === index || undefined}
              data-value={option.value} className={clsx(styles.Option, styles.Row[size])}
              onPointerMove={event => { if (event.movementX || event.movementY) setActive(option.disabled ? -1 : index); }}
              onClick={() => choose(index)}>
              <OptionContent icon={option.icon} label={option.label} />
              {current === option.value && <Check className={styles.Check} aria-hidden="true" />}
            </div>
          ))}
        </div>
        {AFFORDANCES.map(({ side, className: sideClass, Icon }) => scroll.edges[side] && (
          <div key={side} aria-hidden="true" className={clsx(styles.Scroll, sideClass)}
            onPointerEnter={() => scroll.start(side)} onPointerLeave={scroll.stop}
            onPointerDown={event => event.preventDefault()}>
            <Icon className={styles.Check} />
          </div>
        ))}
      </div>
    </span>
  );
}
