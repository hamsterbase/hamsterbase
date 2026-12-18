import { Emitter } from '@hamsterbase/foundation/event';
import { ICommandService } from '@hamsterbase/foundation/commands';
import { Disposable } from '@hamsterbase/foundation/lifecycle';
import {
  DEFAULT_ANNOTATION_SORT,
  displayAnnotationColor,
  groupGlobalAnnotationsByWebpage,
  normalizeAnnotationSort,
  OperationQueue,
  sortGlobalAnnotations,
  type AnnotationGroupBy,
  type AnnotationSort,
  type CatalogEntry,
  type GlobalAnnotationEntry,
  type WebpageAnnotationChanges,
  type WebpageAnnotationCollection,
  type WebpageAnnotationColor,
  type WebpageId,
} from '@hamsterbase/domain';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import {
  IClipboardService,
  type ClipboardService,
} from '@/platform/clipboard/common/clipboardService';
import { IWebpageService, type WebpageService } from '@/services/webpage/common/webpageService';
import { DESKTOP_ANNOTATIONS_PATH } from '@/library/services/desktop-routes/desktopRoutes';
import {
  SHOW_TOAST_COMMAND_ID,
  type ShowToastOptions,
} from '@/library/services/toast/showToastCommand';
import {
  IWebpageInteractionService,
  type WebpageInteractionService,
} from '@/library/services/webpage-interaction/webpageInteractionService';
import { INavigationService, type NavigationService } from '@hamsterbase/workbench';
import {
  annotationEntryKey,
  type AnnotationSummaryPhase,
  type AnnotationSummaryService,
  type AnnotationSummaryState,
} from './annotationSummaryService';

export class BrowserAnnotationSummaryService
  extends Disposable
  implements AnnotationSummaryService
{
  declare readonly _serviceBrand: undefined;
  private readonly changeEmitter = this._register(new Emitter<void>());
  readonly onDidChange = this.changeEmitter.event;

  private phase: AnnotationSummaryPhase = 'idle';
  private loaded = false;
  private collections: readonly WebpageAnnotationCollection[] = [];
  private groupBy: AnnotationGroupBy = 'webpage';
  private sort: AnnotationSort = DEFAULT_ANNOTATION_SORT;
  private colors: readonly WebpageAnnotationColor[] = [];
  private notesOnly = false;
  private expandedKey: string | undefined;
  private error: string | undefined;
  private loadVersion = 0;
  private readonly reads = new OperationQueue();
  private reading = false;
  private lastItemsSignature = '';
  private current: AnnotationSummaryState;

  constructor(
    @IWebpageService private readonly webpageService: WebpageService,
    @IWebpageInteractionService private readonly interactionService: WebpageInteractionService,
    @INavigationService private readonly navigationService: NavigationService,
    @IClipboardService private readonly clipboardService: ClipboardService,
    @ICommandService private readonly commandService: ICommandService,
  ) {
    super();
    this.current = this.computeState();
    this._register(
      webpageService.onDidChange(() => {
        const signature = this.itemsSignature();
        const changed = signature !== this.lastItemsSignature;
        if (changed) this.lastItemsSignature = signature;
        if (this.isOnAnnotationsRoute() && this.webpageService.getState().phase !== 'loading') {
          if (changed || (!this.loaded && !this.reading)) void this.reload();
        } else if (this.loaded && changed) {
          void this.reload();
        }
      }),
    );
    this._register(
      webpageService.onDidSync(() => {
        if (this.loaded || this.isOnAnnotationsRoute()) void this.reload();
      }),
    );
    this._register(
      navigationService.onDidChangeLocation(() => {
        if (this.isOnAnnotationsRoute()) {
          this.ensureLoaded();
        } else if (this.expandedKey !== undefined) {
          this.expandedKey = undefined;
          this.emit();
        }
      }),
    );
    if (this.isOnAnnotationsRoute()) this.ensureLoaded();
  }

  get state(): AnnotationSummaryState {
    return this.current;
  }

  ensureLoaded(): void {
    if (this.phase === 'loading' || this.loaded) return;
    if (this.webpageService.getState().phase === 'loading') {
      this.phase = 'loading';
      this.emit();
      return;
    }
    void this.reload();
  }

  reload(): Promise<void> {
    this.loadVersion++;
    this.lastItemsSignature = this.itemsSignature();
    const result = this.reads.refresh(() => this.readAnnotations());
    // 冷读本身会触发同步状态变更。只有目录变化或明确要求刷新时才排下一轮。
    if (!this.loaded && !this.reading) {
      this.reading = true;
      this.phase = 'loading';
      this.error = undefined;
      this.emit();
    }
    return result;
  }

  private async readAnnotations() {
    const version = this.loadVersion;
    try {
      const collections = await this.webpageService.readAllAnnotations();
      if (version !== this.loadVersion) return;
      this.collections = collections;
      this.lastItemsSignature = this.itemsSignature();
      this.loaded = true;
      this.phase = 'ready';
      this.error = undefined;
      this.reconcileExpanded();
      this.emit();
    } catch (cause) {
      if (version !== this.loadVersion) return;
      this.phase = 'error';
      this.error = errorMessage(cause);
      this.emit();
    } finally {
      if (version === this.loadVersion) this.reading = false;
    }
  }

  setGroupBy(groupBy: AnnotationGroupBy): void {
    if (this.groupBy === groupBy) return;
    this.groupBy = groupBy;
    this.emit();
  }

  setSort(change: Partial<AnnotationSort>): void {
    const next = normalizeAnnotationSort({
      field: change.field ?? this.sort.field,
      direction: change.direction ?? this.sort.direction,
    });
    if (next.field === this.sort.field && next.direction === this.sort.direction) return;
    this.sort = next;
    this.emit();
  }

  toggleColor(color: WebpageAnnotationColor): void {
    this.colors = this.colors.includes(color)
      ? this.colors.filter((item) => item !== color)
      : [...this.colors, color];
    this.reconcileExpanded();
    this.emit();
  }

  setNotesOnly(notesOnly: boolean): void {
    if (this.notesOnly === notesOnly) return;
    this.notesOnly = notesOnly;
    this.reconcileExpanded();
    this.emit();
  }

  resetFilters(): void {
    if (this.colors.length === 0 && !this.notesOnly) return;
    this.colors = [];
    this.notesOnly = false;
    this.emit();
  }

  setExpanded(key: string | undefined): void {
    if (this.expandedKey === key) return;
    this.expandedKey = key;
    this.emit();
  }

  async updateAnnotation(
    webpageId: WebpageId,
    annotationId: string,
    changes: WebpageAnnotationChanges,
  ): Promise<void> {
    await this.webpageService.updateAnnotation(webpageId, annotationId, changes);
    await this.reload();
  }

  async deleteAnnotation(webpageId: WebpageId, annotationId: string): Promise<void> {
    const key = annotationEntryKey(webpageId, annotationId);
    const undo = await this.webpageService.deleteAnnotation(annotationId, webpageId);
    if (this.expandedKey === key) this.expandedKey = undefined;
    await this.reload();
    this.showUndo(localize('annotation.deleted'), async () => {
      await undo();
      await this.reload();
    });
  }

  async copyAnnotation(text: string): Promise<void> {
    await this.clipboardService.writeText(text);
    this.showToast({ message: localize('annotation.copied') });
  }

  async copyNote(note: string): Promise<void> {
    await this.clipboardService.writeText(note);
    this.showToast({ message: localize('annotation.noteCopied') });
  }

  openWebpage(webpageId: WebpageId): Promise<void> {
    return this.interactionService.openWebpage(webpageId);
  }

  openAnnotation(webpageId: WebpageId, annotationId: string): Promise<void> {
    return this.interactionService.openWebpageAnnotation(webpageId, annotationId);
  }

  private isOnAnnotationsRoute(): boolean {
    return this.navigationService.location.pathname.startsWith(DESKTOP_ANNOTATIONS_PATH);
  }

  private itemsSignature(): string {
    return this.webpageService
      .getState()
      .items.map((item) => `${item.id}:${item.updatedAt}`)
      .join('|');
  }

  private allEntries(): GlobalAnnotationEntry[] {
    const webpageMap = new Map<WebpageId, CatalogEntry>(
      this.webpageService.getState().items.map((item) => [item.id, item]),
    );
    const result: GlobalAnnotationEntry[] = [];
    for (const collection of this.collections) {
      const webpage = webpageMap.get(collection.webpageId);
      if (!webpage) continue;
      for (const annotation of collection.annotations) {
        result.push({ webpage, annotation });
      }
    }
    return result;
  }

  private reconcileExpanded(): void {
    if (!this.expandedKey) return;
    const exists = this.allEntries().some(
      (entry) => annotationEntryKey(entry.webpage.id, entry.annotation.id) === this.expandedKey,
    );
    if (!exists) this.expandedKey = undefined;
  }

  private computeState(): AnnotationSummaryState {
    const all = this.allEntries();
    const colorSet = this.colors.length > 0 ? new Set(this.colors) : undefined;
    const filteredEntries = all.filter(({ annotation }) => {
      if (colorSet && !colorSet.has(displayAnnotationColor(annotation.color))) return false;
      if (this.notesOnly && !annotation.note.trim()) return false;
      return true;
    });
    const visibleEntries = sortGlobalAnnotations(filteredEntries, this.sort);
    const groups = groupGlobalAnnotationsByWebpage(filteredEntries, this.sort);
    return {
      phase: this.phase,
      loaded: this.loaded,
      totalCount: all.length,
      visibleEntries,
      groups,
      groupBy: this.groupBy,
      sort: this.sort,
      colors: this.colors,
      notesOnly: this.notesOnly,
      filtered: this.colors.length > 0 || this.notesOnly,
      expandedKey: this.expandedKey,
      error: this.error,
    };
  }

  private emit(): void {
    this.current = this.computeState();
    this.changeEmitter.fire();
  }

  private showToast(options: ShowToastOptions): void {
    void this.commandService.executeCommand(SHOW_TOAST_COMMAND_ID, options);
  }

  private showUndo(message: string, undo: () => Promise<void>): void {
    const showDeleted = (error?: string) =>
      this.showToast({
        message,
        description: error,
        variant: error ? 'error' : 'success',
        duration: error ? 0 : 10000,
        action: {
          label: localize('common.undo'),
          onClick: async () => {
            try {
              await undo();
            } catch (value) {
              showDeleted(errorMessage(value));
            }
          },
        },
      });
    showDeleted();
  }
}
