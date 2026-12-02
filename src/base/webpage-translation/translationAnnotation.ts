/** 桌面阅读器提供批注入口，公共翻译引擎只传递原段落和用户操作的坐标。 */
export interface TranslationAnnotationActions {
  readonly icon: SVGSVGElement;
  open(source: HTMLElement, rect: DOMRect, initialNote?: string): void;
}

type SelectionRoot = ShadowRoot & { getSelection?(): Selection | null };

/** 只接受两端都在同一段译文中的选区。WebKit 可能把普通 Range 重定向到宿主。 */
function selectedTranslation(content: HTMLElement, root: SelectionRoot) {
  const doc = content.ownerDocument;
  const selection = doc.getSelection();
  const inside = (range: AbstractRange | undefined) =>
    range &&
    !range.collapsed &&
    content.contains(range.startContainer) &&
    content.contains(range.endContainer);
  const scoped = root.getSelection?.();
  if (scoped?.rangeCount) {
    const range = scoped.getRangeAt(0);
    if (inside(range)) return range;
  }
  const composed = selection?.getComposedRanges?.({ shadowRoots: [root] }).find(inside);
  if (composed) {
    const range = doc.createRange();
    range.setStart(composed.startContainer, composed.startOffset);
    range.setEnd(composed.endContainer, composed.endOffset);
    return range;
  }
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  return inside(range) ? range : undefined;
}

export function attachTranslationAnnotation(
  root: ShadowRoot,
  content: HTMLElement,
  source: HTMLElement,
  actions: TranslationAnnotationActions,
  label: string,
) {
  const doc = content.ownerDocument;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'add-annotation';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(doc.importNode(actions.icon, true));
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    actions.open(source, button.getBoundingClientRect());
  });
  root.append(button);
  let start: { x: number; y: number } | undefined;
  content.addEventListener('mousedown', (event) => {
    start = event.button === 0 ? { x: event.clientX, y: event.clientY } : undefined;
  });
  root.host.addEventListener('mouseup', (event: Event) => {
    const mouse = event as MouseEvent;
    const dragged =
      start && (start.x !== mouse.clientX || start.y !== mouse.clientY || mouse.detail >= 2);
    start = undefined;
    if (!dragged || mouse.button !== 0 || root.host.getAttribute('data-status') !== 'ready') return;
    const range = selectedTranslation(content, root);
    const text = range?.toString();
    if (range && text?.trim()) actions.open(source, range.getBoundingClientRect(), text);
  });
}
