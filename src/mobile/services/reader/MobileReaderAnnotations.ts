import {
  displayAnnotationColor,
  webpageAnnotationColors,
  type WebpageAnnotation,
  type WebpageAnnotationColor,
  type WebpageId,
} from '@hamsterbase/domain';
import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable, MutableDisposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import { WebpageAnnotationFrame, type TextQuoteAnchor } from '@hamsterbase-modules/webpage-reader';
import type { ClipboardService } from '@/platform/clipboard/common/clipboardService';
import type { WebpageService } from '@/services/webpage/common/webpageService';
import type { MobileToastService } from '../toast/mobileToastService';

/** 拖动选区手柄时连续触发 selectionchange，停顿后再更新；也避免点按工具栏时选区先被系统清除。 */
const SELECTION_SETTLE_MS = 250;
/** 阅读时下滑超过该距离自动收起批注浮层，避免遮挡后续正文。 */
const POPOVER_DISMISS_SCROLL_PX = 24;

function readSafeAreaInsets(): { readonly top: number; readonly bottom: number } {
  if (typeof document === 'undefined' || !document.body) return { top: 0, bottom: 0 };
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;top:0;visibility:hidden;pointer-events:none;padding:var(--m-safe-top,0px) 0 var(--m-safe-bottom,0px)';
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const rootStyle = document.documentElement.style;
  const top =
    Number.parseFloat(style.paddingTop) ||
    Number.parseFloat(rootStyle.getPropertyValue('--m-safe-top')) ||
    0;
  const bottom =
    Number.parseFloat(style.paddingBottom) ||
    Number.parseFloat(rootStyle.getPropertyValue('--m-safe-bottom')) ||
    0;
  probe.remove();
  return { top, bottom };
}

/** 锚定在阅读器外层页面（.m-reader-page）坐标系内的几何范围。 */
export interface MobileAnnotationBounds {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly width: number;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly safeTop: number;
  readonly safeBottom: number;
}

export interface MobileAnnotationTarget {
  readonly annotation: WebpageAnnotation;
  /** 从选区或新建备注进入时，打开后聚焦输入框。 */
  readonly focusNote: boolean;
}

export interface MobileAnnotationPopoverTarget {
  readonly annotation: WebpageAnnotation;
  readonly bounds: MobileAnnotationBounds | undefined;
}

/** 移动端阅读器的批注：正文高亮、就地选区胶囊、高亮浮层与备注编辑抽屉。 */
export class MobileReaderAnnotations extends Disposable {
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  private readonly frame = this._register(new MutableDisposable<WebpageAnnotationFrame>());
  private readonly selectionListener = this._register(new MutableDisposable());
  private frameWindow: Window | undefined;
  private webpageId: WebpageId | undefined;
  private selection:
    | {
        readonly anchor: TextQuoteAnchor;
        readonly bounds: MobileAnnotationBounds | undefined;
      }
    | undefined;
  private popoverId: string | undefined;
  private popoverScrollOrigin = 0;
  private editing: { readonly id: string; readonly focusNote: boolean } | undefined;
  private busyValue = false;
  private errorValue: string | undefined;
  private lastItemsSignature = '';

  constructor(
    private readonly webpageService: WebpageService,
    private readonly toastService: MobileToastService,
    private readonly clipboardService: ClipboardService,
  ) {
    super();
  }

  get items(): readonly WebpageAnnotation[] {
    const info = this.webpageService.getState().info.value;
    return info && info.metadata.id === this.webpageId ? info.annotations : [];
  }

  get hasSelection(): boolean {
    return this.selection !== undefined;
  }

  get selectionBounds(): MobileAnnotationBounds | undefined {
    if (!this.selection) return undefined;
    return this.measureSelectionBounds() ?? this.selection.bounds;
  }

  get busy(): boolean {
    return this.busyValue;
  }

  /** 编辑批注时的失败原因；弹层会盖住提示条，需在弹层内显示。 */
  get error(): string | undefined {
    return this.errorValue;
  }

  get popover(): MobileAnnotationPopoverTarget | undefined {
    if (!this.popoverId || this.editing) return undefined;
    const annotation = this.items.find((item) => item.id === this.popoverId);
    if (!annotation) return undefined;
    return {
      annotation,
      bounds: this.measureAnnotationBounds(annotation.id),
    };
  }

  get target(): MobileAnnotationTarget | undefined {
    const { editing } = this;
    const annotation = editing && this.items.find((item) => item.id === editing.id);
    return annotation && { annotation, focusNote: editing.focusNote };
  }

  setWebpage(webpageId: WebpageId | undefined): void {
    this.webpageId = webpageId;
    this.selection = undefined;
    this.popoverId = undefined;
    this.editing = undefined;
    this.errorValue = undefined;
  }

  attach(contentWindow: Window, noteIcon: SVGSVGElement | null): void {
    this.detach();
    // 高亮组件在手机上以 touchstart 触发点击，滑动经过高亮也会误触；点按由阅读器的 click 统一处理。
    this.frame.value = new WebpageAnnotationFrame(contentWindow, {
      displayColor: displayAnnotationColor,
      colors: webpageAnnotationColors,
      noteIconUrl: noteIcon
        ? `data:image/svg+xml,${encodeURIComponent(noteIcon.outerHTML)}`
        : undefined,
    });
    this.frameWindow = contentWindow;
    this.refresh(true);

    const doc = contentWindow.document;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handleSelectionChange = () => {
      // 拖动水滴手柄调整范围时先收起旧胶囊，松手停顿后再按新范围定位显示。
      if (this.selection) {
        this.selection = undefined;
        this.changeEmitter.fire();
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        const read = this.frame.value?.readSelection();
        this.setSelection(
          read && {
            anchor: read.anchor,
            bounds: this.toPageBounds(read.rect),
          },
        );
      }, SELECTION_SETTLE_MS);
    };
    doc.addEventListener('selectionchange', handleSelectionChange);
    this.selectionListener.value = toDisposable(() => {
      clearTimeout(timer);
      doc.removeEventListener('selectionchange', handleSelectionChange);
    });
  }

  detach(): void {
    this.selectionListener.clear();
    this.frame.clear();
    this.frameWindow = undefined;
    this.selection = undefined;
    this.popoverId = undefined;
  }

  refresh(forceNotify = false): void {
    if (this.popoverId && !this.items.some((item) => item.id === this.popoverId)) {
      this.popoverId = undefined;
    }
    this.frame.value?.setAnnotations(this.items);
    this.frame.value?.setActive(this.popoverId ?? this.editing?.id);
    const signature = this.items.map((item) => `${item.id}:${item.color}:${item.note}`).join('\n');
    if (forceNotify || signature !== this.lastItemsSignature) {
      this.lastItemsSignature = signature;
      this.changeEmitter.fire();
    }
  }

  /** 正文滚动或视口尺寸变化时同步浮层位置，明显滚动后收起已有高亮的轻量浮层。 */
  handleViewportChange(scrollY: number): void {
    if (this.popoverId) {
      if (Math.abs(scrollY - this.popoverScrollOrigin) > POPOVER_DISMISS_SCROLL_PX) {
        this.closePopover();
        return;
      }
      this.changeEmitter.fire();
      return;
    }
    if (this.selection) {
      this.changeEmitter.fire();
    }
  }

  /** 处理正文点按：收起选区工具栏、切换或关闭高亮浮层，返回是否已处理。 */
  handleTap(element: Element | null): boolean {
    if (this.selection) {
      this.frameWindow?.getSelection()?.removeAllRanges();
      this.setSelection(undefined);
      return true;
    }
    const id = element ? this.frame.value?.annotationIdAt(element) : undefined;
    if (!id) {
      if (!this.popoverId) return false;
      this.closePopover();
      return true;
    }
    if (this.popoverId === id) {
      this.closePopover();
    } else {
      this.openPopover(id);
    }
    return true;
  }

  openPopover(id: string): void {
    this.popoverId = id;
    this.popoverScrollOrigin = this.frameWindow?.scrollY ?? 0;
    this.errorValue = undefined;
    this.frame.value?.setActive(id);
    this.changeEmitter.fire();
  }

  closePopover(): void {
    if (!this.popoverId) return;
    this.popoverId = undefined;
    this.frame.value?.setActive(this.editing?.id);
    this.changeEmitter.fire();
  }

  async highlight(color: WebpageAnnotationColor, writeNote = false): Promise<void> {
    const { selection, webpageId } = this;
    if (!selection || !webpageId || this.busyValue) return;
    await this.run(async () => {
      const created = await this.webpageService.createAnnotation(webpageId, {
        ...selection.anchor,
        color,
      });
      if (this.webpageId !== webpageId) return;
      this.frameWindow?.getSelection()?.removeAllRanges();
      this.selection = undefined;
      if (writeNote) {
        this.popoverId = undefined;
        this.editing = { id: created.id, focusNote: true };
      }
    });
  }

  async copySelection(): Promise<void> {
    const currentSelection = this.selection;
    const text = currentSelection?.anchor.text;
    const targetWindow = this.frameWindow;
    if (!text || this.busyValue) return;
    await this.run(async () => {
      await this.clipboardService.writeText(text);
      if (this.selection === currentSelection && this.frameWindow === targetWindow) {
        targetWindow?.getSelection()?.removeAllRanges();
        this.selection = undefined;
      }
      this.toastService.show({ message: localize('annotation.selectionCopied') });
    }, false);
  }

  async copyAnnotation(text: string): Promise<void> {
    if (!text) return;
    try {
      await this.clipboardService.writeText(text);
      this.toastService.show({ message: localize('annotation.copied') });
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  }

  async copyNote(note: string): Promise<void> {
    const trimmed = note.trim();
    if (!trimmed) return;
    try {
      await this.clipboardService.writeText(trimmed);
      this.toastService.show({ message: localize('annotation.noteCopied') });
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  }

  async copyAll(annotations: readonly WebpageAnnotation[] = this.items): Promise<void> {
    if (annotations.length === 0) return;
    const markdown = annotations
      .map((item) => {
        const quote = item.text
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n');
        const note = item.note.trim();
        return note ? `${quote}\n\n${note}` : quote;
      })
      .join('\n\n');
    try {
      await this.clipboardService.writeText(markdown);
      this.toastService.show({ message: localize('annotation.allCopied') });
    } catch (cause) {
      this.toastService.show({ message: errorMessage(cause), variant: 'error' });
    }
  }

  /** 在浮层、编辑抽屉或列表中即时修改颜色，不关闭当前弹层。 */
  async updateColor(id: string, color: WebpageAnnotationColor): Promise<boolean> {
    const { webpageId } = this;
    const current = this.items.find((item) => item.id === id);
    if (!webpageId || !current || this.busyValue) return false;
    if (current.color === color) return true;
    return this.run(() => this.webpageService.updateAnnotation(webpageId, id, { color }), false);
  }

  edit(id: string, focusNote = false): void {
    this.popoverId = undefined;
    this.editing = { id, focusNote };
    this.errorValue = undefined;
    this.frame.value?.setActive(id);
    this.changeEmitter.fire();
  }

  cancelEditing(): void {
    this.editing = undefined;
    this.errorValue = undefined;
    this.frame.value?.setActive(this.popoverId);
    this.changeEmitter.fire();
  }

  /** 保存改动并关闭编辑；保存失败时保持打开，避免丢失已输入的笔记。 */
  async finishEditing(note: string): Promise<void> {
    const { target, webpageId } = this;
    if (!target || !webpageId || this.busyValue) return;
    const { annotation } = target;
    const next = note.trim();
    if (next !== annotation.note.trim()) {
      const saved = await this.run(() =>
        this.webpageService.updateAnnotation(webpageId, annotation.id, { note: next }),
      );
      if (!saved || this.webpageId !== webpageId || this.editing?.id !== annotation.id) return;
    }
    this.cancelEditing();
  }

  async remove(id: string): Promise<void> {
    const { webpageId } = this;
    if (!webpageId) return;
    await this.run(async () => {
      const undo = await this.webpageService.deleteAnnotation(id, webpageId);
      if (this.editing?.id === id) this.editing = undefined;
      if (this.popoverId === id) this.popoverId = undefined;
      this.frame.value?.setActive(this.popoverId ?? this.editing?.id);
      this.toastService.show({
        message: localize('annotation.deleted'),
        action: { label: localize('common.undo'), run: undo },
      });
    });
  }

  elementsFor(id: string): HTMLElement[] {
    return this.frame.value?.elementsFor(id) ?? [];
  }

  readingOrder(): ReadonlyMap<string, number> {
    return this.frame.value?.readingOrder() ?? new Map();
  }

  /** 按正文 DOM 出现顺序排列批注；正文未匹配到的条目按创建时间排在后面。 */
  compareReadingOrder(
    left: WebpageAnnotation,
    right: WebpageAnnotation,
    order: ReadonlyMap<string, number>,
  ): number {
    if (left.id === right.id) return 0;
    const leftIndex = order.get(left.id);
    const rightIndex = order.get(right.id);
    if (leftIndex !== undefined && rightIndex !== undefined) {
      if (leftIndex !== rightIndex) return leftIndex - rightIndex;
    } else if (leftIndex !== undefined) {
      return -1;
    } else if (rightIndex !== undefined) {
      return 1;
    }
    return left.createdAt - right.createdAt || left.id.localeCompare(right.id);
  }

  focus(id: string): void {
    this.popoverId = undefined;
    this.frame.value?.focus(id);
  }

  private measureSelectionBounds(): MobileAnnotationBounds | undefined {
    const read = this.frame.value?.readSelection();
    return read && this.toPageBounds(read.rect);
  }

  private measureAnnotationBounds(id: string): MobileAnnotationBounds | undefined {
    const elements = this.elementsFor(id);
    if (elements.length === 0) return undefined;
    let top = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    let left = Number.POSITIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    for (const el of elements) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      top = Math.min(top, rect.top);
      bottom = Math.max(bottom, rect.bottom);
      left = Math.min(left, rect.left);
      right = Math.max(right, rect.right);
    }
    if (!Number.isFinite(top)) return undefined;
    return this.toPageBounds({ top, bottom, left, width: right - left });
  }

  private toPageBounds(inner: {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly width: number;
  }): MobileAnnotationBounds | undefined {
    const frame = this.frameWindow?.frameElement as HTMLElement | null | undefined;
    const page = frame?.closest<HTMLElement>('.m-reader-page');
    if (!frame?.isConnected || !page) return undefined;
    const frameRect = frame.getBoundingClientRect();
    const pageRect = page.getBoundingClientRect();
    if (pageRect.width <= 0 || pageRect.height <= 0) return undefined;
    const offsetY = frameRect.top - pageRect.top;
    const offsetX = frameRect.left - pageRect.left;
    const safe = readSafeAreaInsets();
    return {
      top: offsetY + inner.top,
      bottom: offsetY + inner.bottom,
      left: offsetX + inner.left,
      width: inner.width,
      pageWidth: pageRect.width,
      pageHeight: pageRect.height,
      safeTop: safe.top,
      safeBottom: safe.bottom,
    };
  }

  private setSelection(
    selection:
      | {
          readonly anchor: TextQuoteAnchor;
          readonly bounds: MobileAnnotationBounds | undefined;
        }
      | undefined,
  ): void {
    if (!selection && !this.selection) return;
    if (selection) this.popoverId = undefined;
    this.selection = selection;
    this.changeEmitter.fire();
  }

  private async run(task: () => Promise<void>, captureEditError = true): Promise<boolean> {
    if (this.busyValue) return false;
    this.busyValue = true;
    if (captureEditError) this.errorValue = undefined;
    this.changeEmitter.fire();
    try {
      await task();
      return true;
    } catch (cause) {
      if (captureEditError && this.editing) this.errorValue = errorMessage(cause);
      else this.toastService.show({ message: errorMessage(cause), variant: 'error' });
      return false;
    } finally {
      this.busyValue = false;
      this.changeEmitter.fire();
    }
  }
}
