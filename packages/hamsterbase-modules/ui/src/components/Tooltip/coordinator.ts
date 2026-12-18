import { cssMs } from '../../utils/css';

/** 组件实例提供给协调器的回调。 */
export interface TooltipHost {
  readonly trigger: () => Element | null;
  readonly onOpenChange: (open: boolean) => void;
  /** 当前按键状态变化；只通知正在显示的实例。 */
  readonly onKeysChange: () => void;
  /** 重新定位；触发器已离开视口时返回 false。 */
  readonly reposition: () => boolean;
}

const MODIFIERS = ['Control', 'Alt', 'Shift', 'Meta'] as const;
/** 显示文字（小写）到 KeyboardEvent.key（小写）的映射；其余标签按原文匹配。 */
const KEY_ALIASES: Readonly<Record<string, string>> = {
  '⌘': 'meta', cmd: 'meta', command: 'meta', meta: 'meta',
  ctrl: 'control', control: 'control', '⌃': 'control',
  alt: 'alt', option: 'alt', '⌥': 'alt',
  shift: 'shift', '⇧': 'shift',
  esc: 'escape', escape: 'escape',
  enter: 'enter', return: 'enter', '↵': 'enter',
  space: ' ', spacebar: ' ', '␣': ' ',
  '↑': 'arrowup', '↓': 'arrowdown', '←': 'arrowleft', '→': 'arrowright',
};
/** 输入法和死键产生的占位键名，不代表实际按键。 */
const PLACEHOLDER_KEYS = new Set(['process', 'dead', 'unidentified']);

function keyName(label: string) {
  const lower = label.toLowerCase();
  return KEY_ALIASES[lower.trim()] ?? lower;
}

/** 一个 Tooltip 实例在协调器中的状态：显示条件和自身的定时器。 */
export class TooltipHandle {
  hover = false;
  popupHover = false;
  focus = false;
  shortcut = false;
  disabled = false;
  openTimer: number | undefined;
  closeTimer: number | undefined;

  constructor(private readonly coordinator: TooltipCoordinator, readonly host: TooltipHost) {}

  get wanted() {
    return !this.disabled && (this.hover || this.popupHover || this.focus);
  }
  delay(name: string) {
    const trigger = this.host.trigger();
    return trigger ? cssMs(trigger, name) : 0;
  }
  clearClose() {
    window.clearTimeout(this.closeTimer);
    this.closeTimer = undefined;
  }

  enter() { this.hover = true; this.coordinator.request(this, false); }
  leave() { this.hover = false; this.coordinator.release(this, true); }
  popupEnter() { this.popupHover = true; this.coordinator.request(this, false); }
  popupLeave() { this.popupHover = false; this.coordinator.release(this, true); }
  focusIn() { this.focus = true; this.coordinator.request(this, true); }
  focusOut() { this.focus = false; this.coordinator.release(this, false); }
  /** 关闭并清除显示条件；之后需要新的进入或聚焦动作才会再次显示。 */
  dismiss() { this.coordinator.dismiss(this); }
  setDisabled(disabled: boolean) {
    this.disabled = disabled;
    if (disabled) this.dismiss();
  }
  setShortcut(shortcut: boolean) {
    if (this.shortcut === shortcut) return;
    this.shortcut = shortcut;
    this.coordinator.countShortcut(shortcut ? 1 : -1);
  }
  isPressed(label: string) { return this.coordinator.isPressed(label); }
  dispose() { this.coordinator.unregister(this); }
}

/** 同一文档内所有 Tooltip 共享的开关、免等待和按键状态。 */
class TooltipCoordinator {
  private readonly handles = new Set<TooltipHandle>();
  private visible: TooltipHandle | null = null;
  private pending: TooltipHandle | null = null;
  /** 免等待截止时间（performance.now 时间戳）。 */
  private skipUntil = 0;
  private shortcuts = 0;
  private modifiers = new Set<string>();
  /** 按下的普通键：event.code 到 keydown 时的逻辑键，释放时按 code 找回。 */
  private readonly keys = new Map<string, string>();
  private composing = false;

  constructor(private readonly document: Document, private readonly onEmpty: () => void) {}

  register(host: TooltipHost) {
    const handle = new TooltipHandle(this, host);
    if (!this.handles.size) this.listen(true);
    this.handles.add(handle);
    return handle;
  }
  unregister(handle: TooltipHandle) {
    if (!this.handles.delete(handle)) return;
    this.dismiss(handle);
    handle.setShortcut(false);
    if (this.handles.size) return;
    this.listen(false);
    this.skipUntil = 0;
    this.onEmpty();
  }

  /** 请求显示：已有提示显示或处于免等待时间内立即切换，否则从头等待。 */
  request(handle: TooltipHandle, immediate: boolean) {
    if (!handle.wanted) return;
    if (this.visible === handle) { handle.clearClose(); return; }
    if (immediate || this.visible || performance.now() < this.skipUntil) { this.show(handle); return; }
    if (this.pending === handle) return;
    this.cancelPending();
    this.pending = handle;
    handle.openTimer = window.setTimeout(() => {
      // A stale timer must not reopen a tooltip that was replaced or lost its reason to show.
      if (this.pending !== handle) return;
      this.pending = null;
      if (this.handles.has(handle) && handle.wanted) this.show(handle);
    }, handle.delay('--hub-delay-open'));
  }
  /** 某个显示条件消失：全部消失后才关闭；鼠标离开时留出缓冲，便于移到提示内容上。 */
  release(handle: TooltipHandle, buffered: boolean) {
    if (handle.wanted) return;
    if (this.pending === handle) this.cancelPending();
    if (this.visible !== handle) return;
    handle.clearClose();
    if (!buffered) { this.hide(handle); return; }
    handle.closeTimer = window.setTimeout(() => {
      if (!handle.wanted) this.hide(handle);
    }, handle.delay('--hub-duration-fast'));
  }
  dismiss(handle: TooltipHandle) {
    handle.hover = handle.popupHover = handle.focus = false;
    if (this.pending === handle) this.cancelPending();
    this.hide(handle);
  }

  countShortcut(change: number) {
    this.shortcuts += change;
    if (!this.shortcuts) this.clearKeys();
  }
  isPressed(label: string) {
    const name = keyName(label);
    if (this.modifiers.has(name)) return true;
    for (const key of this.keys.values()) if (key === name) return true;
    return false;
  }

  private show(handle: TooltipHandle) {
    this.cancelPending();
    const previous = this.visible;
    if (previous === handle) return;
    this.visible = handle;
    if (previous) {
      previous.clearClose();
      previous.host.onOpenChange(false);
    }
    handle.host.onOpenChange(true);
  }
  private hide(handle: TooltipHandle) {
    handle.clearClose();
    if (this.visible !== handle) return;
    this.visible = null;
    this.skipUntil = performance.now() + handle.delay('--hub-delay-skip');
    handle.host.onOpenChange(false);
  }
  private cancelPending() {
    if (!this.pending) return;
    window.clearTimeout(this.pending.openTimer);
    this.pending = null;
  }
  private dismissAll() {
    if (this.pending) this.dismiss(this.pending);
    if (this.visible) this.dismiss(this.visible);
  }

  private keyState() {
    return [...this.modifiers, '', ...this.keys.values()].join('\u0000');
  }
  private clearKeys() {
    if (!this.modifiers.size && !this.keys.size) return;
    this.modifiers.clear();
    this.keys.clear();
    this.visible?.host.onKeysChange();
  }

  private readonly onKey = (event: KeyboardEvent) => {
    if (!this.shortcuts) return;
    const before = this.keyState();
    const down = event.type === 'keydown';
    const key = event.key.toLowerCase();
    const modifiers = new Set<string>();
    for (const name of MODIFIERS) if (event.getModifierState(name)) modifiers.add(name.toLowerCase());
    const isModifier = MODIFIERS.some(name => name.toLowerCase() === key);
    // Some platforms report the modifier state only after its own keydown.
    if (down && isModifier) modifiers.add(key);
    this.modifiers = modifiers;
    const id = event.code || key;
    if (!down) {
      this.keys.delete(id);
      // While Meta is held macOS swallows the keyup of other keys.
      if (key === 'meta') this.keys.clear();
    } else if (!isModifier && !this.composing && !event.isComposing && !PLACEHOLDER_KEYS.has(key)) {
      this.keys.set(id, key);
    }
    if (this.keyState() !== before) this.visible?.host.onKeysChange();
  };
  private readonly onComposition = (event: Event) => {
    this.composing = event.type === 'compositionstart';
    if (!this.composing || !this.keys.size) return;
    this.keys.clear();
    this.visible?.host.onKeysChange();
  };
  /** 触发器随滚动移动时关闭；由键盘焦点保持的提示改为跟随，否则 Tab 到视口外的触发器会立刻被关掉。 */
  private readonly onScroll = (event: Event) => {
    const target = event.target as Node;
    for (const handle of new Set([this.pending, this.visible])) {
      const trigger = handle?.host.trigger();
      if (!handle || !trigger || !target.contains(trigger)) continue;
      if (handle !== this.visible || !handle.focus || !handle.host.reposition()) this.dismiss(handle);
    }
  };
  private readonly onResize = () => this.dismissAll();
  /** 窗口失焦或页面隐藏：之后收不到按键释放和鼠标离开，全部状态归零。 */
  private readonly onInactive = (event: Event) => {
    if (event.type === 'visibilitychange' && !this.document.hidden) return;
    // Blur events from inside the page bubble up in capture phase; only the window itself counts.
    if (event.type === 'blur' && event.target !== this.document.defaultView) return;
    this.dismissAll();
    this.skipUntil = 0;
    this.composing = false;
    this.clearKeys();
  };

  private listen(on: boolean) {
    const view = this.document.defaultView;
    const toggle = (target: EventTarget | null, type: string, listener: (event: never) => void) => {
      if (on) target?.addEventListener(type, listener as EventListener, true);
      else target?.removeEventListener(type, listener as EventListener, true);
    };
    toggle(this.document, 'keydown', this.onKey);
    toggle(this.document, 'keyup', this.onKey);
    toggle(this.document, 'compositionstart', this.onComposition);
    toggle(this.document, 'compositionend', this.onComposition);
    toggle(this.document, 'visibilitychange', this.onInactive);
    toggle(view, 'blur', this.onInactive);
    toggle(view, 'resize', this.onResize);
    toggle(view, 'scroll', this.onScroll);
    if (!on) this.clearKeys();
  }
}

const coordinators = new WeakMap<Document, TooltipCoordinator>();

/** 在触发器所在文档的协调器中注册一个实例；协调器按需创建，最后一个实例注销后移除。 */
export function registerTooltip(document: Document, host: TooltipHost) {
  let coordinator = coordinators.get(document);
  if (!coordinator) {
    coordinator = new TooltipCoordinator(document, () => coordinators.delete(document));
    coordinators.set(document, coordinator);
  }
  return coordinator.register(host);
}
