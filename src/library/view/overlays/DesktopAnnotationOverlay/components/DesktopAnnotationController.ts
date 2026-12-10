import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@/base/utils/error';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { SHOW_TOAST_COMMAND_ID } from '@/library/services/toast/showToastCommand';
import {
  displayAnnotationColor,
  type FrameSelection,
  type WebpageAnnotationColor,
} from '@/base/webpage-annotations/webpageAnnotations.ts';
import type {
  WebpageAnnotation,
  WebpageAnnotationChanges,
  WebpageAnnotationInput,
} from '@/core/documentModels';
import type { IInstantiationService } from '@hamsterbase/foundation/instantiation';
import { DesktopOverlayController } from '@/library/workbench/overlay/DesktopOverlayController';
import {
  IDesktopOverlayService,
  type DesktopOverlayService,
  type DesktopOverlayInitOptions,
} from '@/library/workbench/overlay/desktopOverlayService';

export const DESKTOP_ANNOTATION_ID = 'desktop-annotation';
export interface DesktopAnnotationOptions {
  readonly selection: FrameSelection;
  readonly annotation?: WebpageAnnotation;
  readonly container: HTMLElement;
  readonly frame: HTMLIFrameElement;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly color: WebpageAnnotationColor;
  readonly onColor: (color: WebpageAnnotationColor) => void;
  readonly onAnnotationClick: (id: string) => void;
  readonly onCreateAnnotation: (input: WebpageAnnotationInput) => Promise<WebpageAnnotation>;
  readonly onUpdateAnnotation: (id: string, changes: WebpageAnnotationChanges) => Promise<void>;
}

export class DesktopAnnotationController extends DesktopOverlayController {
  static create(
    options: DesktopAnnotationOptions,
    instantiationService: IInstantiationService,
  ): DesktopAnnotationController {
    const service = instantiationService.invokeFunction((accessor) =>
      accessor.get(IDesktopOverlayService),
    );
    let controller!: DesktopAnnotationController;
    service.createOverlay('menu', DESKTOP_ANNOTATION_ID, (init) => {
      controller = instantiationService.createInstance(DesktopAnnotationController, init, options);
      return controller;
    });
    return controller;
  }

  note: string;
  editingNote = false;
  color: WebpageAnnotationColor;
  saving = false;
  error: string | undefined;
  private composerElement: HTMLElement | null = null;

  constructor(
    init: DesktopOverlayInitOptions,
    readonly options: DesktopAnnotationOptions,
    @IDesktopOverlayService private readonly service: DesktopOverlayService,
    @IClipboardService private readonly clipboard: ClipboardService,
    @ICommandService private readonly commandService: ICommandService,
  ) {
    super(init, service);
    this.note = options.annotation?.note ?? options.selection.initialNote ?? '';
    this.editingNote = options.selection.initialNote !== undefined;
    this.color = displayAnnotationColor(options.annotation?.color ?? options.color);
    const frameDocument = options.frame.contentDocument;
    document.addEventListener('keydown', this.handleKey);
    frameDocument?.addEventListener('keydown', this.handleKey);
    document.addEventListener('pointerdown', this.handlePointerDown, true);
    frameDocument?.addEventListener('pointerdown', this.handlePointerDown, true);
    // oxlint-disable-next-line eslint/no-underscore-dangle -- 释放浮层时同时释放全局与 iframe 事件监听。
    this._register({
      dispose: () => {
        document.removeEventListener('keydown', this.handleKey);
        frameDocument?.removeEventListener('keydown', this.handleKey);
        document.removeEventListener('pointerdown', this.handlePointerDown, true);
        frameDocument?.removeEventListener('pointerdown', this.handlePointerDown, true);
      },
    });
  }

  readonly setComposerElement = (element: HTMLElement | null): void => {
    this.composerElement = element;
  };

  close(): void {
    if (!this.saving) this.dispose();
  }
  editNote(value: boolean): void {
    if (!this.saving) {
      this.editingNote = value;
      this.emit();
    }
  }
  setNote(value: string): void {
    this.note = value;
    this.emit();
  }
  setColor(value: WebpageAnnotationColor): void {
    if (this.saving || this.disposed) return;
    this.color = value;
    this.options.onColor(value);
    this.emit();
    if (!this.editingNote) void this.save();
  }

  async save(): Promise<void> {
    if (this.saving || this.disposed) return;
    const { annotation } = this.options;
    const color = this.color;
    const note = this.editingNote ? this.note.trim() : undefined;
    this.saving = true;
    this.error = undefined;
    this.emit();
    try {
      let id: string;
      if (annotation) {
        id = annotation.id;
        await this.options.onUpdateAnnotation(id, {
          color: color === displayAnnotationColor(annotation.color) ? undefined : color,
          note: note === (annotation.note ?? '').trim() ? undefined : note,
        });
      } else {
        const created = await this.options.onCreateAnnotation({
          ...this.options.selection.anchor,
          color,
          note,
        });
        id = created.id;
      }
      if (this.disposed) return;
      this.options.frame.contentWindow?.getSelection()?.removeAllRanges();
      this.options.onAnnotationClick(id);
      this.dispose();
    } catch (value) {
      this.error = errorMessage(value);
    } finally {
      this.saving = false;
      this.emit();
    }
  }

  async copy(): Promise<void> {
    if (this.saving || this.disposed) return;
    this.saving = true;
    this.error = undefined;
    this.emit();
    try {
      await this.clipboard.writeText(
        this.options.selection.initialNote ?? this.options.selection.anchor.text,
      );
      void this.commandService.executeCommand(SHOW_TOAST_COMMAND_ID, {
        message: localize('annotation.selectionCopied'),
      });
      this.dispose();
    } catch (value) {
      this.error = errorMessage(value);
    } finally {
      this.saving = false;
      this.emit();
    }
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (
      this.disposed ||
      this.saving ||
      !this.service.isTopOverlay(this) ||
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (
      (event.target as HTMLElement | null)?.closest(
        'input, textarea, select, [contenteditable="true"], [contenteditable=""]',
      )
    )
      return;
    if (!['h', 'n', 'c'].includes(key)) return;
    event.preventDefault();
    if (key === 'n') this.editNote(true);
    else if (key === 'c') void this.copy();
    else if (!this.editingNote) void this.save();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.disposed || this.saving || !this.service.isTopOverlay(this)) return;
    if (this.composerElement && event.composedPath().includes(this.composerElement)) return;
    this.close();
  };
}
