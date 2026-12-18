import type {
  SourcePoint,
  TextLayer,
  TranslationMode,
  TranslationState,
  TranslationUpdate,
} from '../types.js';
import { proseLanguage } from './typography.js';
import { placeLayer, visibleIn, visibleRect } from './visible-range.js';
import { events } from '../events.js';
import { pdfParagraphs, translationId } from '../translation.js';

// Prefetched paragraphs and neighbouring PDF pages can be mounted off screen.
function translationAreas(port: HTMLElement) {
  const blocks = port.querySelectorAll('[data-translating]');
  if (!blocks.length) return [];
  const viewport = port.getBoundingClientRect();
  const visible = visibleIn(viewport);
  const areas: DOMRect[] = [];
  for (const block of blocks) {
    const clip = block.querySelector('[data-pdf-clip]');
    if (clip) {
      const rect = visibleRect(clip, viewport);
      if (rect) areas.push(rect);
    } else if (Array.from(block.getClientRects()).some(visible)) {
      return [viewport];
    }
  }
  return areas;
}

export class Translations {
  mode: TranslationMode = 'original';
  readonly states = new Map<string, TranslationState>();
  readonly retry = events<string>();

  // Keep indicators outside the scaled pages and their animation copies.
  updateProgress(port: HTMLElement) {
    const doc = port.ownerDocument;
    const layers = doc.querySelectorAll<HTMLElement>(
      'body > .translation-progress'
    );
    const areas = this.mode === 'original' ? [] : translationAreas(port);
    areas.forEach((rect, i) => {
      const el = layers[i] ?? doc.createElement('div');
      if (!layers[i]) {
        el.className = 'translation-progress';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-label', '正在翻译');
        el.append(doc.createElement('span'));
        doc.body.append(el);
      }
      placeLayer(el, rect);
    });
    for (let i = areas.length; i < layers.length; i++) layers[i].remove();
  }

  // Script-disabled WebKit frames suppress even host click listeners. The
  // native checkbox still records activation by keyboard or pointer.
  watchRetries(doc: Document, signal: AbortSignal) {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    // Section construction may finish long before the page is mounted.
    const observer = new MutationObserver((records) => {
      if (timer || !records.some((record) => record.addedNodes.length)) return;
      if (!doc.querySelector('[data-retry]')) return;
      if (signal.aborted) return;
      timer = setInterval(() => {
        if (doc.hidden) return;
        const inputs = doc.querySelectorAll<HTMLInputElement>('[data-retry]');
        if (!inputs.length) return stop();
        for (const input of inputs) {
          if (!input.checked) continue;
          input.checked = false;
          this.retry.emit(input.dataset.retry!);
        }
      }, 120);
    });
    observer.observe(doc.body, { childList: true, subtree: true });
    signal.addEventListener(
      'abort',
      () => {
        observer.disconnect();
        stop();
      },
      { once: true }
    );
  }

  update(items: readonly TranslationUpdate[]) {
    let geometry = false;
    for (const { id, state } of items) {
      geometry ||=
        state.status === 'translated' ||
        this.states.get(id)?.status === 'translated';
      this.states.set(id, state);
    }
    return geometry;
  }
}

// Pagination can trim or remove the rendered span. Keep the undecorated
// value separately so another block's update never restores the trimmed text.
const rendered = new WeakMap<
  HTMLElement,
  { mode: TranslationMode; text: string }
>();

function hideOriginal(parent: HTMLElement) {
  const keep = 'img, svg, [data-hb-o]';
  for (const node of Array.from(parent.childNodes)) {
    if (node.nodeType === 1) {
      const el = node as HTMLElement;
      if (el.matches(keep)) continue;
      if (el.querySelector(keep)) {
        hideOriginal(el);
        continue;
      }
    }
    const original = parent.ownerDocument.createElement('span');
    original.dataset.original = '';
    original.hidden = true;
    node.replaceWith(original);
    original.append(node);
  }
}

function decorate(
  block: HTMLElement,
  id: string,
  state: TranslationState | undefined,
  mode: TranslationMode
) {
  const existing = block.querySelector<HTMLElement>(
    ':scope > [data-translation]'
  );
  if (state?.status === 'translated') {
    const value = rendered.get(block);
    if (value?.mode === mode && value.text === state.text) return;
  } else if (
    existing &&
    existing.dataset.translation === state?.status &&
    existing.dataset.mode === mode
  )
    return;
  rendered.delete(block);
  existing?.remove();
  for (const wrapper of block.querySelectorAll('[data-original]')) {
    if (wrapper.closest('[data-hb-o]') === block)
      wrapper.replaceWith(...Array.from(wrapper.childNodes));
  }
  if (
    !state ||
    mode === 'original' ||
    state.status === 'pending' ||
    state.status === 'translating'
  )
    return;
  const doc = block.ownerDocument;
  const el = doc.createElement('span');
  el.dataset.translation = state.status;
  el.dataset.mode = mode;
  if (state.status === 'translated') {
    rendered.set(block, { mode, text: state.text });
    if (mode === 'translated') hideOriginal(block);
    el.textContent = state.text;
    el.dir = 'auto';
  } else {
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.dataset.retry = id;
    input.title = '翻译失败，点击重试';
    input.setAttribute('role', 'button');
    input.setAttribute('aria-label', '重新翻译此段');
    el.append(input);
  }
  block.append(el);
}

// Each section keeps its original DOM alive, including links and annotations.
export function flowTranslations(
  el: HTMLElement,
  source: Exclude<SourcePoint, { kind: 'page' }>,
  data: Translations
) {
  let active = false;
  return () => {
    if (!active && data.mode === 'original') return;
    active = data.mode !== 'original';
    const seen = new Set<string>();
    const blocks = Array.from(el.querySelectorAll<HTMLElement>('[data-hb-o]'));
    // A reopened wrapper and a continued paragraph can share an offset.
    for (const block of blocks.reverse()) {
      const id = translationId({
        ...source,
        offset: Number(block.dataset.hbO),
      });
      if (seen.has(id)) continue;
      seen.add(id);
      const state = active ? data.states.get(id) : undefined;
      block.toggleAttribute(
        'data-translating',
        state?.status === 'translating'
      );
      if (
        state ||
        rendered.has(block) ||
        block.querySelector(':scope > [data-translation]')
      )
        decorate(block, id, state, data.mode);
    }
    return seen;
  };
}

export function pdfTranslations(
  el: HTMLElement,
  page: number,
  layer: TextLayer | undefined,
  data: Translations
) {
  let panel: HTMLElement | undefined;
  let rows: { block: HTMLElement; id: string; text: string }[] = [];
  return () => {
    if (
      data.mode === 'original' ||
      (data.mode === 'translated' && !layer?.runs.length)
    ) {
      panel?.remove();
      el.removeAttribute('data-translating');
      panel = undefined;
      rows = [];
      return;
    }
    if (!panel) {
      panel = el.ownerDocument.createElement('div');
      panel.className = 'flow';
      panel.dataset.pdfTranslation = '';
      panel.setAttribute('aria-label', '本页译文');
      for (const { text, char } of layer ? pdfParagraphs(layer) : []) {
        const block = el.ownerDocument.createElement('p');
        block.dataset.prose = '';
        panel.append(block);
        rows.push({
          block,
          id: translationId({ kind: 'page', page, char }),
          text,
        });
      }
      if (!rows.length) panel.textContent = '本页没有可翻译的文字层';
      el.append(panel);
    }
    panel.style.width = data.mode === 'bilingual' ? '50%' : '100%';
    let translating = false;
    for (const { block, id, text } of rows) {
      const state = data.states.get(id);
      translating ||= state?.status === 'translating';
      const translated = state?.status === 'translated';
      const value = translated ? state.text : text;
      if (
        block.firstChild?.textContent !== value ||
        (translated && block.childElementCount)
      ) {
        block.textContent = value;
        block.toggleAttribute(
          'data-indent',
          proseLanguage(block, value) === 'zh'
        );
      }
      if (!translated) decorate(block, id, state, 'bilingual');
    }
    el.toggleAttribute('data-translating', translating);
    return panel;
  };
}
