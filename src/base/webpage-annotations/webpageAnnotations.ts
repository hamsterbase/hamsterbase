import { Highlighter } from '@hamsterbase-vendor/highlighter';
import { Marker } from '@hamsterbase-vendor/marker';

export const webpageAnnotationColors = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;

export type WebpageAnnotationColor = (typeof webpageAnnotationColors)[number];

/** 未知颜色只在展示时降级，不将后备颜色写回文档。 */
export function displayAnnotationColor(color: string): WebpageAnnotationColor {
  return webpageAnnotationColors.find((known) => known === color) ?? 'yellow';
}

function isEditableSelectionNode(node: Node): boolean {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!element) return true;
  if (
    (element as HTMLElement).isContentEditable === true ||
    element.ownerDocument?.designMode?.toLowerCase() === 'on'
  ) {
    return true;
  }
  for (let current: Element | null = element; current; current = current.parentElement) {
    const tag = current.localName;
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'hb-translation') {
      return true;
    }
    if (current.hasAttribute('data-hb-translation')) return true;
    const editable = current.getAttribute('contenteditable')?.trim().toLowerCase();
    if (editable === '' || editable === 'true' || editable === 'plaintext-only') return true;
  }
  return false;
}

function rangeIntersectsEditable(range: Range): boolean {
  const ancestor =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement;
  if (!ancestor || isEditableSelectionNode(ancestor)) return true;
  for (const candidate of ancestor.querySelectorAll('input, textarea, select, [contenteditable]')) {
    if (isEditableSelectionNode(candidate) && range.intersectsNode(candidate)) return true;
  }
  return false;
}

/** 兼容现代浏览器 `{ shadowRoots }` 与 iOS 17–18.3 变长参数签名。 */
function readComposedRanges(
  selection: Selection,
  shadowRoots: readonly ShadowRoot[],
): readonly StaticRange[] {
  if (typeof selection.getComposedRanges !== 'function') return [];
  try {
    return selection.getComposedRanges({ shadowRoots: [...shadowRoots] });
  } catch {
    try {
      return (selection.getComposedRanges as unknown as (...roots: ShadowRoot[]) => StaticRange[])(
        ...shadowRoots,
      );
    } catch {
      return [];
    }
  }
}

export interface TextQuoteAnchor {
  readonly before: string;
  readonly text: string;
  readonly after: string;
}

export interface FrameAnnotation {
  readonly id: string;
  readonly before: string;
  readonly text: string;
  readonly after: string;
  readonly color: string;
  readonly note?: string;
}

export interface FrameSelection {
  readonly anchor: TextQuoteAnchor;
  readonly initialNote?: string;
  readonly rect: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface WebpageAnnotationFrameOptions {
  readonly onAnnotationClick?: (annotationId: string, rect: FrameSelection['rect']) => void;
  readonly onSelection?: (selection: FrameSelection) => void;
  readonly noteIconUrl?: string;
  /** iframe 内的按键不会冒泡到应用窗口，由宿主转交给快捷键服务。 */
  readonly onKeyDown?: (event: KeyboardEvent) => void;
}

const annotationStyleClasses = [
  ...webpageAnnotationColors.map((color) => `hamsterbase-annotation-${color}`),
  'hamsterbase-annotation-note',
];

const annotationStyle = `
.hamsterbase-annotation-highlight {
  background: #f5e7b2;
  border-radius: 2px;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  cursor: pointer;
  padding: 2px 0;
}
/* 浅色高亮底固定搭配深色文字，避免继承深色网页的白字或文字填充色。 */
.hamsterbase-annotation-highlight,
.hamsterbase-annotation-highlight * {
  color: #28251f !important;
  -webkit-text-fill-color: #28251f !important;
}
.hamsterbase-annotation-yellow { background: #f5e7b2; }
.hamsterbase-annotation-green { background: #cde6de; }
.hamsterbase-annotation-blue { background: #cddff1; }
.hamsterbase-annotation-pink { background: #efcddb; }
.hamsterbase-annotation-purple { background: #dfd4ec; }
.hamsterbase-annotation-note::after {
  content: '';
  display: inline-block;
  width: 0.8em;
  height: 0.8em;
  margin-inline: 0.18em;
  vertical-align: -0.04em;
  background-color: currentColor;
  mask: var(--hamsterbase-note-icon) center / contain no-repeat;
  -webkit-mask: var(--hamsterbase-note-icon) center / contain no-repeat;
}
`;

/**
 * 在同源、禁用脚本的网页快照 iframe 中创建和恢复文本批注。
 * 定位算法与 Storead 一致：优先匹配 before + text + after，失败后逐步忽略上下文。
 */
export class WebpageAnnotationFrame {
  private readonly document: Document;
  private readonly highlighter: Highlighter;
  private readonly marker: Marker;
  private readonly styleElement: HTMLStyleElement;
  private anchorSignature = '';
  private styleSignature = '';
  private activeId: string | undefined;
  private lastSelectionSignature = '';
  private lastSelectionAt = 0;

  constructor(
    private readonly contentWindow: Window,
    private readonly options: WebpageAnnotationFrameOptions,
  ) {
    this.document = contentWindow.document;
    this.marker = new Marker({
      rootElement: this.document.body,
      document: this.document,
      charsToKeep: 32,
    });
    this.highlighter = new Highlighter({
      $root: this.document.documentElement,
      wrapTag: 'span',
      style: { className: 'hamsterbase-annotation-highlight' },
      exceptSelectors: ['script', 'style'],
      contentWindow,
    });
    this.styleElement = this.document.createElement('style');
    this.styleElement.dataset.hamsterbaseAnnotations = '';
    this.styleElement.textContent = annotationStyle;
    this.document.head.append(this.styleElement);

    this.highlighter.on(Highlighter.event.CLICK, ({ id }, _highlighter, event) => {
      if (!this.options.onAnnotationClick) return;
      event.preventDefault();
      event.stopPropagation();
      const element =
        (event.target as Element | null)?.closest('.hamsterbase-annotation-highlight') ??
        this.highlighter.getDoms(id)[0];
      if (element) this.options.onAnnotationClick(id, element.getBoundingClientRect());
    });
    if (options.onSelection) {
      this.document.addEventListener('mouseup', this.handleSelection);
      this.document.addEventListener('touchend', this.handleTouchSelection);
      this.document.addEventListener('contextmenu', this.handleTouchSelection);
      this.document.addEventListener('keyup', this.handleKeyboardSelection);
    }
    if (options.onKeyDown) this.document.addEventListener('keydown', this.handleKeyDown);
  }

  setAnnotations(annotations: readonly FrameAnnotation[]): void {
    const anchors = JSON.stringify(
      annotations.map(({ id, before, text, after }) => [id, before, text, after]),
    );
    const styles = JSON.stringify(
      annotations.map(({ color, note }) => [color, Boolean(note?.trim())]),
    );
    const anchorsChanged = anchors !== this.anchorSignature;
    if (!anchorsChanged && styles === this.styleSignature) return;
    this.anchorSignature = anchors;
    this.styleSignature = styles;

    if (anchorsChanged) {
      this.highlighter.removeAll();
      for (const annotation of annotations) {
        // 高亮会拆分并替换文本节点，必须在当前 DOM 上逐条恢复，避免后续 Range 随之偏移。
        const restored = this.marker.batchDeserializeRange([
          {
            textBefore: annotation.before,
            text: annotation.text,
            textAfter: annotation.after,
          },
        ]);
        const result = restored.results[0];
        if (!result) continue;
        this.highlighter.fromRange(
          result.range,
          {
            textBefore: annotation.before,
            textAfter: annotation.after,
            temporary: true,
          },
          annotation.id,
        );
      }
      this.setActive(this.activeId);
    } else {
      // 仅改颜色或笔记时保留正文节点。先清理旧样式，再依次应用，兼容重叠的批注。
      for (const element of this.highlighter.getDoms()) {
        element.classList.remove(...annotationStyleClasses);
        element.style.removeProperty('--hamsterbase-note-icon');
      }
    }

    for (const annotation of annotations) {
      this.highlighter.addClass(
        `hamsterbase-annotation-${displayAnnotationColor(annotation.color)}`,
        annotation.id,
      );
      if (annotation.note?.trim() && this.options.noteIconUrl) {
        const doms = this.highlighter.getDoms(annotation.id);
        const last = doms[doms.length - 1];
        last?.classList.add('hamsterbase-annotation-note');
        last?.style.setProperty('--hamsterbase-note-icon', `url("${this.options.noteIconUrl}")`);
      }
    }
    this.syncAnnotatedSources();
  }

  private syncAnnotatedSources(): void {
    const annotated = new Set<Element>();
    for (const element of this.highlighter.getDoms()) {
      if (!element.childNodes.length) continue;
      const source = element.closest('[data-hb-source]');
      if (source) annotated.add(source);
    }
    for (const source of this.document.querySelectorAll('[data-hb-source]')) {
      if (annotated.has(source)) source.setAttribute('data-hb-annotated', 'true');
      else source.removeAttribute('data-hb-annotated');
    }
  }

  setActive(annotationId: string | undefined): void {
    if (this.activeId) {
      this.highlighter.removeClass('hamsterbase-annotation-active', this.activeId);
    }
    this.activeId = annotationId;
    if (annotationId) {
      this.highlighter.addClass('hamsterbase-annotation-active', annotationId);
    }
  }

  elementsFor(annotationId: string): HTMLElement[] {
    // 段首选区可能在上一段末尾产生空包装。只定位包含实际高亮文字的段落。
    return this.highlighter.getDoms(annotationId).filter((element) => element.textContent?.trim());
  }

  /** 单次按正文 DOM 顺序扫描所有高亮节点，返回每条批注首次出现的位置序号。 */
  readingOrder(): ReadonlyMap<string, number> {
    const order = new Map<string, number>();
    let index = 0;
    for (const element of this.highlighter.getDoms()) {
      if (!element.textContent?.trim()) continue;
      // 重叠高亮的旧批注 ID 保存在 data-highlight-id-extra（分号分隔）中；直接读取避免 getExtraIdByDom 在无附加 ID 时对 undefined 调用 split。
      const extraIds = element.dataset.highlightIdExtra?.split(';') ?? [];
      const ids = [this.highlighter.getIdByDom(element), ...extraIds];
      let matched = false;
      for (const id of ids) {
        if (id && !order.has(id)) {
          order.set(id, index);
          matched = true;
        }
      }
      if (matched) index += 1;
    }
    return order;
  }

  /** 返回元素所在高亮对应的批注 id。 */
  annotationIdAt(element: Element): string | undefined {
    const highlight = element.closest<HTMLElement>('.hamsterbase-annotation-highlight');
    return highlight ? this.highlighter.getIdByDom(highlight) || undefined : undefined;
  }

  focus(annotationId: string): boolean {
    const element = this.elementsFor(annotationId)[0];
    if (!element) return false;
    this.setActive(annotationId);
    element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    return true;
  }

  dispose(): void {
    this.document.removeEventListener('mouseup', this.handleSelection);
    this.document.removeEventListener('touchend', this.handleTouchSelection);
    this.document.removeEventListener('contextmenu', this.handleTouchSelection);
    this.document.removeEventListener('keyup', this.handleKeyboardSelection);
    this.document.removeEventListener('keydown', this.handleKeyDown);
    this.highlighter.dispose();
    this.styleElement.remove();
  }

  private readonly handleTouchSelection = (event: Event): void => {
    this.contentWindow.setTimeout(() => this.handleSelection(event), 0);
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    this.options.onKeyDown?.(event);
  };

  private readonly handleKeyboardSelection = (event: KeyboardEvent): void => {
    if (event.key === 'Shift' || (event.shiftKey && event.key.startsWith('Arrow'))) {
      this.handleSelection();
    }
  };

  /** 译文仅提供浮层坐标与备注，整段原文的首尾文本节点决定持久化的锚点。 */
  selectTranslatedBlock(source: HTMLElement, rect: DOMRect, initialNote?: string) {
    if (
      !this.document.body.contains(source) ||
      !source.matches('[data-hb-source]') ||
      !source.nextElementSibling?.matches('[data-hb-translation][data-status="ready"]')
    )
      return;
    const walker = this.document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode();
    if (!first) return;
    let last = first;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) last = node;
    const range = this.document.createRange();
    range.setStart(first, 0);
    range.setEnd(last, (last as Text).length);
    this.emitSelection(this.describeSelection(range, rect, initialNote));
  }

  private readonly handleSelection = (event?: Event): void => {
    if ((event?.target as Element | null)?.closest?.('[data-hb-translation]')) return;
    this.emitSelection(this.readSelection());
  };

  /** 读取当前可批注的原文选区；没有选区或选中译文时返回空。 */
  readSelection(): FrameSelection | undefined {
    const selection = this.contentWindow.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    // 浏览器对 ShadowRoot 的选区可能返回重定向的 Range；同时核对真实端点、可编辑控件和主文档范围。
    if (
      range.collapsed ||
      [selection.anchorNode, selection.focusNode, range.startContainer, range.endContainer].some(
        (node) =>
          !node ||
          node.getRootNode() !== this.document ||
          !this.document.body.contains(node) ||
          isEditableSelectionNode(node),
      ) ||
      rangeIntersectsEditable(range)
    )
      return;
    if (
      this.document.documentElement.dataset.hbTranslateMode &&
      this.document.documentElement.dataset.hbTranslateMode !== 'off' &&
      typeof selection.getComposedRanges === 'function'
    ) {
      const shadowRoots = Array.from(
        this.document.querySelectorAll('[data-hb-translation]'),
      ).flatMap((host) => (host.shadowRoot ? [host.shadowRoot] : []));
      if (
        shadowRoots.length > 0 &&
        readComposedRanges(selection, shadowRoots).some(
          (composed) =>
            composed.startContainer.getRootNode() !== this.document ||
            composed.endContainer.getRootNode() !== this.document,
        )
      )
        return;
    }
    return this.describeSelection(range, range.getBoundingClientRect());
  }

  private describeSelection(
    range: Range,
    rect: DOMRect,
    initialNote?: string,
  ): FrameSelection | undefined {
    const serialized = this.marker.serializeRange(range);
    if (!serialized) return undefined;
    return {
      anchor: {
        before: serialized.textBefore,
        text: serialized.text,
        after: serialized.textAfter,
      },
      initialNote,
      rect: {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      },
    };
  }

  private emitSelection(selection: FrameSelection | undefined): void {
    if (!selection) {
      this.lastSelectionSignature = '';
      return;
    }
    const signature = JSON.stringify([selection.anchor, selection.initialNote]);
    const now = Date.now();
    if (signature === this.lastSelectionSignature && now - this.lastSelectionAt < 300) return;
    this.lastSelectionSignature = signature;
    this.lastSelectionAt = now;
    this.options.onSelection?.(selection);
  }
}
