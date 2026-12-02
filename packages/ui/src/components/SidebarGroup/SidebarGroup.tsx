import { Accessibility } from '@dnd-kit/dom';
import { DragDropProvider, PointerSensor, useDragOperation, type DragEndEvent } from '@dnd-kit/react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { useEffect, useId, useRef, useState, type ComponentPropsWithRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import { IconButton } from '../IconButton/IconButton';
import { Menu, type MenuItem } from '../Menu/Menu';
import { sidebarGroupStyles as styles } from './styles';

export interface SidebarItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly draggable?: boolean;
  readonly href?: string;
  readonly title?: string;
  readonly onClick?: (event: MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => void;
  readonly className?: string;
  readonly trailing?: ReactNode;
  readonly menu?: {
    readonly label: string;
    readonly items: readonly MenuItem[];
    readonly className?: string;
  };
}

interface SidebarItemDragProps {
  readonly ref?: (element: HTMLElement | null) => void;
  readonly 'data-dragging'?: boolean;
  readonly 'data-drop-edge'?: 'top' | 'bottom';
}

export interface SidebarGroupAction {
  readonly icon: ReactNode;
  readonly label: string;
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly disabled?: boolean;
  readonly autoHide?: boolean;
}

export interface SidebarGroupProps extends Omit<ComponentPropsWithRef<'section'>, 'title'> {
  readonly title?: ReactNode;
  readonly titleAction?: SidebarGroupAction;
  readonly items: readonly SidebarItem[];
  readonly empty?: ReactNode;
  readonly sortable?: boolean;
  readonly onReorder?: (id: string, toIndex: number) => void;
}

const sensors = [PointerSensor.configure({
  preventActivation: (event, source) => {
    if (!(event.target instanceof Element)) return false;
    if (event.target.closest('[data-sidebar-trailing], [role=menu]')) return true;
    const button = event.target.closest('button');
    return !!button && button !== source.element && !button.hasAttribute('data-sidebar-control');
  },
})];

function SidebarGroupItem({ item, dragProps }: { item: SidebarItem; dragProps?: SidebarItemDragProps }) {
  const { ref, ...dragState } = dragProps ?? {};
  const { menu, trailing } = item;
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number }>();
  const pendingOpen = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => pendingOpen.current?.(), []);
  const openContextMenu = (row: HTMLElement, point?: { x: number; y: number }) => {
    const rect = row.getBoundingClientRect();
    setMenuAnchor(point ? { x: point.x - rect.left, y: point.y - rect.top } : { x: 0, y: rect.height });
  };
  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || item.disabled || (event.target instanceof Element && event.target.closest('[role=menu]'))) return;
    event.preventDefault();
    pendingOpen.current?.();
    const row = event.currentTarget;
    const point = event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined;
    if ((event.buttons & 2) === 0) {
      openContextMenu(row, point);
      return;
    }
    // 等右键松开再展示，避免 popover 将同一次 pointerup 当成点击外部。
    const window = row.ownerDocument.defaultView!;
    const listeners = new AbortController();
    let frame: number | undefined;
    const cancel = () => {
      listeners.abort();
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      pendingOpen.current = undefined;
    };
    pendingOpen.current = cancel;
    window.addEventListener('pointercancel', cancel, { once: true, capture: true, signal: listeners.signal });
    window.addEventListener('pointerup', () => {
      listeners.abort();
      frame = window.requestAnimationFrame(() => {
        pendingOpen.current = undefined;
        openContextMenu(row, point);
      });
    }, { once: true, capture: true, signal: listeners.signal });
  };
  const onMenuKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || item.disabled ||
      (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return;
    event.preventDefault();
    pendingOpen.current?.();
    const row = event.currentTarget.parentElement;
    if (row) openContextMenu(row);
  };
  const hasTrailing = trailing != null && trailing !== false;
  const compound = hasTrailing || !!menu;
  const rowClass = item.className ?? clsx(styles.Item, item.active ? styles.Active : styles.Rest);
  const className = clsx(rowClass, ref && styles.Sortable);
  const controlProps = {
    ...(compound ? {} : dragState),
    ref: compound ? undefined : ref,
    className: compound ? styles.Control : className,
    'data-sidebar-control': '',
    'aria-current': item.active ? 'page' as const : undefined,
    'aria-haspopup': menu ? 'menu' as const : undefined,
    'aria-expanded': menu ? !!menuAnchor : undefined,
    onKeyDown: menu ? onMenuKeyDown : undefined,
    title: item.title,
  };
  const content = <>{item.icon}<span className={styles.Label}>{item.label}</span></>;
  const control = item.href !== undefined
    ? <a {...controlProps} href={item.href}
        draggable={ref ? false : undefined} aria-disabled={item.disabled || undefined}
        tabIndex={item.disabled ? -1 : undefined}
        onClick={event => { if (item.disabled) event.preventDefault(); else item.onClick?.(event); }}>
        {content}
      </a>
    : <button {...controlProps} type="button" disabled={item.disabled} onClick={item.onClick}>
        {content}
      </button>;
  if (!compound) return control;
  return <div {...dragState} ref={ref} onContextMenu={menu ? onContextMenu : undefined}
    className={clsx(className, styles.Compound, !item.className && styles.DefaultCompound)}>
    {control}
    {hasTrailing && <div data-sidebar-trailing="" className={clsx(
      typeof trailing === 'string' || typeof trailing === 'number' ? styles.Trailing : 'contents',
    )}>{trailing}</div>}
    {menu && menuAnchor && <Menu items={menu.items} size="small" className={menu.className}
      aria-label={menu.label} open onOpenChange={open => { if (!open) setMenuAnchor(undefined); }}>
      <button type="button" tabIndex={-1} aria-hidden className={styles.MenuAnchor}
        style={{ left: `calc(${menuAnchor.x}px + var(--hub-popup-gap))`, top: menuAnchor.y }}
        onFocus={event => event.currentTarget.parentElement?.querySelector<HTMLElement>('[data-sidebar-control]')?.focus({ preventScroll: true })} />
    </Menu>}
  </div>;
}

function SortableItem({ item, index }: {
  item: SidebarItem;
  index: number;
}) {
  const { ref, isDragging, isDropTarget } = useSortable({
    id: item.id,
    index,
    disabled: { draggable: item.disabled || item.draggable === false },
  });
  const { source } = useDragOperation();
  const edge = isDropTarget && source && isSortable(source) && source.index !== index
    ? source.index > index ? 'top' : 'bottom'
    : undefined;
  return <SidebarGroupItem item={item} dragProps={{
    ref, 'data-dragging': isDragging || undefined, 'data-drop-edge': edge,
  }} />;
}

export function SidebarGroup({
  title, titleAction, items, empty, children, sortable = false, onReorder, className, ...props
}: SidebarGroupProps) {
  const id = useId();
  const titleId = title != null ? id : undefined;
  const hasEmpty = items.length === 0 && empty != null && empty !== false && empty !== '';
  const content = (
    <section {...props} aria-labelledby={props['aria-labelledby'] ?? (props['aria-label'] ? undefined : titleId)}
      className={clsx(styles.Root, className)}>
      {(titleId || titleAction) && (
        <header className={styles.Header}>
          <div id={titleId} className={styles.HeaderTitle}>{title}</div>
          {titleAction && (
            <IconButton
              size="sm"
              variant="ghost"
              title={titleAction.label}
              aria-label={titleAction.label}
              disabled={titleAction.disabled}
              onClick={titleAction.onClick}
              className={clsx(styles.TitleAction, titleAction.autoHide !== false && styles.TitleActionAutoHide)}
            >
              {titleAction.icon}
            </IconButton>
          )}
        </header>
      )}
      {children}
      {hasEmpty && <div className={styles.Empty}>{empty}</div>}
      {items.map((item, index) => sortable
        ? <SortableItem key={item.id} item={item} index={index} />
        : <SidebarGroupItem key={item.id} item={item} />)}
    </section>
  );
  if (!sortable) return content;
  const drop = ({ canceled, operation }: DragEndEvent) => {
    const { source, target } = operation;
    if (canceled || !isSortable(source) || !isSortable(target)) return;
    if (typeof source.id === 'string' && source.index !== target.index) onReorder?.(source.id, target.index);
  };
  return <DragDropProvider
    sensors={sensors}
    // 拖拽只使用指针，保留行内链接和按钮的原生焦点与语义。
    plugins={defaults => defaults.filter(plugin => plugin !== Accessibility)}
    // 由调用方确认后更新受控顺序，拖动时仅显示落点。
    onDragOver={event => event.preventDefault()}
    onDragEnd={drop}>
    {content}
  </DragDropProvider>;
}
