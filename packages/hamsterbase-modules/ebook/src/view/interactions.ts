import type { ReaderOptions, ReaderSettings } from '../types.js';
import { supportsFrameEvents } from './frame.js';

type Direction = -1 | 1;

export function bindReaderControls(
  { container: paper, pageTurnButtons }: ReaderOptions,
  settings: () => ReaderSettings,
  turn: (direction: Direction) => Promise<void>,
  dismiss: () => void,
  signal: AbortSignal
) {
  const document = paper.ownerDocument;
  const window = document.defaultView!;
  // Match release to the active key or pointer ID when inputs overlap.
  let held: string | number | undefined;
  let timer: number | undefined;
  let pendingTurns = 0;

  function stop() {
    window.clearTimeout(timer);
    held = undefined;
  }
  async function step(direction: Direction) {
    pendingTurns++;
    try {
      await turn(direction);
    } catch (error) {
      if (signal.aborted) return;
      stop();
      if (pageTurnButtons?.onError) pageTurnButtons.onError(error);
      else console.error(error);
    } finally {
      pendingTurns--;
    }
  }
  function press(input: string | number, direction: Direction) {
    stop();
    held = input;
    function repeat() {
      // Skip busy ticks. Completing a render must never restart a released press.
      timer = window.setTimeout(repeat, settings().pageTurnIntervalMs ?? 200);
      if (!pendingTurns) void step(direction);
    }
    timer = window.setTimeout(repeat, settings().pageTurnDelayMs ?? 400);
    void step(direction);
  }
  function stopKey() {
    if (typeof held === 'string') stop();
  }
  function keyUp(event: KeyboardEvent) {
    if (event.key === held) stop();
  }
  function keyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.isComposing) {
      stop();
      dismiss();
      return;
    }
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!back && event.key !== 'ArrowRight' && event.key !== 'ArrowDown')
      return;
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const target = event.target as HTMLElement | null;
    if (
      target?.isContentEditable ||
      target?.closest?.(
        'input, textarea, select, [role="separator"], [role="tablist"]'
      )
    )
      return;
    event.preventDefault();
    if (!event.repeat) press(event.key, back ? -1 : 1);
  }

  function bindButton(button: HTMLButtonElement, direction: Direction) {
    function release(event: PointerEvent) {
      if (held === event.pointerId) stop();
    }
    button.addEventListener(
      'pointerdown',
      (event) => {
        if (!event.isPrimary || event.button !== 0 || button.disabled) return;
        button.setPointerCapture(event.pointerId);
        press(event.pointerId, direction);
      },
      { signal }
    );
    button.addEventListener('pointerup', release, { signal });
    button.addEventListener('pointercancel', release, { signal });
    button.addEventListener('lostpointercapture', release, { signal });
    button.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!event.repeat) press(event.key, direction);
      },
      { signal }
    );
    // Pointer clicks already turned on press. Keep assistive and scripted clicks.
    button.addEventListener(
      'click',
      (event) => {
        if (!event.detail) void step(direction);
      },
      { signal }
    );
    button.addEventListener('blur', stopKey, { signal });
  }
  if (pageTurnButtons) {
    bindButton(pageTurnButtons.previous, -1);
    bindButton(pageTurnButtons.next, 1);
  }
  signal.addEventListener('abort', stop, { once: true });
  document.addEventListener('visibilitychange', stop, { signal });
  window.addEventListener('blur', stop, { signal });
  window.addEventListener('keyup', keyUp, { signal, capture: true });
  paper.addEventListener('focusout', stopKey, { signal });
  paper.addEventListener('keydown', keyDown, { signal });
  const frame = paper.querySelector('iframe');
  const doc = frame?.contentDocument;
  if (!doc) return;
  // Keyboard events do not bubble across the reading frame. Some WebKit
  // versions also suppress host listeners in script-disabled frames.
  if (supportsFrameEvents(doc)) {
    doc.addEventListener('keydown', keyDown, { signal });
    doc.addEventListener('keyup', keyUp, { signal, capture: true });
    doc.defaultView?.addEventListener('blur', stopKey, { signal });
  }
}
