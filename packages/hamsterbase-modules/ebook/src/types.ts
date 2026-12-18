import type {
  Disposable,
  BookFormat,
  Locator,
  LocatorRange,
  ReaderLocation,
  ReaderTap,
  SourcePoint,
  SelectionEdge,
  ReaderSettings,
  BookSelection,
  BookImageSelection,
  PdfLayoutOptions,
  RelocateReason,
  BookAnnotation,
  ContentPage,
  ContentContext,
  SearchOptions,
  SearchHit,
} from './interface.js';
export type * from './interface.js';

/** Browser client, data access, and interactive renderer. */
export interface EbookClient {
  inspect(
    source: ByteSource,
    hint?: FileHint,
    signal?: AbortSignal
  ): Promise<BookSummary>;
  open(source: ByteSource, options?: OpenOptions): Promise<Book>;
  createView(options: CreateViewOptions): BookView;

  dispose(): Promise<void>;
}

export interface Book {
  readonly format: BookFormat;
  readonly index: BookIndex;
  onDidChangeIndex(listener: (index: BookIndex) => void): Disposable;

  resolve(
    target: Locator | BookHref,
    signal?: AbortSignal
  ): Promise<ResolvedTarget>;
  readShard(id: ShardId, signal?: AbortSignal): Promise<ShardContent>;
  readShardAt(
    locator: Locator,
    signal?: AbortSignal
  ): Promise<{ readonly shardId: ShardId; readonly content: ShardContent }>;
  readResource(id: ResourceId, signal?: AbortSignal): Promise<ResourceData>;
  renderPage(
    id: ShardId,
    options: RenderPageOptions,
    signal?: AbortSignal
  ): Promise<ImageBitmap>;
  /** Lossless tile for an image element in a script-disabled sandbox. */
  renderPageBlob(
    id: ShardId,
    options: RenderPageOptions,
    signal?: AbortSignal
  ): Promise<Blob>;
  readTextLayer(id: ShardId, signal?: AbortSignal): Promise<TextLayer>;
  extractText(id: ShardId, signal?: AbortSignal): Promise<ShardText>;
  locatorToPage(locator: Locator): number;
  pageToLocator(page: number): Locator | undefined;
  search(query: string, options?: SearchOptions): AsyncIterable<SearchHit>;
  convertChinese(
    texts: readonly string[],
    script: 'simplified' | 'traditional',
    signal: AbortSignal
  ): Promise<string[]>;
  contentPage(page: number, signal?: AbortSignal): Promise<ContentPage>;
  contentCount(signal?: AbortSignal): Promise<number>;
  around(
    location: Locator,
    before: number,
    after: number,
    maxPages: number,
    signal?: AbortSignal
  ): Promise<ContentContext>;
  buildIndex(signal?: AbortSignal): Promise<void>;
  getMetrics(): Promise<BookMetrics>;
  close(): Promise<void>;
}

export interface BookView {
  visibleRange(): LocatorRange | undefined;
  refreshTranslations(geometry: boolean, ids?: readonly string[]): void;
  pageNumber(locator: Locator): number | undefined;
  pageStart(page: number): Locator | undefined;
  readonly location: ViewLocation | undefined;
  /** Wait for navigation and the latest layout, including nearby content and visible PDF tiles. */
  whenReady(): Promise<void>;
  onDidRelocate(listener: (location: ViewLocation) => void): Disposable;
  onDidTap(listener: (tap: ReaderTap) => void): Disposable;
  onDidSelectAnnotation(listener: (id: string) => void): Disposable;
  onDidSelectExternalLink(listener: (url: string) => void): Disposable;
  onDidSelectImage(listener: (image: BookImageSelection) => void): Disposable;

  goTo(target: Locator | BookHref): Promise<void>;
  nextPage(): Promise<void>;
  prevPage(): Promise<void>;
  setMode(mode: ReadingMode): void;
  setPageTurnAnimation(value: ReaderSettings['pageTurnAnimation']): void;
  setTouchControls(gesture: boolean, selection?: ReaderSettings['touchSelection']): void;
  setSpread(spread: PageSpread): void;
  /** Replace PDF fit and crop settings. An empty object restores the defaults. */
  setPdfLayout(options: PdfLayoutOptions): void;
  setZoom(factor: number): void;
  /** Merge live styles. Repeated changes are coalesced and keep the reading anchor. */
  updateStyle(style: ReaderStyleOptions): void;
  /** Override the viewport in CSS pixels. Omit the size to follow the host container again. */
  resize(size?: { readonly width: number; readonly height: number }): void;
  getMetrics(): {
    mountedShards: number;
    decodedImageBytes: number;
    resourceUrls: number;
  };
  /** Reports the visible text selection, or undefined when it clears or leaves the view. */
  onDidChangeSelection(
    listener: (selection: BookSelection | undefined) => void
  ): Disposable;
  /** While dragging, reports a pending automatic page turn. Undefined cancels the hint. */
  onDidChangeSelectionEdge(
    listener: (edge: SelectionEdge | undefined) => void
  ): Disposable;
  clearSelection(): void;
  setAnnotations(annotations: readonly BookAnnotation[]): void;
  getAnnotationRect(id: string): BookSelection['rect'] | undefined;
  dispose(): Promise<void>;
}

/** Options and serializable data exchanged with the host. */
export interface EbookClientOptions {
  readonly worker?: WorkerOptions;
  readonly cache?: KeyValueStore;
  readonly budgets?: MemoryBudgets;
  readonly reusePdfModules?: boolean;
}

export interface WorkerOptions {
  readonly scriptUrl?: string;
  readonly pdfScriptUrl?: string;
  readonly assetsBaseUrl?: string;
}

export interface FileHint {
  readonly fileName?: string;
  readonly mediaType?: string;
}

export interface OpenOptions extends FileHint {
  readonly cacheKey?: string;
  readonly headless?: boolean;
  readonly at?: Locator;
  readonly txt?: TxtOptions;
  readonly signal?: AbortSignal;
}

export interface TxtOptions {
  readonly encoding?: string;
  readonly chapterPatterns?: readonly string[];
  readonly volumePatterns?: readonly string[];
  readonly unwrapHardLines?: boolean;
}

export interface BookSummary {
  readonly format: BookFormat;
  readonly metadata: BookMetadata;
  readonly cover?: ResourceData;
  readonly layout: Rendition['layout'];
}

export interface ByteSource {
  readonly size: number;
  read(
    offset: number,
    length: number,
    signal?: AbortSignal
  ): Promise<Uint8Array>;
}

export interface KeyValueStore {
  get(key: string): Promise<Uint8Array | undefined>;
  set(key: string, value: Uint8Array): Promise<void>;
  setMany?(
    entries: readonly { readonly key: string; readonly value: Uint8Array }[]
  ): Promise<void>;
}

export interface RawInflate {
  write(input: Uint8Array): void;
  pull(maxOutputBytes: number): Uint8Array;
  finish(): void;
  readonly ended: boolean;
  dispose(): void;
}

export interface RecordDecoder {
  decode(input: Uint8Array, maxOutputBytes: number): Uint8Array;
  dispose?(): void;
}

export interface HuffCdicTables {
  readonly huff: Uint8Array;
  readonly cdic: readonly Uint8Array[];
}

export interface Codecs {
  createRawInflate(windowBytes?: number): RawInflate;
  decompressPalmDoc(input: Uint8Array, maxOutputBytes: number): Uint8Array;
  createHuffCdicDecoder(tables: HuffCdicTables): RecordDecoder;
}

export type ShardId = string;
export type ResourceId = string;

export interface ResolvedTarget {
  readonly shardId: ShardId;
  readonly locator: Locator;
}

export interface ResourceData {
  readonly mediaType: string;
  readonly bytes: Uint8Array;
  readonly width?: number;
  readonly height?: number;
}

export interface PagePixels {
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

export interface RenderPageOptions {
  readonly scale: number;
  readonly clip?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface TextLayer {
  readonly runs: readonly {
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** 各 UTF-16 字符在旋转后页面的归一化边界（0..1），用于精确选区与高亮 */
    readonly charBoxes?: readonly {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }[];
  }[];
}

export interface PageLink {
  /** 链接热区，旋转后页面的归一化坐标（0..1） */
  readonly rect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly target:
    | BookHref
    | { readonly kind: 'external'; readonly url: string };
}

export interface ShardText {
  /** The first block continues the last paragraph of the preceding shard. */
  readonly continued?: boolean;
  readonly blocks: readonly {
    readonly offset: number;
    readonly text: string;
    readonly headingLevel?: number;
    readonly continued?: boolean;
  }[];
}

export interface Diagnostic {
  readonly severity: 'info' | 'warning' | 'error';
  readonly code: string;
  readonly message: string;
  readonly target?: string;
}

export interface BookIndex {
  readonly engineVersion: string;
  readonly revision: number;
  readonly completeness: 'skeleton' | 'partial' | 'complete';
  readonly metadata: BookMetadata;
  readonly rendition: Rendition;
  readonly toc: readonly TocNode[];
  readonly chapters: readonly Chapter[];
  readonly shards: readonly ShardInfo[];
  readonly pages: LogicalPages;
  readonly printedPages?: readonly {
    readonly label: string;
    readonly target: BookHref;
  }[];
}

export interface BookMetadata {
  readonly title: string;
  readonly authors: readonly string[];
  readonly language?: string;
  readonly publisher?: string;
  readonly description?: string;
  readonly identifiers: readonly {
    readonly scheme?: string;
    readonly value: string;
  }[];
  readonly subjects: readonly string[];
  readonly publishedAt?: string;
  readonly series?: { readonly name: string; readonly position?: number };
  readonly cover?: ResourceId;
}

export interface Rendition {
  readonly layout: 'reflowable' | 'fixed';
  readonly pageProgression: 'ltr' | 'rtl';
  readonly writingMode: 'horizontal-tb' | 'vertical-rl' | 'vertical-lr';
  readonly spread: 'auto' | 'none' | 'landscape' | 'both';
}

export interface TocNode {
  readonly id: string;
  readonly label: string;
  readonly target: BookHref;
  /** 骨架阶段省略；分片解析或 buildIndex 发现对应片段 id 后增量回填 */
  readonly resolved?: SourcePoint;
  readonly children: readonly TocNode[];
}

export interface Chapter {
  readonly title: string;
  readonly depth: number;
  readonly start: BookHref;
  /** 分片解析或 buildIndex 后增量回填，供单文件多章在分片卸载后准确匹配当前章 */
  readonly resolved?: SourcePoint;
}

export interface ShardInfo {
  readonly id: ShardId;
  readonly kind: 'flow' | 'fixed';
  readonly linear: boolean;
  readonly chars: { readonly value: number; readonly exact: boolean };
  readonly chapterStart: boolean;
  readonly breakBefore: boolean;
  readonly pageSpread?: 'left' | 'right' | 'center';
  readonly fixedSize?: { readonly width: number; readonly height: number };
}

export interface LogicalPages {
  readonly total: number;
  readonly exact: boolean;
  readonly shardStarts: readonly number[];
}

export type BookHref =
  | {
      readonly kind: 'entry';
      readonly href: string;
      readonly fragment?: string;
    }
  | { readonly kind: 'text'; readonly offset: number }
  | { readonly kind: 'page'; readonly page: number };

export interface SourceSpan {
  readonly start: SourcePoint;
  readonly end: SourcePoint;
}

export type ShardContent =
  | {
      readonly kind: 'flow';
      readonly span: SourceSpan;
      readonly html: string;
      readonly lang?: string;
      readonly dir?: 'ltr' | 'rtl';
      readonly resources: readonly ResourceRef[];
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly kind: 'fixed-html';
      readonly html: string;
      readonly css: string;
      readonly viewport: { readonly width: number; readonly height: number };
      readonly resources: readonly ResourceRef[];
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly kind: 'fixed-page';
      readonly width: number;
      readonly height: number;
      readonly hasText: boolean;
      readonly image?: ResourceRef & { readonly alt?: string };
      readonly links?: readonly PageLink[];
    };

export interface ResourceRef {
  readonly id: ResourceId;
  readonly mediaType: string;
  readonly width?: number;
  readonly height?: number;
}

export type ReadingMode = 'scroll' | 'paginated';

export type PageSpread = 'auto' | 'single' | 'double';

export interface ReaderStyleOptions {
  readonly chineseScript?: ReaderSettings['chineseScript'];
  /** 结构化文本排版选项（固定版式忽略） */
  readonly fontFamily?: string;
  readonly fontSize?: string;
  readonly lineHeight?: number | string;
  readonly letterSpacing?: string;
  readonly paragraphSpacing?: string;
  /** Auto indents Chinese prose by 2em and English prose after the chapter opening by 1.5em. */
  readonly paragraphIndent?: string;
  readonly color?: string;
  /** 流式正文背景或 PDF 视口背景。 */
  readonly background?: string;
  readonly turnBackground?: string;
  readonly padding?: string;
  readonly textAlign?: 'start' | 'justify';
  readonly writingMode?:
    | 'auto'
    | 'horizontal-tb'
    | 'vertical-rl'
    | 'vertical-lr';
  /** 写入 iframe <html> 根节点的属性（如 data-theme），供自定义 CSS 匹配 */
  readonly rootAttributes?: Readonly<Record<string, string>>;
  /** 外部追加的自定义阅读器 CSS 文本（内联写入沙箱 iframe） */
  readonly cssText?: string;
  /** 仅作用于插图的外观样式，不参与排版测量。 */
  readonly imageCss?: string;
}

export interface CreateViewOptions {
  readonly container: HTMLElement;
  readonly pageTurnArea?: 'page' | 'container';
  readonly pageMargin?: {
    element: HTMLElement;
    preview(layer: HTMLElement, at: Locator, measuredPage?: number): void;
  };
  readonly onReadingGesture?: () => void;
  readonly book: Book;
  readonly mode: ReadingMode;
  readonly pageTurnAnimation?: ReaderSettings['pageTurnAnimation'];
  readonly pageTurnGesture?: boolean;
  readonly touchSelection?: ReaderSettings['touchSelection'];
  readonly onTurnError?: (error: unknown) => void;
  /** 完整索引就绪后在后台测量流式书籍的全书页码。 */
  readonly paginateBook?: boolean;
  readonly translations?: import('./view/translations.js').Translations;
  /** Time to hold a text selection at the top or bottom before turning, in ms. Defaults to 5000. */
  readonly selectionEdgeDelayMs?: number;
  readonly initialLocator?: Locator;
  readonly annotations?: readonly BookAnnotation[];
  /** 显式指定视口宽高；省略时自动监听 container 尺寸变化 */
  readonly size?: { readonly width: number; readonly height: number };
  readonly style?: ReaderStyleOptions;
  readonly spread?: PageSpread;
  readonly pdfLayout?: PdfLayoutOptions;
  /** Fixed-page zoom relative to the fitted page size. */
  readonly zoom?: number;
}

export interface ViewLocation {
  readonly scroll?: ReaderLocation['scroll'];
  readonly locator: Locator;
  readonly reason: RelocateReason;
  readonly logicalPage: {
    readonly current: number;
    readonly total: number;
    readonly exact: boolean;
  };
  /** Fixed pages count spreads across the book. Reflow counts screens measured so far from the current jump. */
  readonly screenPage?: { readonly current: number; readonly total: number };
  readonly measuredPage?: number;
  /** 当前排版的全书页码。双页按单页计数，滚动模式按同尺寸单页排版。 */
  readonly pagination?:
    | 'pending'
    | 'failed'
    | { readonly current: number; readonly total: number };
}

export interface MemoryBudgets {
  readonly totalTargetBytes?: number;
  readonly sourceInFlightBytes?: number;
  readonly inflateWindowBytes?: number;
  readonly shardCacheBytes?: number;
  readonly resourceCacheBytes?: number;
  readonly resourceMaxBytes?: number;
  readonly resourceMaxPixels?: number;
  readonly indexBuildBytes?: number;
  readonly pdfEngineBytes?: number;
  readonly pdfFullLoadMaxBytes?: number;
  readonly pdfRenderPixels?: number;
  readonly viewMountedShards?: number;
  readonly viewDecodedImageBytes?: number;
}

export interface BookMetrics {
  inFlightBytes: number;
  pdfHeapBytes: number;
  reads: number;
  bytes: number;
  merged: number;
  peakInFlight: number;
  shardCacheBytes: number;
  resourceCacheBytes: number;
  ranges: { offset: number; length: number }[];
}
