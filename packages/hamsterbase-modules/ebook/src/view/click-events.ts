import { supportsFrameEvents } from './frame.js';
import { prepareWebKitLinks } from './link-events.js';
import { elementOf } from './selection.js';

export function listenForClicks(
  frame: HTMLIFrameElement,
  port: HTMLElement,
  signal: AbortSignal,
  activate: (target: Element, event?: MouseEvent) => void
) {
  const doc = frame.contentDocument!;
  if (supportsFrameEvents(doc)) {
    // Mobile WebKit may skip the click on plain text when the only
    // listener is on the document. Delegate from the reading surface.
    port.addEventListener(
      'click',
      (event) => {
        const target = elementOf(event.composedPath()[0] as Node);
        if (target && !event.defaultPrevented && event.button === 0)
          activate(target, event);
      },
      { signal }
    );
    return;
  }

  // In script-disabled WebKit, :active also matches right and middle presses.
  // A summary toggles its empty details only on a primary click. Both wrappers
  // are boxless so the port keeps its layout and native selection.
  const details = doc.createElement('details');
  const summary = doc.createElement('summary');
  details.setAttribute('role', 'presentation');
  summary.setAttribute('role', 'presentation');
  summary.tabIndex = -1;
  details.style.display = 'contents';
  summary.style.cssText =
    'display:contents;-webkit-user-select:text;user-select:text';
  port.before(details);
  details.append(summary);
  summary.append(port);

  // Focus enters the sandbox on press. Return it to the host for keyboard
  // controls and the next press, even for a non-focusable reader container.
  const host = frame.ownerDocument;
  const win = host.defaultView!;
  const surface = frame.parentElement!;
  surface.tabIndex = -1;
  function hit(
    root: Document | ShadowRoot,
    state: ':active' | ':hover'
  ): Element | undefined {
    const path = root.querySelectorAll(state);
    const last = path[path.length - 1];
    return last?.shadowRoot ? hit(last.shadowRoot, state) : last;
  }
  function focusHost() {
    if (!signal.aborted && host.activeElement === frame)
      surface.focus({ preventScroll: true });
  }

  // Hover can be stale after selection or absent on touch. Keep the original
  // press target even for text so releasing over an image won't select it.
  let pressed: { target: Element; hovered: boolean } | undefined;
  function press() {
    if (host.activeElement !== frame) return;
    win.setTimeout(focusHost, 0);
    const target = hit(doc, ':active');
    if (!target) return;
    const current = { target, hovered: target.matches(':hover') };
    pressed = current;
    // A cancelled drag or a secondary click never toggles the summary.
    function clear() {
      if (signal.aborted || pressed !== current) return;
      if (frame.matches(':active')) win.requestAnimationFrame(clear);
      else pressed = undefined;
    }
    win.requestAnimationFrame(clear);
  }
  win.addEventListener('blur', press, { signal });

  // A click can move focus directly from an outer page into the book, skipping
  // the embedding window's blur. The native toggle still identifies a click.
  const observer = new MutationObserver(() => {
    if (!details.open) return;
    details.open = false;
    const start = pressed;
    pressed = undefined;
    const target = start?.target ?? hit(doc, ':hover');
    focusHost();
    if (
      !target?.isConnected ||
      (start?.hovered && !target.matches(':hover')) ||
      !target.closest('img,svg') ||
      target.closest('a[data-hb-ext],a[data-hb-href],a[data-link]')
    )
      return;
    activate(target);
  });
  observer.observe(details, { attributeFilter: ['open'] });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  focusHost();
  return prepareWebKitLinks(doc, activate, signal);
}
