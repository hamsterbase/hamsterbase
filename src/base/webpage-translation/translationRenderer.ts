import type { TranslationMode } from '@hamsterbase/domain';
import { localize } from '@/base/locales/nls';
import { captureReadingPosition } from '@hamsterbase-modules/reading-position';
import { translationReadingPosition } from '@hamsterbase-modules/webpage-reader';
import {
  restoreInlineCode,
  type TranslationBlock,
} from '@hamsterbase-modules/webpage-reader/translation-blocks';
import {
  attachTranslationAnnotation,
  type TranslationAnnotationActions,
} from './translationAnnotation';
interface BlockView {
  source: HTMLElement;
  inlineCode: ReadonlyMap<string, string>;
  host: HTMLElement;
  content: HTMLElement;
  retry: HTMLButtonElement;
}

const shadowStyle = `
  :host { position: relative; color: var(--hb-body); }
  span { white-space: pre-wrap; }
  code { font-family: var(--hb-font-mono); background-color: var(--hb-soft); }
  button { font: inherit; font-size: .82em; cursor: pointer; border: 0; border-radius: .3em;
    color: var(--hb-accent); background: var(--hb-soft); padding: .16em .5em; }
  :host([data-status="loading"]) span, :host([data-status="error"]) span { font-size: .85em; color: var(--hb-muted); }
  .annotation { display: var(--hb-translation-marker, none); margin-inline-start: .4em; }
  .add-annotation { display: none; position: absolute; inset-inline-end: 0; top: -.65em;
    align-items: center; justify-content: center; width: 1.9em; height: 1.9em; opacity: 0;
    pointer-events: none; border: 1px solid var(--hb-line); border-radius: .45em;
    background: var(--hb-canvas); transition: opacity 150ms ease-out; user-select: none; }
  :host([data-status="ready"]) .add-annotation { display: inline-flex; }
  :host(:hover) .add-annotation, .add-annotation:focus-visible { opacity: 1; pointer-events: auto; }
  @media (prefers-reduced-motion: reduce) { .add-annotation { transition: none; } }
`;

export class TranslationRenderer {
  private readonly views = new Map<string, BlockView[]>();
  private positionPending = false;
  constructor(
    private readonly doc: Document,
    blocks: readonly TranslationBlock[],
    retryBlock: (id: string) => void,
    annotations?: TranslationAnnotationActions,
    private readonly onLayoutScroll?: () => void,
  ) {
    for (const { id, source, inlineCode } of blocks) {
      const host = doc.createElement('hb-translation');
      host.dataset.hbTranslation = '';
      host.dataset.blockHash = id;
      const shadow = host.attachShadow({ mode: 'open' });
      const style = doc.createElement('style');
      style.textContent = shadowStyle;
      const content = doc.createElement('span');
      const retry = doc.createElement('button');
      retry.type = 'button';
      retry.textContent = localize('common.retry');
      retry.hidden = true;
      retry.addEventListener('click', (event) => {
        event.stopPropagation();
        retryBlock(id);
      });
      const marker = doc.createElement('button');
      marker.type = 'button';
      marker.className = 'annotation';
      marker.textContent = localize('translation.annotatedSource');
      marker.setAttribute('aria-expanded', 'false');
      marker.addEventListener('click', (event) => {
        event.stopPropagation();
        marker.setAttribute('aria-expanded', String(source.toggleAttribute('data-hb-expanded')));
      });
      shadow.append(style, content, retry, marker);
      if (annotations)
        attachTranslationAnnotation(
          shadow,
          content,
          source,
          annotations,
          localize('annotation.add'),
        );
      source.dataset.hbSource = '';
      source.after(host);
      const group = this.views.get(id) ?? [];
      group.push({ source, inlineCode, host, content, retry });
      this.views.set(id, group);
    }
  }

  /** 同批译文一起重排，在本次绘制之前只校正一次滚动位置。 */
  private preservePosition() {
    const view = this.doc.defaultView;
    if (this.positionPending || !view || view.scrollY <= 0) return;
    const restore = captureReadingPosition(view, translationReadingPosition);
    if (!restore) return;
    const scrollY = view.scrollY;
    this.positionPending = true;
    queueMicrotask(() => {
      if (!this.positionPending) return;
      this.positionPending = false;
      restore();
      if (view.scrollY !== scrollY) this.onLayoutScroll?.();
    });
  }

  mode(value: TranslationMode | 'off') {
    const root = this.doc.documentElement;
    if (root.dataset.hbTranslateMode === value) return;
    this.preservePosition();
    root.dataset.hbTranslateMode = value;
  }

  show(id: string, status: 'ready' | 'loading' | 'error' | 'idle', text = '') {
    for (const view of this.views.get(id) ?? []) {
      if (this.doc.documentElement.dataset.hbTranslateMode !== 'off') this.preservePosition();
      view.host.dataset.status = status;
      view.source.dataset.hbTranslationStatus = status;
      if (status === 'ready' && view.inlineCode.size) {
        view.content.replaceChildren(restoreInlineCode(view, text));
      } else {
        view.content.textContent = status === 'loading' ? localize('translation.loading') : text;
      }
      view.retry.hidden = status !== 'error';
    }
  }

  reveal(elements: HTMLElement[]) {
    for (const element of elements) {
      const source = element.closest('[data-hb-source]');
      if (!source) continue;
      source.setAttribute('data-hb-expanded', '');
      source.nextElementSibling?.shadowRoot
        ?.querySelector('.annotation')
        ?.setAttribute('aria-expanded', 'true');
    }
  }

  dispose() {
    this.positionPending = false;
    this.doc.documentElement.dataset.hbTranslateMode = 'off';
    for (const group of this.views.values()) {
      for (const { source, host } of group) {
        source.removeAttribute('data-hb-source');
        source.removeAttribute('data-hb-expanded');
        source.removeAttribute('data-hb-translation-status');
        source.removeAttribute('data-hb-annotated');
        host.remove();
      }
    }
    this.views.clear();
  }
}
