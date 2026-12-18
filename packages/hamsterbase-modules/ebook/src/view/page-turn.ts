import type { ReaderSettings } from '../types.js';
import { curlFrames } from './page-curl.js';
import { placeLayer, visibleRect } from './visible-range.js';

type Effect = ReaderSettings['pageTurnAnimation'];

// Earlier blocks determine column breaks, so preserve them. Skip the tail
// beyond the requested screen without measuring each paragraph in a chapter.
function copyFlow(article: Element, pages: HTMLElement, offset: number) {
  const blocks = article.children;
  if (blocks.length < 24 || !pages.classList.contains('flow-pages'))
    return article.cloneNode(true);
  const vertical = pages.style.writingMode.startsWith('vertical');
  const reverse = pages.style.direction === 'rtl';
  const view = pages.parentElement!.getBoundingClientRect();
  let lo = 0,
    hi = blocks.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const r = blocks[mid].getBoundingClientRect();
    const beyond = reverse
      ? (vertical ? r.bottom - view.top : r.right - view.left) + offset <= 0
      : (vertical ? r.top - view.bottom : r.left - view.right) + offset >= 0;
    if (r.width && r.height && beyond) hi = mid;
    else lo = mid + 1;
  }
  if (lo === blocks.length) return article.cloneNode(true);
  const range = article.ownerDocument.createRange();
  range.selectNodeContents(article);
  range.setEndAfter(blocks[lo]);
  const copy = article.cloneNode(false);
  copy.appendChild(range.cloneContents());
  return copy;
}

// Keep each face isolated so its IDs, links and text cannot enter reader queries.
export function copyLeaf(
  pages: HTMLElement,
  layer: HTMLElement,
  target: number | 'empty' = 0,
  bounds?: DOMRect
) {
  const doc = pages.ownerDocument;
  const port = pages.parentElement!;
  const copy = port.cloneNode(false) as HTMLElement;
  const content = pages.cloneNode(false) as HTMLElement;
  const panels = new Map<HTMLElement, number>();
  if (target !== 'empty')
    for (const article of pages.children) {
      if (article.classList.contains('flow')) {
        content.appendChild(copyFlow(article, pages, target));
        continue;
      }
      // PDF text and link layers are invisible. Only copy the decoded tiles.
      const pdf = article.querySelector('[data-pdf-page]');
      const page = article.cloneNode(!pdf);
      // Some browsers ignore attachShadow({ clonable: true }). Restore the
      // fixed-layout document for the page back and selection magnifier.
      if (!pdf && article.classList.contains('fixed')) {
        const source = article.querySelector('[data-fixed-html]')?.shadowRoot;
        const host = (page as Element).querySelector('[data-fixed-html]');
        if (source && host && !host.shadowRoot) {
          const shadow = host.attachShadow({ mode: 'open' });
          for (const child of source.childNodes)
            shadow.append(child.cloneNode(true));
        }
      }
      if (pdf) {
        const tiles = pdf.cloneNode(false);
        for (const tile of pdf.querySelectorAll('[data-pdf-tile]'))
          tiles.appendChild(tile.cloneNode(true));
        const clip = pdf.parentElement!.cloneNode(false);
        clip.appendChild(tiles);
        page.appendChild(clip);
        const panel = article.querySelector<HTMLElement>(
          '[data-pdf-translation]'
        );
        if (panel) {
          const clone = panel.cloneNode(true) as HTMLElement;
          page.appendChild(clone);
          panels.set(clone, panel.scrollTop);
        }
      }
      content.appendChild(page);
    }
  copy.append(content);
  const shadow = layer.attachShadow({ mode: 'open' });
  for (const style of doc.head.querySelectorAll('style'))
    shadow.append(style.cloneNode(true));
  const root = pages.getRootNode() as Document | ShadowRoot;
  const overlay = root
    .getElementById('overlay')!
    .cloneNode(!target) as HTMLElement;
  if (bounds) {
    // Keep the original viewport layout and scroll offset inside the smaller
    // moving sheet. Only the origin of the viewport changes.
    for (const el of [copy, overlay])
      Object.assign(el.style, {
        position: 'absolute',
        left: -bounds.left + 'px',
        top: -bounds.top + 'px',
        width: '100vw',
        height: '100vh',
      });
  }
  shadow.append(copy, overlay);
  const margin = root.getElementById('page-margin')?.cloneNode(!target) as
    | HTMLElement
    | undefined;
  if (margin) shadow.append(margin);

  for (const [panel, top] of panels) panel.scrollTop = top;
  copy.scrollLeft = port.scrollLeft;
  copy.scrollTop = port.scrollTop;
  return { port: copy, pages: content, overlay, margin };
}

export function turnLayer(parent: HTMLElement) {
  const el = parent.ownerDocument.createElement('div');
  el.style.cssText =
    'position:absolute;inset:0;transform-origin:0 0;overflow:hidden';
  parent.append(el);
  return el;
}

// Block links on a page that is still covered, but allow the gesture
// controller to take over a second swipe without waiting for the animation.
export function turnShield(doc: Document) {
  const shield = turnLayer(doc.body);
  shield.dataset.turnShield = '';
  shield.style.cssText +=
    ';position:fixed;z-index:1;user-select:none;touch-action:pinch-zoom;-webkit-touch-callout:none';
  return shield;
}

export function foldLight(root: HTMLElement, vertical: boolean) {
  const light = turnLayer(root);
  light.style.background = `linear-gradient(to ${
    vertical ? 'bottom' : 'right'
  }, transparent,#0001 23%,#fff4 39%,#fff1 45%,#0002 49%,#0005 51%,#0002 63%,transparent)`;
  return light;
}

interface LiveSlide {
  offset: number;
  mark(offset?: number): void;
}

// 横屏刘海或竖排文字可能使一列的步长短于整张纸，直接移动列会提前露出相邻页的页眉。
export function canSlideColumns(pages: HTMLElement) {
  const port = pages.parentElement!;
  if (!port.hasAttribute('data-turn-container')) return true;
  const viewport = pages.ownerDocument.documentElement;
  return pages.style.writingMode.startsWith('vertical')
    ? port.clientHeight === viewport.clientHeight
    : port.clientWidth === viewport.clientWidth;
}

// The two screens already share a column container. After the synchronous
// column change, animate from the old transform without copying either page.
function prepareSlide(pages: HTMLElement, vertical: boolean, slide: LiveSlide) {
  const doc = pages.ownerDocument;
  const port = pages.parentElement!;
  const overlay = doc.getElementById('overlay')!;
  const shield = turnShield(doc);
  const margin = doc.getElementById('page-margin');
  const previous = margin?.cloneNode(true) as HTMLElement | undefined;
  if (previous) {
    previous.removeAttribute('id');
    shield.append(previous);
  }
  const from = pages.style.transform;
  const overflow = port.style.overflow;
  let motion: Animation | undefined;
  let marginMotion: Animation | undefined;
  return {
    play() {
      const timing = { duration: 210, easing: 'ease-out' };
      // Measure both pages at rest. WebKit can sample two simultaneous
      // animations at slightly different times, so move the ink and text
      // together and let the iframe clip the neighbouring column.
      slide.mark(-slide.offset);
      const translate = (offset: number) => ({
        transform: (vertical ? 'translateY(' : 'translateX(') + offset + 'px)',
      });
      const enter = [translate(-slide.offset), translate(0)];
      if (margin && previous) {
        marginMotion = margin.animate(enter, timing);
        previous.animate([translate(0), translate(slide.offset)], timing);
      }
      if (overlay.firstChild) {
        port.style.overflow = 'visible';
        port.append(overlay);
        motion = port.animate(enter, timing);
      } else {
        motion = pages.animate(
          [{ transform: from }, { transform: pages.style.transform }],
          timing
        );
      }
      return motion.finished;
    },
    remove() {
      motion?.cancel();
      marginMotion?.cancel();
      if (overlay.parentElement === port) {
        port.after(overlay);
        port.style.overflow = overflow;
      }
      shield.remove();
      if (overlay.style.overflow) slide.mark();
    },
  };
}

export function fitTurnSheet(
  pages: HTMLElement,
  shield: HTMLElement,
  spread: boolean
) {
  if (pages.parentElement!.hasAttribute('data-turn-container'))
    return { bounds: undefined, spread };
  const clips = pages.querySelectorAll('[data-pdf-clip]');
  if (!clips.length) return { bounds: undefined, spread };
  const viewport = pages.parentElement!.getBoundingClientRect();
  const areas = Array.from(clips, (clip) =>
    visibleRect(clip, viewport)
  ).filter((rect) => rect !== undefined);
  if (!areas.length) return;
  const left = Math.min(...areas.map((r) => r.left));
  const top = Math.min(...areas.map((r) => r.top));
  const right = Math.max(...areas.map((r) => r.right));
  const bottom = Math.max(...areas.map((r) => r.bottom));
  const rect = new DOMRect(left, top, right - left, bottom - top);
  placeLayer(shield, rect);
  // Cropped odd and even pages can have different heights.
  if (areas.length > 1) {
    const path = areas.map(
      (r) =>
        `M${r.left - left} ${r.top - top}h${r.width}v${r.height}h-${r.width}Z`
    );
    shield.style.clipPath = `path("${path.join(' ')}")`;
  }
  return { bounds: rect, spread: areas.length > 1 };
}

export function turnPaper(pages: HTMLElement) {
  const port = pages.parentElement!;
  return (
    port.style.getPropertyValue('--hb-turn-paper') ||
    pages.querySelector('article')?.style.backgroundColor ||
    port.style.backgroundColor ||
    port.style.getPropertyValue('--hb-image-paper') ||
    'Canvas'
  );
}

function prepareTurn(
  pages: HTMLElement,
  sign: number,
  vertical: boolean,
  spread: boolean,
  effect: Effect
) {
  const doc = pages.ownerDocument;
  const paper = turnPaper(pages);
  const shield = turnShield(doc);
  const sheet = fitTurnSheet(pages, shield, spread);
  if (!sheet) {
    shield.remove();
    return;
  }
  spread = sheet.spread;
  const copy = (layer: HTMLElement) => copyLeaf(pages, layer, 0, sheet.bounds);
  const root = turnLayer(shield);
  root.inert = true;
  const front = turnLayer(root);
  front.style.backgroundColor = paper;
  function remove() {
    for (const animation of root.getAnimations({ subtree: true }))
      animation.cancel();
    shield.remove();
  }

  function prepareMotion() {
    const incoming = turnLayer(root);
    incoming.style.visibility = 'hidden';
    incoming.style.backgroundColor = paper;
    if (effect === 'cover') incoming.style.boxShadow = '0 0 18px #0003';
    const translate = (offset: number) => ({
      transform: (vertical ? 'translateY' : 'translateX') + '(' + offset + '%)',
    });
    const timing = {
      duration: 230,
      easing: 'ease-in-out',
      fill: 'both',
    } as const;
    return () => {
      copy(incoming);
      incoming.style.visibility = '';
      if (effect === 'slide')
        front.animate([translate(0), translate(-sign * 100)], timing);
      return incoming.animate([translate(sign * 100), translate(0)], timing)
        .finished;
    };
  }

  function prepareCurl() {
    const frames = curlFrames(root, sign, vertical, spread);
    const fold = turnLayer(root),
      ink = turnLayer(fold),
      light = foldLight(root, vertical);
    fold.style.backgroundColor = paper;
    fold.style.visibility = light.style.visibility = 'hidden';
    ink.style.opacity = spread ? '1' : '0.2';
    if (!spread) copy(ink);
    function animate(el: HTMLElement, name: keyof (typeof frames)[number]) {
      return el.animate(
        frames.map((f) => f[name]),
        { duration: 460, fill: 'both' }
      );
    }
    return () => {
      if (spread) copy(ink);
      fold.style.visibility = light.style.visibility = '';
      animate(front, 'front');
      animate(fold, 'fold');
      animate(ink, 'ink');
      return animate(light, 'light').finished;
    };
  }

  try {
    copy(front);
    return {
      remove,
      play: effect === 'curl' ? prepareCurl() : prepareMotion(),
    };
  } catch (error) {
    remove();
    throw error;
  }
}

export class PageTurn {
  private stop?: () => void;
  private playing = false;

  constructor(private notes: HTMLElement, public effect: Effect) {}

  get enabled() {
    return (
      this.effect === 'curl' ||
      this.effect === 'cover' ||
      this.effect === 'slide'
    );
  }

  cancel() {
    this.stop?.();
  }

  // A new touch can skip an animation, but must not uncover a pending update.
  interrupt() {
    if (this.playing) this.cancel();
  }

  async play(
    pages: HTMLElement,
    sign: number,
    spread: boolean,
    update: () => Promise<void>,
    slide?: LiveSlide
  ) {
    const doc = pages.ownerDocument;
    const effect = this.effect;
    if (
      doc.hidden ||
      !pages.animate ||
      !doc.documentElement.clientWidth ||
      !doc.documentElement.clientHeight ||
      doc.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return update();

    const vertical = pages.style.writingMode.startsWith('vertical');
    let turn;
    try {
      turn = slide
        ? prepareSlide(pages, vertical, slide)
        : prepareTurn(pages, sign, vertical, spread, effect);
    } catch {
      return update();
    }
    if (!turn) return update();

    this.notes.hidden = true;
    const cleanup = () => {
      if (this.stop !== cleanup) return;
      this.stop = undefined;
      this.playing = false;
      turn.remove();
      this.notes.hidden = false;
    };
    this.stop = cleanup;
    // Navigation must start in this task, even if the iframe is about to be
    // removed or the layout changes before the next animation frame.
    try {
      await update();
    } catch (error) {
      cleanup();
      throw error;
    }
    if (this.stop !== cleanup) return;
    try {
      this.playing = true;
      turn.play().then(cleanup, cleanup);
    } catch {
      cleanup();
    }
  }
}
