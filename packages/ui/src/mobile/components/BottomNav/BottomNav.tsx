import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentPropsWithoutRef, ComponentPropsWithRef, CSSProperties, ReactElement, ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { ChevronsUpDown } from 'lucide-react';
import { bottomNavStyles as styles } from './styles';

type DataAttributes = { readonly [attribute: `data-${string}`]: string | number | boolean | undefined };

export interface BottomNavLinkProps extends ComponentPropsWithoutRef<'a'>, DataAttributes {
  readonly href: string;
}

export interface BottomNavItem extends Omit<BottomNavLinkProps, 'children' | 'aria-current'> {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
}

export interface BottomNavProps extends Omit<ComponentPropsWithRef<'div'>, 'children'> {
  readonly 'aria-label': string;
  readonly items: readonly BottomNavItem[];
  readonly current?: string;
  readonly maxVisibleItems?: number;
  readonly menuTitle?: ReactNode;
  readonly headerAction?: (close: () => void) => ReactNode;
  readonly overflowLabel?: string;
  readonly overflowButtonProps?: DataAttributes;
  readonly panelProps?: DataAttributes;
  readonly barProps?: DataAttributes;
  readonly classNames?: Partial<Record<keyof typeof styles, string>>;
  readonly renderLink?: (props: BottomNavLinkProps) => ReactElement;
  readonly onOpenChange?: (open: boolean) => void;
}

/** 底部导航与从同一胶囊展开的完整入口列表。 */
export function BottomNav({
  items, current, maxVisibleItems = 4, menuTitle, headerAction, overflowLabel = '更多',
  overflowButtonProps, panelProps, barProps, classNames, renderLink, onOpenChange, className, onKeyDown,
  'aria-label': label, ...props
}: BottomNavProps) {
  const classes = { ...styles, ...classNames };
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [open, setOpen] = useState(false);
  const visible = items.slice(0, Math.max(0, maxVisibleItems));
  const hasOverflow = items.length > visible.length;
  const expanded = hasOverflow && open;
  const overflowItem = items.slice(visible.length).find(item => item.id === current);
  const activeIndex = overflowItem ? visible.length : visible.findIndex(item => item.id === current);
  const count = visible.length + Number(hasOverflow);
  const rowStyle: CSSProperties = { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` };
  const indicatorStyle: CSSProperties = { transform: `translateX(calc(${activeIndex} * (100% + 2px) * var(--hbm-inline-direction, 1)))` };

  useLayoutEffect(() => {
    if (expanded) {
      panel.current?.focus({ preventScroll: true });
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [expanded]);

  useLayoutEffect(() => {
    if (open && !hasOverflow) {
      setOpen(false);
      onOpenChange?.(false);
    }
  }, [hasOverflow, open, onOpenChange]);

  const changeOpen = (next: boolean, returnFocus = true) => {
    if (next === expanded) return;
    restoreFocus.current = !next && returnFocus;
    setOpen(next);
    onOpenChange?.(next);
  };
  const close = () => changeOpen(false);

  const renderItem = (item: BottomNavItem, inPanel: boolean) => {
    const { id, icon, label: itemLabel, onClick, className: itemClass, 'data-testid': testId, ...anchor } = item;
    const active = current === id;
    const link: BottomNavLinkProps = {
      ...anchor,
      'aria-current': active ? 'page' : undefined,
      'aria-label': anchor['aria-label'] ?? (inPanel ? undefined : itemLabel),
      'data-testid': expanded === inPanel ? testId : undefined,
      className: clsx(inPanel ? classes.PanelItem : classes.Item, itemClass),
      onClick: event => {
        onClick?.(event);
        if (!event.defaultPrevented && inPanel && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) close();
      },
      children: <>
        <span className={classes.Icon} aria-hidden="true">{icon}</span>
        {inPanel && <span className={classes.Label}>{itemLabel}</span>}
      </>,
    };
    return renderLink ? <Fragment key={id}>{renderLink(link)}</Fragment> : <a key={id} {...link} />;
  };

  if (!count) return null;

  return (
    <div
      {...props}
      data-expanded={expanded || undefined}
      className={clsx(classes.Root, className)}
      onKeyDown={event => {
        onKeyDown?.(event);
        if (!event.defaultPrevented && expanded && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      {expanded && <div aria-hidden="true" className={classes.Backdrop} onClick={close} />}
      <div className={classes.Surface}>
        {hasOverflow && (
          <div
            className={clsx(classes.Reveal, classes.PanelReveal, expanded ? classes.Expanded : classes.Collapsed)}
            inert={!expanded}
            aria-hidden={expanded ? undefined : true}
          >
            <div className={classes.Clip}>
              <div
                {...panelProps}
                id={panelId}
                ref={panel}
                role="dialog"
                aria-label={label}
                className={classes.Panel}
                tabIndex={-1}
                onBlur={event => {
                  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) changeOpen(false, false);
                }}
              >
                {(menuTitle != null || headerAction) && (
                  <div className={classes.Header}>
                    <span className={classes.Title}>{menuTitle}</span>
                    {headerAction?.(close)}
                  </div>
                )}
                <nav aria-label={label} className={classes.List}>
                  {items.map(item => renderItem(item, true))}
                </nav>
              </div>
            </div>
          </div>
        )}
        <div
          className={clsx(classes.Reveal, classes.BarReveal, expanded ? classes.Collapsed : classes.Expanded)}
          inert={expanded}
          aria-hidden={expanded || undefined}
        >
          <div className={classes.Clip}>
            <nav {...barProps} aria-label={label} className={classes.Row} style={rowStyle}>
              <span
                aria-hidden="true"
                data-inactive={activeIndex < 0 || undefined}
                className={classes.Indicator}
                style={activeIndex >= 0 ? indicatorStyle : undefined}
              />
              {visible.map(item => renderItem(item, false))}
              {hasOverflow && (
                <button
                  {...overflowButtonProps}
                  ref={trigger}
                  type="button"
                  className={clsx(classes.Item, classes.OverflowButton)}
                  aria-label={overflowItem ? `${overflowLabel} · ${overflowItem.label}` : overflowLabel}
                  aria-haspopup="dialog"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  aria-current={overflowItem ? 'page' : undefined}
                  onClick={() => changeOpen(true)}
                >
                  {overflowItem && <span key={overflowItem.id} className={classes.OverflowIcon} aria-hidden="true">{overflowItem.icon}</span>}
                  <ChevronsUpDown
                    aria-hidden="true"
                    size={20}
                    className={clsx(classes.OverflowChevron, overflowItem && classes.ActiveChevron)}
                  />
                </button>
              )}
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
