import { Emitter } from '@hamsterbase/foundation/event';
import { Disposable, MutableDisposable, toDisposable } from '@hamsterbase/foundation/lifecycle';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import {
  WebpageAnnotationFrame,
  type TextQuoteAnchor,
  type WebpageAnnotationColor,
} from '@/base/webpage-annotations/webpageAnnotations';
import type { WebpageAnnotation } from '@/core/documentModels';
import type { WebpageId } from '@/core/domainTypes';
import type { WebpageService } from '@/services/webpage/common/webpageService';
import type { MobileToastService } from '../toast/mobileToastService';

/** 拖动选区手柄时连续触发 selectionchange，停顿后再更新；也避免点按工具栏时选区先被系统清除。 */
const SELECTION_SETTLE_MS = 250;

export interface MobileAnnotationTarget {
  readonly annotation: WebpageAnnotation;
  /** 从选区直接写笔记时，打开后聚焦输入框。 */
  readonly focusNote: boolean;
}

/** 移动端阅读器的批注：正文高亮、选区工具栏与正在编辑的批注。 */
export class MobileReaderAnnotations extends Disposable {
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;
  private readonly frame = this._register(new MutableDisposable<WebpageAnnotationFrame>());
  private readonly selectionListener = this._register(new MutableDisposable());
  private frameWindow: Window | undefined;
  private webpageId: WebpageId | undefined;
  private selection: TextQuoteAnchor | undefined;
  private editing: { readonly id: string; readonly focusNote: boolean } | undefined;
  private busyValue = false;
  private errorValue: string | undefined;

  constructor(
    private readonly webpageService: WebpageService,
    private readonly toastService: MobileToastService,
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

  get busy(): boolean {
    return this.busyValue;
  }

  /** 编辑批注时的失败原因；弹层会盖住提示条，需在弹层内显示。 */
  get error(): string | undefined {
    return this.errorValue;
  }

  get target(): MobileAnnotationTarget | undefined {
    const { editing } = this;
    const annotation = editing && this.items.find((item) => item.id === editing.id);
    return annotation && { annotation, focusNote: editing.focusNote };
  }

  setWebpage(webpageId: WebpageId | undefined): void {
    this.webpageId = webpageId;
    this.selection = undefined;
    this.editing = undefined;
    this.errorValue = undefined;
  }

  attach(contentWindow: Window, noteIcon: SVGSVGElement | null): void {
    this.detach();
    // 高亮组件在手机上以 touchstart 触发点击，滑动经过高亮也会误触；点按由阅读器的 click 统一处理。
    this.frame.value = new WebpageAnnotationFrame(contentWindow, {
      noteIconUrl: noteIcon
        ? `data:image/svg+xml,${encodeURIComponent(noteIcon.outerHTML)}`
        : undefined,
    });
    this.frameWindow = contentWindow;
    this.refresh();

    const doc = contentWindow.document;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const handleSelectionChange = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => this.setSelection(this.frame.value?.readSelection()?.anchor),
        SELECTION_SETTLE_MS,
      );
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
  }

  refresh(): void {
    this.frame.value?.setAnnotations(this.items);
  }

  /** 处理正文点按：收起选区工具栏或打开被点中的批注，返回是否已处理。 */
  handleTap(element: Element | null): boolean {
    if (this.selection) {
      this.setSelection(undefined);
      return true;
    }
    const id = element ? this.frame.value?.annotationIdAt(element) : undefined;
    if (!id) return false;
    this.edit(id);
    return true;
  }

  async highlight(color: WebpageAnnotationColor, writeNote = false): Promise<void> {
    const { selection, webpageId } = this;
    if (!selection || !webpageId || this.busyValue) return;
    await this.run(async () => {
      const created = await this.webpageService.createAnnotation(webpageId, {
        ...selection,
        color,
      });
      if (this.webpageId !== webpageId) return;
      this.frameWindow?.getSelection()?.removeAllRanges();
      this.selection = undefined;
      if (writeNote) this.editing = { id: created.id, focusNote: true };
    });
  }

  edit(id: string): void {
    this.editing = { id, focusNote: false };
    this.errorValue = undefined;
    this.changeEmitter.fire();
  }

  cancelEditing(): void {
    this.editing = undefined;
    this.errorValue = undefined;
    this.changeEmitter.fire();
  }

  /** 保存改动并关闭编辑；保存失败时保持打开，避免丢失已输入的笔记。 */
  async finishEditing(note: string, color?: WebpageAnnotationColor): Promise<void> {
    const { target, webpageId } = this;
    if (!target || !webpageId || this.busyValue) return;
    const { annotation } = target;
    const next = note.trim();
    const changes = {
      ...(next !== annotation.note.trim() && { note: next }),
      ...(color && color !== annotation.color && { color }),
    };
    if (Object.keys(changes).length) {
      const saved = await this.run(() =>
        this.webpageService.updateAnnotation(webpageId, annotation.id, changes),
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
      this.toastService.show({
        message: localize('annotation.deleted'),
        action: { label: localize('common.undo'), run: undo },
      });
    });
  }

  elementsFor(id: string): HTMLElement[] {
    return this.frame.value?.elementsFor(id) ?? [];
  }

  focus(id: string): void {
    this.frame.value?.focus(id);
  }

  private setSelection(selection: TextQuoteAnchor | undefined): void {
    if (!selection && !this.selection) return;
    this.selection = selection;
    this.changeEmitter.fire();
  }

  private async run(task: () => Promise<void>): Promise<boolean> {
    if (this.busyValue) return false;
    this.busyValue = true;
    this.errorValue = undefined;
    this.changeEmitter.fire();
    try {
      await task();
      return true;
    } catch (cause) {
      if (this.editing) this.errorValue = errorMessage(cause);
      else this.toastService.show({ message: errorMessage(cause), variant: 'error' });
      return false;
    } finally {
      this.busyValue = false;
      this.changeEmitter.fire();
    }
  }
}
