import type {
  BookFormat,
  PagePixels,
  BookHref,
  BookMetadata,
  Chapter,
  Locator,
  RenderPageOptions,
  Rendition,
  ResourceData,
  ShardContent,
  ShardText,
  SourcePoint,
  TextLayer,
  TocNode,
  BookIndex,
  ShardInfo,
} from '../types.js';
export interface Unit {
  id: string;
  start: SourcePoint;
  size: number;
  fixed?: boolean;
  linear?: boolean;
  spread?: 'left' | 'right' | 'center';
}
export interface Part {
  start: SourcePoint;
  end: SourcePoint;
  content: ShardContent;
  text: ShardText;
  anchors?: Record<string, number>;
  sourceBytes?: number;
  headings?: { title: string; depth: number; offset: number }[];
}
export interface Adapter {
  format: BookFormat;
  metadata: BookMetadata;
  rendition: Rendition;
  toc: TocNode[];
  chapters: Chapter[];
  printedPages?: BookIndex['printedPages'];
  units: Unit[];
  parts(unit: Unit, signal?: AbortSignal): AsyncIterable<Part>;
  hrefPoint?(target: BookHref): SourcePoint | undefined;
  restoreUnit?(unit: number, info: readonly IndexedShard[]): void;
  fragmentOffset?(href: string, fragment: string): number | undefined;
  resource?(id: string, signal?: AbortSignal): Promise<ResourceData>;
  layer?(page: number, signal?: AbortSignal): Promise<TextLayer>;
  raster?(
    page: number,
    options: RenderPageOptions,
    signal?: AbortSignal
  ): Promise<Raster>;
  /** Optional direct lossless Blob renderer reusing a serialized scratch pixel buffer. */
  rasterBlob?(
    page: number,
    options: RenderPageOptions,
    signal?: AbortSignal
  ): Promise<Blob>;
  heapBytes?(): number;
  close?(): void;
}
export type Raster = PagePixels;
export interface IndexedShard extends ShardInfo {
  start: SourcePoint;
  end?: SourcePoint;
  unit: number;
  anchors?: Record<string, number>;
  headings?: Part['headings'];
  sourceBytes?: number;
}
export type IndexedBook = Omit<BookIndex, 'shards'> & {
  readonly shards: readonly IndexedShard[];
};
export const locator = (source: SourcePoint): Locator => ({ v: 1, source });
