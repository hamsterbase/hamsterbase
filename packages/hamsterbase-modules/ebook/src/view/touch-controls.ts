import type { ReaderSettings } from '../types.js';
import type { touchSelection } from './touch-selection.js';
import { elementOf } from './selection.js';

export interface TurnDrag {
  seek(progress: number, tilt: number): void;
  finish(commit: boolean): void;
  interrupt(): void;
  cancel(): void;
}

interface Options {
  signal: AbortSignal;
  selection: ReturnType<typeof touchSelection>;
  begin(direction: -1 | 1): TurnDrag | undefined;
  interrupt(): void;
  retap(x: number, y: number): void;
}

const slop = 8;
const holdMs = 380;
const interactive =
  'a,button,input,textarea,select,img,svg,[data-retry],[data-translation],[data-pdf-translation]';

export function bindTouchControls(port: HTMLElement, options: Options) {
  const doc = port.ownerDocument;
  // Chromium can deliver pointer events but suppress timers in the sandbox.
  const win = doc.defaultView!.parent;
  const { signal, selection } = options;
  let enabled = false,
    vertical = false,
    reverse = false,
    custom = false,
    includeMouse = false;
  let pointer: number | undefined;
  let x = 0,
    y = 0,
    width = 0,
    height = 0;
  let pending = 0,
    timer = 0,
    lastTime = 0,
    lastMotion = 0,
    lastDistance = 0;
  let progress = 0,
    velocity = 0,
    sign = 0;
  let currentX = 0,
    currentY = 0;
  let drag: TurnDrag | undefined;
  let selecting = false,
    mouseDrag = false,
    blocked = false,
    interrupted = false,
    moved = false;
  const listeners = { capture: true, signal };
  function paint() {
    pending = 0;
    if (selecting) selection.move(currentX, currentY);
    if (!drag) return;
    const cross = vertical ? currentX : currentY;
    const start = vertical ? x : y;
    const length = vertical ? width : height;
    const tilt =
      (cross / length - 0.5) * 1.7 - ((cross - start) / length) * 0.8;
    drag.seek(progress, Math.max(-1, Math.min(1, tilt)));
  }

  function stop() {
    win.clearTimeout(timer);
    win.cancelAnimationFrame(pending);
    pending = 0;
    pointer = undefined;
    selecting = false;
    mouseDrag = false;
    drag = undefined;
  }
  function cancel() {
    drag?.cancel();
    if (selecting) selection.clear();
    if (pointer !== undefined) blocked = true;
    stop();
  }
  function beginSelection(e: PointerEvent, handle?: string) {
    selecting = selection.begin(x, y, handle);
    // The original paragraph may be unmounted during a selection page turn.
    if (selecting && e.isTrusted) port.setPointerCapture(e.pointerId);
    blocked = true;
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary) return cancel();
    cancel();
    const touch = e.pointerType === 'touch';
    const mouse = includeMouse && e.pointerType === 'mouse';
    const native = doc.getSelection()?.isCollapsed === false;
    port.toggleAttribute('data-touch-selection', custom && (touch || mouse));
    blocked = false;
    if (!custom && !enabled) return;
    blocked = touch && (native || e.button !== 0);
    const el = elementOf(e.composedPath()[0] as Node);
    const handle = el?.closest<HTMLElement>('[data-selection-handle]')?.dataset
      .selectionHandle;
    const shield = enabled && el?.closest('[data-turn-shield]');
    if (
      mouse &&
      e.button === 0 &&
      !e.ctrlKey &&
      el &&
      !el.closest(interactive) &&
      port.contains(e.target as Node)
    ) {
      x = currentX = e.clientX;
      y = currentY = e.clientY;
      if (selection.beginMouse(x, y, e.shiftKey ? 'extend' : 'drag')) {
        pointer = e.pointerId;
        selecting = mouseDrag = true;
        interrupted = moved = false;
        sign = 0;
        if (e.shiftKey) {
          blocked = true;
          paint();
        }
      }
      return;
    }
    const dismiss = selection.active && !handle;
    if (dismiss) {
      selection.clear();
      if (!touch || !enabled) blocked = true;
    }
    if (
      !touch ||
      blocked ||
      !el ||
      (!handle && !shield && !port.contains(e.target as Node))
    )
      return;

    x = currentX = e.clientX;
    y = currentY = e.clientY;
    width = Math.max(1, port.clientWidth);
    height = Math.max(1, port.clientHeight);
    pointer = e.pointerId;
    lastMotion = lastTime = e.timeStamp;
    sign = lastDistance = velocity = progress = 0;
    moved = false;
    interrupted = !!shield;
    if (shield) {
      // A new swipe can start before the previous one finishes settling.
      // Capture before its temporary surface is detached.
      if (e.isTrusted) port.setPointerCapture(e.pointerId);
      options.interrupt();
      blocked = true;
    } else if (handle) {
      beginSelection(e, handle);
    } else if (dismiss) {
      // A tap only clears the selection. A horizontal drag can still turn.
      blocked = true;
    } else if (custom && !el.closest(interactive)) {
      timer = win.setTimeout(() => {
        if (pointer !== e.pointerId || moved) return;
        beginSelection(e);
      }, holdMs);
    }
  }
  function move(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    if (vertical ? currentY !== e.clientY : currentX !== e.clientX)
      lastMotion = e.timeStamp;
    currentX = e.clientX;
    currentY = e.clientY;
    const dx = currentX - x,
      dy = currentY - y;
    if (mouseDrag && !moved) {
      if (Math.hypot(dx, dy) < 2) return;
      moved = blocked = true;
      if (e.isTrusted && e.type === 'pointermove')
        port.setPointerCapture(e.pointerId);
    }
    const along = vertical ? dy : dx;
    if (!selecting && !moved) {
      if (Math.hypot(dx, dy) < slop) return;
      moved = true;
      blocked = true;
      win.clearTimeout(timer);
      if (!enabled || Math.abs(along) <= Math.abs(vertical ? dx : dy) * 1.15)
        return;
      sign = along < 0 ? 1 : -1;
    } else if (sign && sign * along >= slop) {
      // Cross the origin by a full touch slop before changing neighbours.
      // This also handles a gesture that started against a book boundary.
      drag?.cancel();
      drag = undefined;
      sign = -sign;
      lastTime = e.timeStamp;
      lastDistance = velocity = 0;
    }
    if (sign && !drag) {
      drag = options.begin(sign * (reverse ? -1 : 1) > 0 ? 1 : -1);
      if (
        drag &&
        e.isTrusted &&
        e.type === 'pointermove' &&
        !port.hasPointerCapture(e.pointerId)
      )
        port.setPointerCapture(e.pointerId);
    }
    if (!drag && !selecting) return;
    if (drag) {
      const distance = -sign * along;
      const elapsed = e.timeStamp - lastTime;
      if (elapsed >= 12 && distance !== lastDistance) {
        velocity = (distance - lastDistance) / elapsed;
        lastDistance = distance;
        lastTime = e.timeStamp;
      }
      progress = Math.max(
        0,
        Math.min(1, distance / (vertical ? height : width))
      );
    }
    if (!pending) pending = win.requestAnimationFrame(paint);
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pointer) return;
    if (!selecting || e.clientX !== currentX || e.clientY !== currentY) move(e);
    if (pending) {
      win.cancelAnimationFrame(pending);
      paint();
    }
    if (selecting) selection.finish();
    if (interrupted && !moved && e.timeStamp - lastTime < holdMs)
      options.retap(currentX, currentY);
    // A stationary release must not turn a short pull into a flick, even if
    // the browser delivered the first move in the same frame as pointerdown.
    const speed = e.timeStamp - lastMotion > 80 ? 0 : velocity;
    drag?.finish(
      speed > -0.3 && (progress >= 0.25 || (speed >= 0.35 && progress >= 0.06))
    );
    stop();
  }
  doc.addEventListener('pointerdown', down, listeners);
  doc.addEventListener('pointermove', move, listeners);
  doc.addEventListener('pointerup', up, listeners);
  doc.addEventListener('pointercancel', cancel, listeners);
  doc.addEventListener(
    'dblclick',
    (e) => {
      if (
        !includeMouse ||
        blocked ||
        e.button !== 0 ||
        !port.contains(e.target as Node)
      )
        return;
      const el = elementOf(e.composedPath()[0] as Node);
      if (!el || el.closest(interactive)) return;
      if (selection.beginMouse(e.clientX, e.clientY, 'word'))
        e.preventDefault();
    },
    listeners
  );
  doc.addEventListener(
    'copy',
    (e) => {
      const value = selection.value;
      if (!includeMouse || !value || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', value.displayText ?? value.text);
      e.preventDefault();
    },
    listeners
  );
  doc.addEventListener(
    'lostpointercapture',
    (e) => {
      if (pointer === e.pointerId && e.target === port) cancel();
    },
    listeners
  );
  doc.addEventListener(
    'click',
    (e) => {
      if (!e.detail) return;
      if (!blocked) {
        // Safari may deliver the second tap as a click without pointer events.
        if (
          !enabled ||
          e.detail < 2 ||
          e.button !== 0 ||
          e.defaultPrevented ||
          !elementOf(e.target as Node)?.closest('[data-turn-shield]')
        )
          return;
        options.interrupt();
        options.retap(e.clientX, e.clientY);
      }
      // A swipe, long press or handled tap must not also activate the page.
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    listeners
  );
  doc.addEventListener(
    'contextmenu',
    (e) => {
      if (custom && port.hasAttribute('data-touch-selection'))
        e.preventDefault();
    },
    listeners
  );
  function touchMove(e: TouchEvent) {
    if ((selecting || drag) && e.cancelable) e.preventDefault();
  }
  win.document.addEventListener('visibilitychange', cancel, { signal });
  signal.addEventListener('abort', cancel, { once: true });
  return {
    cancel,
    configure(
      gesture: boolean,
      settings: ReaderSettings['touchSelection'],
      axis: boolean,
      rtl: boolean,
      scrolling: boolean
    ) {
      const color = settings?.color;
      if (
        enabled !== gesture ||
        vertical !== axis ||
        reverse !== rtl ||
        includeMouse !== !!settings?.includeMouse ||
        custom !== !!color
      )
        cancel();
      if (color && !custom)
        doc.addEventListener('touchmove', touchMove, {
          ...listeners,
          passive: false,
        });
      else if (!color && custom)
        doc.removeEventListener('touchmove', touchMove, true);
      enabled = gesture;
      vertical = axis;
      reverse = rtl;
      custom = !!color;
      includeMouse = custom && !!settings?.includeMouse;
      if (color) selection.setColor(color);
      else {
        port.removeAttribute('data-touch-selection');
        selection.clear();
      }
      port.style.touchAction = enabled
        ? (scrolling ? (vertical ? 'pan-x ' : 'pan-y ') : '') + 'pinch-zoom'
        : '';
      port.style.overscrollBehavior = enabled || custom ? 'contain' : '';
    },
  };
}
