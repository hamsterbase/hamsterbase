import { supportsFrameEvents } from './frame.js';

// Overlay the native scrolling surface without taking space from the book.
// The host can capture pointer drags even in script-disabled WebKit frames.
export function createScrollbars(
  surface: HTMLElement,
  port: HTMLElement,
  signal: AbortSignal
) {
  function thumb(vertical: boolean) {
    const el = surface.ownerDocument.createElement('div');
    el.dataset.scrollThumb = vertical ? 'vertical' : 'horizontal';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:absolute;box-sizing:border-box;visibility:hidden;opacity:0;' +
      'border:3px solid transparent;border-radius:12px;background-clip:padding-box;' +
      'touch-action:none;user-select:none;cursor:default;transition:opacity 140ms, visibility 140ms;' +
      (vertical ? 'top:0;right:0;width:12px' : 'left:0;bottom:0;height:12px');
    surface.append(el);
    const offset = vertical ? 'scrollTop' : 'scrollLeft';
    const coordinate = vertical ? 'clientY' : 'clientX';
    let previous = 0,
      scale = 0,
      start = 0,
      position = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hovered = false,
      dragging = false;
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    function show() {
      clearTimeout(timer);
      el.style.visibility = 'visible';
      el.style.opacity = hovered || dragging ? '0.68' : '0.4';
      if (!hovered && !dragging)
        timer = setTimeout(() => {
          el.style.opacity = '0';
          el.style.visibility = 'hidden';
        }, 900);
    }
    el.addEventListener('pointerenter', () => {
      hovered = true;
      show();
    });
    el.addEventListener('pointerleave', () => {
      hovered = false;
      show();
    });
    el.addEventListener('lostpointercapture', () => {
      dragging = false;
      hovered = el.matches(':hover');
      show();
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      dragging = true;
      position = port[offset];
      start = e[coordinate];
    });
    el.addEventListener('pointermove', (e) => {
      if (el.hasPointerCapture(e.pointerId))
        port[offset] = position + (e[coordinate] - start) * scale;
    });
    el.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) return;
        e.preventDefault();
        const unit =
          e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? port.clientHeight : 1;
        port.scrollBy(e.deltaX * unit, e.deltaY * unit);
      },
      { passive: false }
    );

    return (color?: string) => {
      if (port.style.overflow !== 'auto') {
        el.hidden = true;
        return;
      }
      const view = vertical ? port.clientHeight : port.clientWidth;
      const total = vertical ? port.scrollHeight : port.scrollWidth;
      const range = total - view;
      const size = Math.max(24, (view * view) / total);
      el.hidden = range <= 0 || size >= view;
      if (el.hidden) return;
      scale = range / (view - size);
      const value = Math.max(0, Math.min(range, port[offset]));
      el.style.backgroundColor = color || 'CanvasText';
      el.style[vertical ? 'height' : 'width'] = size + 'px';
      el.style.transform =
        (vertical ? 'translateY(' : 'translateX(') + value / scale + 'px)';
      if (previous === value) return;
      previous = value;
      show();
    };
  }
  const vertical = thumb(true),
    horizontal = thumb(false);
  return (color?: string) => {
    vertical(color);
    horizontal(color);
  };
}

export function listenForScroll(
  port: HTMLElement,
  host: Document,
  active: () => boolean,
  listener: () => void
) {
  if (supportsFrameEvents(port)) {
    port.addEventListener('scroll', listener, { passive: true });
    return () => port.removeEventListener('scroll', listener);
  }
  const win = host.defaultView!;
  let top = port.scrollTop,
    left = port.scrollLeft,
    timer: number | undefined;
  function poll() {
    if (!active() || (top === port.scrollTop && left === port.scrollLeft))
      return;
    top = port.scrollTop;
    left = port.scrollLeft;
    listener();
  }
  function visibility() {
    win.clearInterval(timer);
    if (!host.hidden) {
      poll();
      timer = win.setInterval(poll, 50);
    }
  }
  visibility();
  host.addEventListener('visibilitychange', visibility);
  return () => {
    win.clearInterval(timer);
    host.removeEventListener('visibilitychange', visibility);
  };
}
