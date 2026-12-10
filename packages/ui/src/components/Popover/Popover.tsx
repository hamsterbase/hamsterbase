import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { clsx } from 'clsx/lite';
import { cssPx } from '../../utils/css';
import { hidePopoverSafe, isPopoverOpen, showPopoverSafe } from '../../utils/popover';
import {
  computeFloatingLayout,
  type FloatingAlign,
  type FloatingSide,
} from '../../utils/floatingLayout';
import { popoverStyles as styles } from './styles';

export type PopoverSide = FloatingSide;
export type PopoverAlign = FloatingAlign;
export type PopoverPadding = keyof typeof styles.Padding;
export type PopoverAnchor =
  | HTMLElement
  | null
  | RefObject<HTMLElement | null>
  | (() => HTMLElement | null);

export interface PopoverProps extends Omit<ComponentPropsWithRef<'div'>, 'children'> {
  /** 可选触发器元素；传入时自动接管点击切换、无障碍状态与默认锚点定位。 */
  readonly trigger?: ReactElement;
  /** 自定义锚点元素（支持元素、ref 或解析函数）；未传时使用 trigger 作为锚点。 */
  readonly anchor?: PopoverAnchor;
  /** 浮层内容。 */
  readonly children: ReactNode;
  /** 相对锚点的首选方向；空间不足且反方向更宽裕时自动翻转。 */
  readonly side?: PopoverSide;
  /** 沿锚点交叉轴的对齐方式。 */
  readonly align?: PopoverAlign;
  /** 浮层与锚点的间距（px）；未指定时取内部变量 --hub-popup-gap。 */
  readonly offset?: number;
  /** 受控的展开状态。 */
  readonly open?: boolean;
  /** 非受控模式的初始展开状态。 */
  readonly defaultOpen?: boolean;
  /** 展开状态变化通知。 */
  readonly onOpenChange?: (open: boolean) => void;
  /** 禁用触发器并关闭浮层。 */
  readonly disabled?: boolean;
  /** 打开时优先聚焦的元素；未指定时聚焦浮层容器本身。 */
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /** 打开时是否自动将焦点移入浮层。 */
  readonly autoFocus?: boolean;
  /** 是否在顶层渲染全屏透明遮罩，拦截外部点击与悬停，避免关闭浮层时误触底层元素。 */
  readonly backdrop?: boolean;
  /** 点击外部区域时是否自动关闭。 */
  readonly closeOnOutsideClick?: boolean;
  /** 按下 Escape 键时是否自动关闭。 */
  readonly closeOnEscape?: boolean;
  /** 判断外部点击目标是否应被忽略（例如多触发器场景下的其他触发器）。 */
  readonly shouldIgnoreOutsideClick?: (target: EventTarget | null) => boolean;
  /** 按 Escape 或再次点击触发器关闭时，是否将焦点归还触发器。 */
  readonly restoreFocus?: boolean;
  /** 浮层默认内边距；菜单或列表型内容可设为 none。 */
  readonly padding?: PopoverPadding;
}

interface TriggerProps {
  readonly ref?: Ref<HTMLElement>;
  readonly disabled?: boolean;
  readonly 'aria-haspopup'?: ComponentPropsWithRef<'button'>['aria-haspopup'];
  readonly 'aria-expanded'?: boolean;
  readonly 'aria-controls'?: string;
  readonly 'aria-label'?: string;
  readonly onClick?: (event: MouseEvent<HTMLElement>) => void;
}

/** 维护已打开浮层的栈顺序，确保嵌套浮层按后进先出响应 Escape 与外部点击。 */
const openPopovers: symbol[] = [];

function resolveAnchorElement(
  anchor: PopoverAnchor | undefined,
  fallback: HTMLElement | null,
): HTMLElement | null {
  if (anchor === undefined) return fallback;
  if (typeof anchor === 'function') return anchor();
  if (anchor && 'current' in anchor) return anchor.current;
  return anchor;
}

export function Popover({
  trigger,
  anchor,
  children,
  side = 'bottom',
  align = 'start',
  offset,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  disabled = false,
  initialFocusRef,
  autoFocus = true,
  backdrop = false,
  closeOnOutsideClick = true,
  closeOnEscape = true,
  shouldIgnoreOutsideClick,
  restoreFocus = true,
  padding = 'default',
  id: suppliedId,
  role = 'dialog',
  className,
  ref: hostPanelRef,
  ...props
}: PopoverProps) {
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  const triggerChild = trigger as ReactElement<TriggerProps> | undefined;
  const triggerHost = triggerChild?.props;
  const inactive = disabled || Boolean(triggerHost?.disabled);

  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = (controlledOpen ?? internalOpen) && !inactive;

  const triggerNodeRef = useRef<HTMLElement | null>(null);
  const layerNodeRef = useRef<HTMLDivElement | null>(null);
  const backdropNodeRef = useRef<HTMLDivElement | null>(null);
  const popupNodeRef = useRef<HTMLDivElement | null>(null);
  const backdropPointerDownRef = useRef(false);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const observedAnchorRef = useRef<HTMLElement | null>(null);
  const instanceIdRef = useRef<symbol | null>(null);
  if (instanceIdRef.current === null) instanceIdRef.current = Symbol('popover');

  const getPopoverSurface = () => (backdrop ? layerNodeRef.current : popupNodeRef.current);

  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setInternalOpen(next);
      if (next !== (controlledOpen ?? internalOpen)) onOpenChange?.(next);
    },
    [controlledOpen, internalOpen, onOpenChange],
  );

  const close = useCallback(
    (shouldRestoreFocus: boolean) => {
      const surface = getPopoverSurface();
      hidePopoverSafe(surface);
      if (shouldRestoreFocus && triggerNodeRef.current?.isConnected) {
        triggerNodeRef.current.focus({ preventScroll: true });
      }
      setOpen(false);
    },
    [backdrop, setOpen],
  );

  const closeRef = useRef(close);
  closeRef.current = close;
  const closeOnOutsideClickRef = useRef(closeOnOutsideClick);
  closeOnOutsideClickRef.current = closeOnOutsideClick;
  const closeOnEscapeRef = useRef(closeOnEscape);
  closeOnEscapeRef.current = closeOnEscape;
  const restoreFocusRef = useRef(restoreFocus);
  restoreFocusRef.current = restoreFocus;
  const shouldIgnoreOutsideClickRef = useRef(shouldIgnoreOutsideClick);
  shouldIgnoreOutsideClickRef.current = shouldIgnoreOutsideClick;

  const place = useCallback(() => {
    const surface = getPopoverSurface();
    const panel = popupNodeRef.current;
    const anchorEl = resolveAnchorElement(anchor, triggerNodeRef.current);
    if (!surface || !panel || !anchorEl || !isPopoverOpen(surface)) return;

    const observer = resizeObserverRef.current;
    if (observer && observedAnchorRef.current !== anchorEl) {
      if (observedAnchorRef.current) observer.unobserve(observedAnchorRef.current);
      observer.observe(anchorEl);
      observedAnchorRef.current = anchorEl;
    }

    const style = getComputedStyle(panel);
    const gutter = cssPx(panel, '--hub-menu-gutter') || 8;
    const gap = offset ?? (cssPx(panel, '--hub-popup-gap') || 4);
    const root = panel.ownerDocument.documentElement;
    const viewport = { width: root.clientWidth, height: root.clientHeight };
    const layout = computeFloatingLayout({
      trigger: anchorEl.getBoundingClientRect(),
      panel: panel.getBoundingClientRect(),
      offset: gap,
      gutter,
      viewport,
      side,
      align,
      rtl: style.direction === 'rtl',
    });
    panel.dataset.side = layout.side;
    surface.style.left = `${layout.left}px`;
    surface.style.top = `${layout.top}px`;
  }, [anchor, backdrop, side, align, offset]);

  const placeRef = useRef(place);
  placeRef.current = place;

  const hostTriggerRef = triggerHost?.ref;
  const attachTrigger = useCallback(
    (node: HTMLElement | null) => {
      triggerNodeRef.current = node;
      const cleanup = typeof hostTriggerRef === 'function' ? hostTriggerRef(node) : undefined;
      if (hostTriggerRef && typeof hostTriggerRef !== 'function') hostTriggerRef.current = node;
      return () => {
        triggerNodeRef.current = null;
        if (typeof cleanup === 'function') cleanup();
        else if (typeof hostTriggerRef === 'function') hostTriggerRef(null);
        else if (hostTriggerRef) hostTriggerRef.current = null;
      };
    },
    [hostTriggerRef],
  );

  const attachPanel = useCallback(
    (node: HTMLDivElement | null) => {
      popupNodeRef.current = node;
      const cleanup = typeof hostPanelRef === 'function' ? hostPanelRef(node) : undefined;
      if (hostPanelRef && typeof hostPanelRef !== 'function') hostPanelRef.current = node;
      return () => {
        popupNodeRef.current = null;
        if (typeof cleanup === 'function') cleanup();
        else if (typeof hostPanelRef === 'function') hostPanelRef(null);
        else if (hostPanelRef) hostPanelRef.current = null;
      };
    },
    [hostPanelRef],
  );

  // 打开状态下的重渲染（例如内容增减或锚点切换）同步重新对齐，避免视觉偏移。
  useLayoutEffect(() => {
    if (open) placeRef.current();
  });

  // 打开时进入顶层、定位、聚焦，并在尺寸变化时持续重新定位。
  useLayoutEffect(() => {
    const surface = getPopoverSurface();
    const panel = popupNodeRef.current;
    if (!open || !surface || !panel) return;

    const instanceId = instanceIdRef.current!;
    openPopovers.push(instanceId);

    showPopoverSafe(surface);

    const observer = new ResizeObserver(() => placeRef.current());
    resizeObserverRef.current = observer;
    observer.observe(panel);
    placeRef.current();

    if (autoFocus) {
      const target = initialFocusRef?.current;
      if (target && panel.contains(target)) target.focus({ preventScroll: true });
      else panel.focus({ preventScroll: true });
    }

    return () => {
      const index = openPopovers.lastIndexOf(instanceId);
      if (index >= 0) openPopovers.splice(index, 1);
      observer.disconnect();
      resizeObserverRef.current = null;
      observedAnchorRef.current = null;
      backdropPointerDownRef.current = false;
      hidePopoverSafe(surface);
    };
  }, [open, backdrop, autoFocus, initialFocusRef]);

  // 滚动、窗口缩放时重新定位；点击外部区域或按 Escape 关闭。
  useEffect(() => {
    if (!open) return;
    const panel = popupNodeRef.current;
    if (!panel) return;
    const doc = panel.ownerDocument;
    const win = doc.defaultView ?? window;
    const instanceId = instanceIdRef.current!;

    const onFollow = (event: Event) => {
      if (event.type === 'scroll' && event.target instanceof Node && panel.contains(event.target)) {
        return;
      }
      placeRef.current();
    };

    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!closeOnOutsideClickRef.current) return;
      if (openPopovers[openPopovers.length - 1] !== instanceId) return;
      const target = event.target;
      if (target instanceof Node) {
        if (panel.contains(target)) return;
        // 启用全屏透明遮罩时，由遮罩在 click 阶段统一吸收并关闭，避免透传点击到底层元素。
        if (backdropNodeRef.current?.contains(target)) return;
        if (triggerNodeRef.current?.contains(target)) return;
      }
      if (shouldIgnoreOutsideClickRef.current?.(target)) return;
      closeRef.current(false);
    };

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!closeOnEscapeRef.current) return;
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      if (openPopovers[openPopovers.length - 1] !== instanceId) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current(restoreFocusRef.current);
    };

    win.addEventListener('scroll', onFollow, { capture: true, passive: true });
    win.addEventListener('resize', onFollow, { passive: true });
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown);
    return () => {
      win.removeEventListener('scroll', onFollow, true);
      win.removeEventListener('resize', onFollow);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [open, backdrop]);

  // 禁用时同步收敛非受控状态。
  useEffect(() => {
    if (inactive && internalOpen) setInternalOpen(false);
  }, [inactive, internalOpen]);

  const panelElement = (
    <div
      {...props}
      ref={attachPanel}
      id={id}
      popover={backdrop ? undefined : 'manual'}
      role={role}
      tabIndex={props.tabIndex ?? -1}
      aria-label={props['aria-label'] ?? triggerHost?.['aria-label']}
      className={clsx(
        styles.Panel,
        backdrop ? styles.Layered : styles.Standalone,
        styles.Padding[padding],
        className,
      )}
    >
      {children}
    </div>
  );

  return (
    <>
      {triggerChild
        ? cloneElement(triggerChild, {
            ref: attachTrigger,
            disabled: inactive || undefined,
            'aria-haspopup': triggerHost?.['aria-haspopup'] ?? 'dialog',
            'aria-expanded': open,
            'aria-controls': open ? id : undefined,
            onClick: (event: MouseEvent<HTMLElement>) => {
              triggerHost?.onClick?.(event);
              if (event.defaultPrevented || inactive) return;
              if (open) close(restoreFocus);
              else setOpen(true);
            },
          })
        : null}
      {open ? (
        backdrop ? (
          <div ref={layerNodeRef} popover="manual" className={styles.Layer}>
            <div
              ref={backdropNodeRef}
              aria-hidden="true"
              className={styles.Backdrop}
              onPointerDown={(event) => {
                backdropPointerDownRef.current = event.button === 0;
              }}
              onClick={() => {
                const shouldClose = backdropPointerDownRef.current;
                backdropPointerDownRef.current = false;
                if (shouldClose && closeOnOutsideClick) close(false);
              }}
            />
            {panelElement}
          </div>
        ) : (
          panelElement
        )
      ) : null}
    </>
  );
}
