import type { ReaderSettings } from '../types.js';
import { curlGeometry } from './page-curl.js';
import {
  canSlideColumns,
  copyLeaf,
  fitTurnSheet,
  foldLight,
  turnLayer,
  turnPaper,
  turnShield,
} from './page-turn.js';
import type { TurnDrag } from './touch-controls.js';

export type PreviewFace = ReturnType<typeof copyLeaf>;

interface Options {
  effect: ReaderSettings['pageTurnAnimation'];
  sign: number;
  spread: boolean;
  offset?: number;
  previewMargin(layer: HTMLElement): void;
  prepare(face: PreviewFace, signal: AbortSignal): Promise<boolean>;
  commit(settled: Promise<void>, signal: AbortSignal): Promise<void>;
  release(): void;
  failure(error: unknown): void;
}

// A gesture owns only its preview. The live window and navigation history are
// updated once, after release. Cancellation never needs a reverse navigation.
export function dragPage(pages: HTMLElement, o: Options): TurnDrag {
  const doc = pages.ownerDocument,
    win = doc.defaultView!.parent;
  const port = pages.parentElement!,
    overlay = doc.getElementById('overlay')!;
  const margin = doc.getElementById('page-margin');
  const vertical = pages.style.writingMode.startsWith('vertical');
  const translate = (n: number, unit = 'px') =>
    (vertical ? 'translateY(' : 'translateX(') + n + unit + ')';
  const controller = new AbortController(),
    { signal } = controller;
  const effect =
    doc.hidden || win.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'none'
      : o.effect;
  const slideColumns = effect === 'slide' && canSlideColumns(pages);
  const direct = o.offset !== undefined && slideColumns;
  const original = pages.style.transform;
  let progress = 0,
    tilt = 0,
    raf = 0;
  let shield: HTMLElement | undefined;
  let render: ((p: number, bias: number) => void) | undefined;
  let complete: (() => void) | undefined;
  let phase:
    | 'dragging'
    | 'returning'
    | 'committing'
    | 'interrupted'
    | 'settled' = 'dragging';

  function reset() {
    if (direct) pages.style.transform = original;
    port.style.transform = overlay.style.transform = '';
    if (margin) margin.style.transform = '';
  }
  function cancel() {
    if (signal.aborted) return;
    controller.abort();
    win.cancelAnimationFrame(raf);
    complete?.();
    if (phase !== 'settled') reset();
    shield?.remove();
    o.release();
  }
  win.document.addEventListener(
    'visibilitychange',
    () => {
      if (win.document.hidden) cancel();
    },
    { signal }
  );

  async function prepare() {
    if (!effect || effect === 'none') return;
    shield = turnShield(doc);
    if (direct) {
      const next = margin?.cloneNode(false) as HTMLElement | undefined;
      if (next) {
        next.removeAttribute('id');
        next.style.transform = translate(-o.offset!);
        shield.append(next);
        o.previewMargin(next);
      }
      render = (p) => {
        const shift = translate(o.offset! * p);
        pages.style.transform = original + ' ' + shift;
        overlay.style.transform = shift;
        if (margin && next) {
          margin.style.transform = shift;
          next.style.transform = translate(o.offset! * (p - 1));
        }
      };
      return;
    }
    const sheet = fitTurnSheet(pages, shield, o.spread);
    if (!sheet) {
      shield.remove();
      return;
    }
    const { bounds, spread } = sheet;
    const root = turnLayer(shield);
    root.inert = true;
    root.style.visibility = 'hidden';
    const paper = turnPaper(pages);
    // A PDF slide moves the paper, leaving any translation panel in place.
    const front = effect === 'slide' && (bounds || !slideColumns)
      ? turnLayer(root)
      : undefined;
    if (front) {
      front.style.backgroundColor = paper;
      copyLeaf(pages, front, 0, bounds);
    }
    const incoming = turnLayer(root);
    incoming.style.backgroundColor = paper;
    const stage = turnLayer(incoming);
    // Move the paper from the first frame, including while a chapter or PDF
    // is loading. Reveal its text, annotations and tiles together when ready.
    stage.style.visibility = 'hidden';
    const face = copyLeaf(pages, stage, o.offset ?? 'empty', bounds);
    if (o.offset !== undefined) {
      face.pages.style.transform = original + ' ' + translate(o.offset);
    }
    let back: HTMLElement | undefined;
    if (effect === 'curl') {
      const pose = curlGeometry(root, o.sign, vertical, spread);
      const fold = turnLayer(root),
        ink = turnLayer(fold);
      const light = foldLight(root, vertical);
      fold.style.backgroundColor = paper;
      ink.style.opacity = spread ? '1' : '0.2';
      if (spread) back = ink;
      else copyLeaf(pages, ink, 0, bounds);
      render = (p, bias) => {
        const f = pose(p, bias);
        incoming.style.clipPath = f.reveal.clipPath;
        fold.style.clipPath = f.fold.clipPath;
        ink.style.transform = f.ink.transform;
        light.style.transform = f.light.transform;
        light.style.opacity = String(f.light.opacity);
      };
    } else {
      if (effect === 'cover') incoming.style.boxShadow = '0 0 18px #0003';
      render = (p) => {
        if (effect === 'slide') {
          const shift = translate(-o.sign * p * 100, '%');
          if (front) front.style.transform = shift;
          else {
            port.style.transform = overlay.style.transform = shift;
            if (margin) margin.style.transform = shift;
          }
        }
        incoming.style.transform = translate(o.sign * (1 - p) * 100, '%');
      };
    }
    render(progress, tilt);
    root.style.visibility = '';
    if (
      !(await o.prepare(face, signal)) ||
      signal.aborted ||
      phase === 'returning'
    )
      return;
    if (face.margin) o.previewMargin(face.margin);
    if (back) copyLeaf(face.pages, back);
    stage.style.visibility = '';
  }

  // Do not block a cancelled drag on speculative I/O. A failed preview falls
  // back to ordinary navigation, which owns error reporting.
  const ready = prepare().catch(() => {});
  function settle(commit: boolean) {
    return new Promise<void>((resolve) => {
      const from = progress,
        fromTilt = tilt,
        target = commit ? 1 : 0;
      complete = () => {
        win.cancelAnimationFrame(raf);
        if (!signal.aborted) render?.(target, 0);
        resolve();
      };
      if (
        signal.aborted ||
        phase === 'interrupted' ||
        !render ||
        from === target ||
        doc.hidden
      )
        return complete();
      const duration = Math.max(
        70,
        Math.abs(target - from) * (effect === 'curl' ? 310 : 210)
      );
      const start = win.performance.now();
      function tick(now: number) {
        if (signal.aborted) return resolve();
        const p = Math.min(1, Math.max(0, (now - start) / duration));
        const ease = 1 - (1 - p) ** 2;
        render!(from + (target - from) * ease, fromTilt * (1 - ease));
        if (p < 1) raf = win.requestAnimationFrame(tick);
        else resolve();
      }
      raf = win.requestAnimationFrame(tick);
    });
  }

  return {
    seek(p, bias) {
      if (signal.aborted || phase !== 'dragging') return;
      progress = p;
      tilt = bias;
      render?.(p, bias);
    },
    finish(commit) {
      if (signal.aborted || phase !== 'dragging') return;
      if (!commit) {
        phase = 'returning';
        if (render) void settle(false).then(cancel);
        else cancel();
        return;
      }
      phase = 'committing';
      const settled = ready
        .then(() => settle(true))
        .then(() => {
          complete = undefined;
          if (signal.aborted) return;
          // Leave a fully opaque destination over async navigation. In the
          // direct path place() replaces the transient transform in this task.
          if (!direct) reset();
          else {
            overlay.style.transform = '';
            if (margin) margin.style.transform = '';
          }
          phase = 'settled';
        });
      void o.commit(settled, signal).catch(o.failure).finally(cancel);
    },
    interrupt() {
      if (phase === 'returning' || phase === 'dragging') return cancel();
      if (phase !== 'committing') return;
      // A confirmed turn owns exactly one navigation. Fast-forward only its
      // visual tail so the next gesture starts at the destination.
      phase = 'interrupted';
      complete?.();
    },
    cancel,
  };
}
