import { elementOf } from './selection.js';

interface ClickHandlers {
  signal: AbortSignal;
  nativeEvents: boolean;
  hitTest(x: number, y: number): string | undefined;
  select(id: string): void;
}

export function listenForAnnotationClicks(
  frame: HTMLIFrameElement,
  handlers: ClickHandlers
) {
  if (!handlers.nativeEvents) return listenForActiveTarget(frame, handlers);

  const { signal, hitTest, select } = handlers;
  const doc = frame.contentDocument!;
  const selected = () => doc.getSelection()?.isCollapsed === false;
  let start: { x: number; y: number } | undefined;
  let blocked = false;
  doc.addEventListener(
    'pointerdown',
    (e) => {
      // The default action can collapse an existing selection before click.
      blocked = e.button !== 0 || !e.isPrimary || selected();
      start = { x: e.clientX, y: e.clientY };
    },
    { signal }
  );
  function moved(e: MouseEvent) {
    if (!start || blocked) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    // Allow four CSS pixels of jitter. A drag may return to its start.
    if (dx * dx + dy * dy > 16) blocked = true;
  }
  doc.addEventListener('pointermove', moved, { signal });
  doc.addEventListener(
    'pointerup',
    (e) => {
      moved(e);
      start = undefined;
      blocked ||= selected();
    },
    { signal }
  );
  doc.addEventListener(
    'pointercancel',
    () => {
      start = undefined;
      blocked = true;
    },
    { signal }
  );
  doc.addEventListener(
    'click',
    (e) => {
      if (blocked || e.defaultPrevented || e.button !== 0 || selected()) return;
      if (elementOf(e.composedPath()[0] as Node)?.closest('a')) return;
      const id = hitTest(e.clientX, e.clientY);
      if (id !== undefined) select(id);
    },
    { signal }
  );
}

// Some WebKit versions suppress listeners inside the script-disabled frame.
// The host loses focus on press, before the native selection changes.
function listenForActiveTarget(
  frame: HTMLIFrameElement,
  { signal, select }: ClickHandlers
) {
  const doc = frame.contentDocument!;
  const host = frame.ownerDocument;
  const win = host.defaultView!;
  const surface = frame.parentElement!;
  surface.tabIndex = -1;
  let pending = 0;

  function press() {
    if (host.activeElement !== frame || !doc.body.matches(':active')) return;
    win.cancelAnimationFrame(pending);
    const root = doc.querySelector('article.fixed > div:active')?.shadowRoot ?? doc;
    const target = root.querySelector<HTMLElement>(
      '[data-annotation-target]:active'
    );
    const sel = doc.getSelection()!;
    const blocked = !sel.isCollapsed;
    function release() {
      // Return focus to the host for keyboard controls and the next press.
      if (host.activeElement === frame) surface.focus({ preventScroll: true });
      if (blocked || !target?.isConnected || !sel.isCollapsed) return;
      if (doc.body.matches(':active')) {
        pending = win.requestAnimationFrame(release);
        return;
      }
      // The selection edge can cover the first or last line during a press.
      if (
        !target.matches(':hover') &&
        !doc.querySelector('[data-selection-edge]:hover')
      )
        return;
      select(target.dataset.annotationTarget!);
    }
    pending = win.requestAnimationFrame(release);
  }
  win.addEventListener('blur', press, { signal });
  signal.addEventListener('abort', () => win.cancelAnimationFrame(pending));
}
