import { Emitter } from '@hamsterbase/foundation/event';
import type {
  openEbookReader,
  ReaderLocation,
  BookAnnotation,
  BookImageSelection,
  BookInfo,
  BookSelection,
  EbookReader,
  ReaderOptions,
  ReaderTap,
  SearchHit,
  SearchOptions,
  SelectionEdge,
  TocItem,
} from '@hamsterbase-modules/ebook';
import { localize } from '@/base/locales/nls';
import { isFetchNetworkTypeError } from '@hamsterbase/base';
import { ebookErrorMessage } from '@/base/ebook-reader/ebookImport';
import { loadEbookSdk } from '@/base/ebook-reader/ebookSource';
import {
  ebookReaderLayout,
  toReaderSettings,
  type EbookLayoutKind,
  type EbookPaperColors,
} from '@/base/ebook-reader/ebookSettings';
import type { PreferencesService } from '@/platform/preferences/common/preferencesService';
import {
  displayAnnotationColor,
  EbookNotDownloadedError,
  isStorageUnavailableError,
  MissingAssetChunkError,
  webpageAnnotationColors,
  type EbookAnnotation,
  type EbookAnnotationChanges,
  type EbookAnnotationStyle,
  type EbookId,
  type EbookLocator,
} from '@hamsterbase/domain';
import type { EbookService, OpenedEbook } from './ebookService';

export interface EbookViewportRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface EbookReaderState {
  readonly status: 'loading' | 'ready' | 'error';
  readonly error?: string;
  readonly canRetry?: boolean;
  readonly opened?: OpenedEbook;
  readonly info?: BookInfo;
  readonly toc: readonly TocItem[];
  readonly currentTocId?: string;
  readonly page?: ReaderLocation['page'];
  readonly ratio?: number;
  readonly selection?: BookSelection;
  readonly selectionEdge?: SelectionEdge;
  readonly selectedImage?: BookImageSelection;
  readonly annotations: readonly EbookAnnotation[];
  readonly focusedAnnotationId?: string;
  /** 保留打开时的原值，乐观更新或同步不能覆盖正在编辑的草稿。 */
  readonly activeAnnotation?: {
    readonly id: string;
    readonly initial: EbookAnnotation;
    readonly rect: EbookViewportRect;
  };
}

export interface EbookReaderSessionOptions {
  readonly onTap: (tap: ReaderTap) => void;
  readonly onReadingGesture?: () => void;
  readonly renderPageMargin?: ReaderOptions['renderPageMargin'];
  readonly onError: (error: unknown) => void;
  readonly openExternal?: (url: string) => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
}

export function displayAnnotationStyle(style: string): EbookAnnotationStyle {
  return style === 'underline' || style === 'wavy' ? style : 'highlight';
}

function isUnavailable(error: unknown) {
  if (
    error instanceof EbookNotDownloadedError ||
    error instanceof MissingAssetChunkError ||
    isStorageUnavailableError(error)
  )
    return true;
  // SDK 的 Worker 仅传回 source-failed 与 String(error)，不保留原始异常。
  if (error instanceof Error && 'code' in error && error.code === 'source-failed') {
    const [name = '', message = ''] = error.message.split(': ', 2);
    if (name === 'TypeError')
      return message === 'fetch failed' || isFetchNetworkTypeError(name, message);
    return [
      'NetworkError',
      'TimeoutError',
      'ServiceUnavailable',
      'MissingAssetChunkError',
    ].includes(name);
  }
  return false;
}

function chapterTitle(toc: readonly TocItem[], id: string): string | undefined {
  for (const item of toc) {
    if (item.id === id) return item.title;
    const child = item.children && chapterTitle(item.children, id);
    if (child) return child;
  }
  return undefined;
}

function annotationSignature(items: readonly EbookAnnotation[]): string {
  return items.map((item) => `${item.id}:${item.updatedAt}`).join(',');
}

/**
 * 一本书的阅读会话：打开原文件、挂载 SDK 阅读器，并把排版设置、批注与阅读进度同步到资料库。
 * 视图在容器挂载时调用 attach，卸载时执行返回的清理函数。
 */
export class EbookReaderSession {
  private readonly changeEmitter = new Emitter<void>();
  readonly onDidChange = this.changeEmitter.event;
  private current: EbookReaderState = { status: 'loading', toc: [], annotations: [] };
  private opening?: Promise<OpenedEbook>;
  private reader?: EbookReader;
  private container?: HTMLElement;
  private initialLocation?: EbookLocator;
  private moved = false;
  private annotationRevision = 0;
  private readonly noteDrafts = new Map<string, string>();

  constructor(
    readonly id: EbookId,
    private readonly ebooks: EbookService,
    private readonly preferences: PreferencesService,
    private readonly options: EbookReaderSessionOptions,
  ) {}

  get state(): EbookReaderState {
    return this.current;
  }

  get annotationItems() {
    const ordered = [...this.current.annotations].sort(
      (a, b) => this.reader?.compareLocations(a.range.start, b.range.start) ?? 0,
    );
    return ordered.map((annotation) => {
      const { range, page } = annotation;
      const number = this.pageOf(range.start) ?? page;
      const chapter = this.hasPageToc ? undefined : this.chapterOf(range.start);
      return {
        ...annotation,
        style: displayAnnotationStyle(annotation.style),
        chapter,
        pageLabel: number ? localize('ebook.pageLabel', { page: number }) : undefined,
      };
    });
  }

  chapterOf(at: EbookLocator): TocItem | undefined {
    return this.reader?.chapterOf(at);
  }

  async *search(query: string, options: SearchOptions): AsyncIterable<SearchHit> {
    if (this.reader) yield* this.reader.search(query, options);
  }

  get hasPageToc(): boolean {
    return this.reader?.state.tocSource === 'fallback' && this.current.info?.format === 'pdf';
  }

  get pageLabel(): string {
    const { page, status } = this.current;
    if (status !== 'ready') return '';
    if (page?.current && page.total)
      return localize('ebook.pageOf', { current: page.current, total: page.total });
    const chapter = this.currentChapter;
    return chapter || (page?.status === 'failed' ? '' : localize('ebook.paginating'));
  }

  get currentChapter(): string | undefined {
    return this.chapterForId(this.current.currentTocId);
  }

  chapterForId(id?: string) {
    return id && chapterTitle(this.current.toc, id);
  }

  get readingDocument() {
    return this.reader?.readingDocument;
  }

  get searchHitRect() {
    return this.reader?.searchHitRect;
  }

  compareToReadingPosition(at: EbookLocator) {
    return this.reader?.compareToReadingPosition(at);
  }

  private update(change: Partial<EbookReaderState>) {
    this.current = { ...this.current, ...change };
    this.changeEmitter.fire();
  }

  private openFailed(error: unknown) {
    const canRetry = isUnavailable(error);
    this.update({
      status: 'error',
      canRetry,
      error: canRetry
        ? localize('ebook.error.notDownloaded')
        : localize('ebook.openFailed', { message: ebookErrorMessage(error) }),
    });
  }

  private readonly navigationFailed = (error: unknown) => {
    this.options.onError(isUnavailable(error) ? localize('ebook.error.notDownloaded') : error);
  };

  /**
   * 视图用作 ref 回调，需保持同一个函数引用。纸张主题写在根元素上，根元素内 `[data-ebook-viewport]`
   * 为阅读容器，`button[data-ebook-turn]` 交给 SDK 绑定长按连翻。
   */
  readonly attach = (root: HTMLElement | null) => {
    if (!root) return;
    const container = root.querySelector<HTMLElement>('[data-ebook-viewport]') ?? root;
    const previous = root.querySelector<HTMLButtonElement>('button[data-ebook-turn="previous"]');
    const next = root.querySelector<HTMLButtonElement>('button[data-ebook-turn="next"]');
    const buttons = previous && next ? { previous, next } : undefined;
    const abort = new AbortController();
    root.ownerDocument.defaultView?.addEventListener('keydown', this.options.onKeyDown, {
      signal: abort.signal,
    });
    const disposables: { dispose(): void }[] = [];
    void Promise.all([(this.opening ??= this.ebooks.open(this.id)), loadEbookSdk()])
      .then(([opened, sdk]) => {
        if (!abort.signal.aborted)
          this.mount(
            sdk.openEbookReader,
            root,
            container,
            opened,
            abort.signal,
            disposables,
            buttons,
          );
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        this.opening = undefined;
        this.openFailed(error);
      });
    const flush = () => void this.ebooks.flushReadingProgress().catch(() => undefined);
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'hidden') flush();
      },
      { signal: abort.signal },
    );
    return () => {
      abort.abort();
      for (const disposable of disposables) disposable.dispose();
      const reader = this.reader;
      this.reader = undefined;
      this.container = undefined;
      const location = reader?.location;
      if (location) this.initialLocation = location.locator;
      flush();
      void reader?.dispose().catch(() => undefined);
    };
  };

  private paperColors(root: HTMLElement): EbookPaperColors {
    const theme = this.ebooks.settings.value.paperTheme;
    if (theme === 'app') delete root.dataset.readerTheme;
    else root.dataset.readerTheme = theme;
    // React 尚未撤下专注模式外层的纸张属性时，应用颜色仍以文档根节点为准。
    const style = getComputedStyle(theme === 'app' ? root.ownerDocument.documentElement : root);
    const read = (name: string, fallback: string) =>
      style.getPropertyValue(name).trim() || fallback;
    return {
      background: read('--hb-canvas', '#ffffff'),
      color: read('--hb-body', '#222222'),
      dark: read('--hb-color-scheme', 'light') === 'dark',
    };
  }

  private currentLayout(): EbookLayoutKind | undefined {
    const metadata = this.current.opened?.metadata;
    return metadata && ebookReaderLayout(metadata);
  }

  private settings(root: HTMLElement) {
    const settings = toReaderSettings(
      this.ebooks.settings.value,
      this.paperColors(root),
      this.currentLayout(),
    );
    if (this.preferences.device !== 'mobile') return settings;
    return {
      ...settings,
      padding: this.currentLayout() === 'reflowable' ? 18 : 0,
      pageTurnGesture: settings.mode !== 'scroll',
      touchSelection: { color: getComputedStyle(root).getPropertyValue('--hb-accent').trim() },
    };
  }

  private syncAnnotationTheme(container: HTMLElement) {
    const doc = this.readingDocument;
    if (!doc) return;
    const styles = getComputedStyle(
      this.ebooks.settings.value.paperTheme === 'app'
        ? container.ownerDocument.documentElement
        : container,
    );
    const scheme = styles.getPropertyValue('--hb-color-scheme').trim() || 'light';
    const mutedRgb = styles.getPropertyValue('--hb-muted-rgb').trim();
    doc.documentElement.style.colorScheme = scheme;
    if (mutedRgb) doc.documentElement.style.setProperty('--hb-muted-rgb', mutedRgb);
    if (this.options.renderPageMargin) {
      doc.documentElement.style.setProperty(
        '--hb-canvas-rgb',
        styles.getPropertyValue('--hb-canvas-rgb'),
      );
    }
    const isPdfOrFixed =
      this.current.opened?.metadata.fileType === 'pdf' ||
      this.current.opened?.metadata.layout === 'fixed';
    const pdfMode =
      this.current.opened?.metadata.fileType === 'pdf'
        ? this.ebooks.settings.value.pdfColorMode
        : 'paper';
    const dark = pdfMode === 'paper' ? scheme === 'dark' : pdfMode === 'dark';
    const inkRgb = styles.getPropertyValue('--hb-ink-rgb').trim() || '40, 42, 40';
    this.reader?.setMarkTheme({
      dark,
      searchBorder: styles.getPropertyValue('--hb-accent'),
      colors: Object.fromEntries(
        webpageAnnotationColors.map((name) => {
          const swatch = styles.getPropertyValue('--hb-annotation-' + name);
          const line = styles.getPropertyValue('--hb-annotation-check-' + name);
          return [name, { highlight: dark ? line : swatch, underline: dark ? swatch : line }];
        }),
      ),
      pageFrame: isPdfOrFixed
        ? {
            border: scheme === 'dark' ? 'rgb(255 255 255 / 14%)' : `rgba(${inkRgb}, 0.14)`,
            shadow: scheme === 'dark' ? 'rgb(0 0 0 / 32%)' : 'rgb(0 0 0 / 6%)',
          }
        : undefined,
    });
  }

  private bookAnnotations(): BookAnnotation[] {
    return this.current.annotations.map((annotation) => {
      const style = displayAnnotationStyle(annotation.style);
      return {
        id: annotation.id,
        range: annotation.range,
        text: annotation.text,
        note: annotation.note || undefined,
        style,
        color:
          'var(--hb-' +
          (style === 'wavy' ? 'underline' : style) +
          '-' +
          displayAnnotationColor(annotation.color) +
          ')',
      };
    });
  }

  showSearchHit(hit?: SearchHit) {
    if (hit) this.update({ activeAnnotation: undefined });
    void this.reader?.showSearchHit(hit).catch(this.navigationFailed);
  }

  private mount(
    makeReader: typeof openEbookReader,
    root: HTMLElement,
    container: HTMLElement,
    opened: OpenedEbook,
    signal: AbortSignal,
    disposables: { dispose(): void }[],
    buttons?: { previous: HTMLButtonElement; next: HTMLButtonElement },
  ) {
    if (!this.current.opened) {
      this.initialLocation = opened.readingProgress?.anchor.locator;
      this.update({
        opened,
        annotations: opened.annotations,
        ratio: opened.readingProgress?.anchor.ratio,
      });
    }
    const reader = makeReader({
      source: opened.source,
      container,
      pageTurnArea: this.preferences.device === 'mobile' ? 'container' : 'page',
      renderPageMargin: this.options.renderPageMargin,
      onReadingGesture: this.options.onReadingGesture,
      pageTurnButtons: buttons && { ...buttons, onError: this.navigationFailed },
      cache: opened.readerCache,
      assetsBaseUrl: this.ebooks.assetsBaseUrl,
      settings: this.settings(root),
      position: this.initialLocation,
      annotations: this.bookAnnotations(),
    });
    this.reader = reader;
    this.container = container;
    const apply = () => {
      reader.setSettings(this.settings(root));
      this.syncAnnotationTheme(container);
    };
    disposables.push(
      this.ebooks.settings.onDidChange(apply),
      this.preferences.onDidChangeTheme(apply),
      reader.onDidChangeState((state) => {
        if (state.status === 'error') this.openFailed(state.error);
        else if (state.status === 'ready')
          this.update({ status: 'ready', info: state.info, toc: state.toc });
      }),
      reader.onDidChangeProgress(({ location, ratio, moved, shouldSave }) => {
        if (moved) this.moved = true;
        this.update({
          page: location.page,
          ratio,
          currentTocId: location.currentTocId,
          ...(moved ? { activeAnnotation: undefined, focusedAnnotationId: undefined } : {}),
        });
        if (shouldSave)
          this.ebooks.updateReadingProgress(this.id, { locator: location.locator, ratio });
      }),
      reader.onDidChangeSelection((selection) => {
        this.update({
          selection,
          activeAnnotation: selection ? undefined : this.current.activeAnnotation,
        });
      }),
      reader.onDidChangeSelectionEdge((selectionEdge) => this.update({ selectionEdge })),
      reader.onDidTap(this.options.onTap),
      reader.onDidSelectAnnotation((id) => {
        this.activate(container, id);
      }),
      reader.onDidSelectExternalLink((url) => this.options.openExternal?.(url)),
      reader.onDidSelectImage((selectedImage) => this.update({ selectedImage })),
      this.ebooks.onDidChangeAnnotations((id) => {
        if (id === this.id) void this.reload();
      }),
      this.ebooks.onDidManualSync(() => {
        if (!this.moved) void this.reload({ resume: true });
      }),
    );
    void reader.whenReady().then(
      () => {
        if (!signal.aborted) this.bindFrame(container, signal);
      },
      (error: unknown) => {
        if (!signal.aborted) this.openFailed(error);
      },
    );
  }

  private bindFrame(container: HTMLElement, signal: AbortSignal) {
    const doc = this.readingDocument;
    if (!doc) return;
    const markStyle = doc.createElement('style');
    markStyle.textContent =
      '::-webkit-scrollbar{width:8px;height:8px}' +
      '::-webkit-scrollbar-track{background:transparent}' +
      '::-webkit-scrollbar-thumb{border:2px solid transparent;border-radius:9999px;background:rgba(var(--hb-muted-rgb,100,103,99),.28);background-clip:padding-box}' +
      '::-webkit-scrollbar-thumb:hover{background:rgba(var(--hb-muted-rgb,100,103,99),.48);background-clip:padding-box}';
    doc.head.append(markStyle);
    this.syncAnnotationTheme(container);
    // 正文 iframe 的按键不会冒泡到外层窗口。
    doc.addEventListener('keydown', this.options.onKeyDown, { signal });
  }

  private activate(container: HTMLElement, id: string) {
    const initial = this.current.annotations.find((item) => item.id === id);
    if (!initial) return;
    const rect = this.reader?.getAnnotationRect(id);
    const fallback = container.getBoundingClientRect();
    this.update({
      focusedAnnotationId: id,
      activeAnnotation: {
        id,
        initial,
        rect: rect ?? {
          left: fallback.left + fallback.width / 2,
          top: fallback.top + 80,
          width: 0,
          height: 0,
        },
      },
    });
  }

  private async reload({ force = false, resume = false } = {}) {
    const revision = ++this.annotationRevision;
    const updates = await this.ebooks.readUpdates(this.id).catch(() => undefined);
    if (!updates || revision !== this.annotationRevision || !this.reader) return;
    const { annotations, readingProgress } = updates;
    const opened = this.current.opened;
    if (
      resume &&
      !this.moved &&
      opened &&
      readingProgress &&
      readingProgress.updatedAt > (opened.readingProgress?.updatedAt ?? 0)
    ) {
      try {
        await this.reader.restorePosition(readingProgress.anchor.locator);
        this.update({ opened: { ...opened, readingProgress } });
      } catch (error) {
        this.navigationFailed(error);
      }
      if (revision !== this.annotationRevision || !this.reader) return;
    }
    // 阅读进度写入也会改变条目摘要，批注未变时不重绘高亮。
    if (
      !force &&
      annotationSignature(annotations) === annotationSignature(this.current.annotations)
    )
      return;
    this.update({ annotations });
    this.reader?.setAnnotations(this.bookAnnotations());
  }

  goTo(target: EbookLocator | number) {
    this.update({ activeAnnotation: undefined });
    return this.reader?.goTo(target).catch(this.navigationFailed);
  }

  turnPage(direction: 'previous' | 'next') {
    const reader = this.reader;
    if (!reader) return;
    void (direction === 'next' ? reader.nextPage() : reader.prevPage()).catch(
      this.navigationFailed,
    );
  }

  pageOf(locator: EbookLocator): number | undefined {
    return this.reader?.getPageNumber(locator);
  }

  clearSelection() {
    this.reader?.clearSelection();
    this.update({ selection: undefined });
  }

  /** 打开正文中某条批注的编辑浮层；批注不在当前页时退化为居中显示。 */
  selectAnnotation(id: string) {
    if (this.container) this.activate(this.container, id);
  }

  async goToAnnotation(id: string) {
    const annotation = this.current.annotations.find((item) => item.id === id);
    if (!annotation) return;
    await this.goTo(annotation.range.start);
    this.update({ focusedAnnotationId: id });
    this.reader?.flashAnnotation(id);
  }

  dismissAnnotation() {
    if (this.current.activeAnnotation) this.update({ activeAnnotation: undefined });
  }

  noteDraft(id: string) {
    return this.noteDrafts.get(id);
  }

  setNoteDraft(id: string, draft: string | undefined) {
    if (draft === undefined) this.noteDrafts.delete(id);
    else this.noteDrafts.set(id, draft);
    this.changeEmitter.fire();
  }

  dismissImage() {
    if (this.current.selectedImage) this.update({ selectedImage: undefined });
  }

  async annotateSelection(style: EbookAnnotationStyle, color: string, note?: string) {
    const selection = this.current.selection;
    if (!selection) return undefined;
    const annotation = await this.createAnnotation(selection, style, color, note);
    if (this.current.selection === selection) this.clearSelection();
    return annotation;
  }

  async createAnnotation(
    selection: Pick<BookSelection, 'range' | 'text'>,
    style: EbookAnnotationStyle,
    color: string,
    note?: string,
  ) {
    const range = selection.range;
    const annotation = await this.ebooks.createAnnotation(this.id, {
      range,
      text: selection.text,
      color,
      style,
      note,
      page: this.pageOf(range.start) ?? this.current.page?.current,
    });
    if (!this.current.annotations.some((item) => item.id === annotation.id))
      this.update({ annotations: [...this.current.annotations, annotation] });
    this.reader?.setAnnotations(this.bookAnnotations());
    return annotation;
  }

  async updateAnnotation(annotationId: string, changes: EbookAnnotationChanges) {
    this.update({
      annotations: this.current.annotations.map((annotation) =>
        annotation.id === annotationId ? { ...annotation, ...changes } : annotation,
      ),
    });
    this.reader?.setAnnotations(this.bookAnnotations());
    try {
      await this.ebooks.updateAnnotation(this.id, annotationId, changes);
    } catch (error) {
      await this.reload({ force: true });
      throw error;
    }
  }

  async deleteAnnotation(annotationId: string) {
    const undo = await this.ebooks.deleteAnnotation(this.id, annotationId);
    this.noteDrafts.delete(annotationId);
    this.update({
      annotations: this.current.annotations.filter((annotation) => annotation.id !== annotationId),
      activeAnnotation: undefined,
      focusedAnnotationId:
        this.current.focusedAnnotationId === annotationId
          ? undefined
          : this.current.focusedAnnotationId,
    });
    this.reader?.setAnnotations(this.bookAnnotations());
    return undo;
  }
}
