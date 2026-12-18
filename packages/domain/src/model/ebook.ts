import type { AssetRef } from '@hamsterbase-modules/synapse';
import type { SyncDocuments } from '@hamsterbase-modules/synapse/runtime';
import { LoroDoc, LoroMap } from 'loro-crdt';
import {
  defaultGenerateId,
  defaultNow,
  defaultTranslate,
  type DomainClock,
  type DomainTranslatePort,
} from '../ports';
import { DomainError } from './errors';
import { ebookId, type EbookId } from './ids';

export const EBOOK_DOCUMENT_VERSION = 1;
export const EBOOK_SUMMARY_SCHEMA_VERSION = 1;
export const EBOOK_ANNOTATION_VERSION = 1;
export const EBOOK_READING_PROGRESS_VERSION = 1;
export const EBOOK_ASSET_KEYS = Object.freeze({ file: 'file', cover: 'cover' } as const);
const MAX_SOURCE_ID_LENGTH = 128;

export const EBOOK_FILE_TYPES = Object.freeze(['epub', 'mobi', 'azw3', 'pdf', 'txt'] as const);
export type EbookFileType = (typeof EBOOK_FILE_TYPES)[number];
export type EbookLayout = 'fixed' | 'reflowable';
export const EBOOK_ANNOTATION_STYLES = Object.freeze(['highlight', 'underline', 'wavy'] as const);
export type EbookAnnotationStyle = (typeof EBOOK_ANNOTATION_STYLES)[number];

export function isSupportedEbookFileType(value: string): value is EbookFileType {
  return EBOOK_FILE_TYPES.some((type) => type === value);
}

export function isSupportedEbookLayout(value: string): value is EbookLayout {
  return value === 'fixed' || value === 'reflowable';
}

export interface TextQuote {
  readonly text: string;
  readonly before: string;
  readonly after: string;
}

export type SourcePoint =
  | {
      readonly kind: 'entry';
      readonly href: string;
      readonly fragment?: string;
      readonly offset: number;
      readonly char?: number;
      readonly translationChar?: number;
    }
  | {
      readonly kind: 'text';
      readonly offset: number;
      readonly char?: number;
      readonly translationChar?: number;
    }
  | {
      readonly kind: 'page';
      readonly page: number;
      readonly x?: number;
      readonly y?: number;
      readonly char?: number;
    };

export interface EbookLocator {
  readonly v: 1;
  readonly source: SourcePoint;
  readonly text?: TextQuote;
  readonly progression?: number;
}

export interface EbookLocatorRange {
  readonly start: EbookLocator;
  readonly end: EbookLocator;
}

export interface EbookAnnotation {
  readonly id: string;
  readonly kind: 'text';
  readonly v: typeof EBOOK_ANNOTATION_VERSION;
  readonly range: EbookLocatorRange;
  readonly text: string;
  readonly note: string;
  readonly color: string;
  readonly style: string;
  readonly page?: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface EbookAnnotationInput {
  readonly range: EbookLocatorRange;
  readonly text: string;
  readonly color: string;
  readonly style: EbookAnnotationStyle;
  readonly note?: string;
  readonly page?: number;
}

export interface EbookAnnotationChanges {
  readonly color?: string;
  readonly style?: EbookAnnotationStyle;
  readonly note?: string;
}

export interface EbookReadingProgressAnchor {
  readonly locator: EbookLocator;
  readonly ratio?: number;
}

export interface EbookReadingProgress {
  readonly anchor: EbookReadingProgressAnchor;
  readonly updatedAt: number;
  readonly sourceId: string;
}

export interface EbookMetadata {
  readonly title: string;
  readonly authors: readonly string[];
  readonly fileType: EbookFileType;
  readonly layout: EbookLayout;
  readonly language?: string;
  readonly publisher?: string;
  readonly description?: string;
  readonly publishedAt?: string;
}

export interface EbookInput extends EbookMetadata {
  readonly fileName: string;
}

export type EbookContent = {
  readonly title: string;
  readonly authors: readonly string[];
  readonly fileType: string;
  readonly layout: string;
  readonly fileName: string;
  readonly size: number;
  readonly importedAt: number;
  readonly updatedAt: number;
};

export interface StoredEbookMetadata extends Omit<EbookMetadata, 'fileType' | 'layout'> {
  readonly fileType: string;
  readonly layout: string;
  readonly fileName: string;
  readonly size: number;
  readonly importedAt: number;
}

export type EbookCatalogSummary = EbookContent & {
  readonly isDeleted: 0 | 1;
  readonly isFavorite: 0 | 1;
  readonly fileAssetId: string;
  readonly coverAsset: string | null;
  readonly progress?:
    | readonly [lastReadAt: number]
    | readonly [lastReadAt: number, ratio: number]
    | null;
};

export interface EbookCatalogEntry extends EbookContent {
  readonly id: EbookId;
  readonly remoteOnly?: boolean;
  readonly isDeleted: boolean;
  readonly isFavorite: boolean;
  readonly fileAssetId: string;
  readonly coverAsset?: AssetRef;
  readonly ratio?: number;
  readonly lastReadAt?: number;
}

export const EBOOK_SHELF_SORT_FIELDS = Object.freeze([
  'recent',
  'importedAt',
  'title',
  'progress',
] as const);
export type EbookShelfSortField = (typeof EBOOK_SHELF_SORT_FIELDS)[number];
export type EbookShelfSortDirection = 'asc' | 'desc';

export interface EbookShelfSort {
  readonly field: EbookShelfSortField;
  readonly direction: EbookShelfSortDirection;
}

export const DEFAULT_EBOOK_SHELF_SORT: EbookShelfSort = Object.freeze({
  field: 'recent',
  direction: 'desc',
});

export function isEbookShelfSortField(value: unknown): value is EbookShelfSortField {
  return EBOOK_SHELF_SORT_FIELDS.some((field) => field === value);
}

export function normalizeEbookShelfSort(input: unknown): EbookShelfSort {
  const value =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  return {
    field: isEbookShelfSortField(value.field) ? value.field : DEFAULT_EBOOK_SHELF_SORT.field,
    direction:
      value.direction === 'asc' || value.direction === 'desc'
        ? value.direction
        : DEFAULT_EBOOK_SHELF_SORT.direction,
  };
}

function ebookSortValue(entry: EbookCatalogEntry, field: EbookShelfSortField): number {
  switch (field) {
    case 'recent':
      return Math.max(entry.lastReadAt ?? 0, entry.importedAt);
    case 'importedAt':
      return entry.importedAt;
    case 'progress':
      return entry.ratio ?? 0;
    default:
      return 0;
  }
}

export function sortEbookShelf(
  items: readonly EbookCatalogEntry[],
  sort: EbookShelfSort = DEFAULT_EBOOK_SHELF_SORT,
): EbookCatalogEntry[] {
  const factor = sort.direction === 'asc' ? 1 : -1;
  // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
  return [...items].sort((left, right) => {
    const diff =
      sort.field === 'title'
        ? left.title.localeCompare(right.title, undefined, { numeric: true, sensitivity: 'base' })
        : ebookSortValue(left, sort.field) - ebookSortValue(right, sort.field);
    return (
      diff * factor || left.title.localeCompare(right.title) || left.id.localeCompare(right.id)
    );
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isOffset(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPageNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isOptionalRatio(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && value >= 0 && value <= 1);
}

function isLocator(value: unknown): value is EbookLocator {
  if (!isRecord(value) || value.v !== 1 || !isRecord(value.source)) return false;
  const { source, text, progression } = value;
  if (!isOptionalRatio(progression)) return false;
  if (source.char !== undefined && !isOffset(source.char)) return false;
  if (
    text !== undefined &&
    (!isRecord(text) ||
      typeof text.text !== 'string' ||
      typeof text.before !== 'string' ||
      typeof text.after !== 'string')
  )
    return false;

  switch (source.kind) {
    case 'page':
      return isPageNumber(source.page) && isOptionalRatio(source.x) && isOptionalRatio(source.y);
    case 'text':
      return isOffset(source.offset);
    case 'entry':
      return (
        isOffset(source.offset) &&
        typeof source.href === 'string' &&
        source.href.trim().length > 0 &&
        (source.fragment === undefined || typeof source.fragment === 'string')
      );
    default:
      return false;
  }
}

function isLocatorRange(value: unknown): value is EbookLocatorRange {
  return isRecord(value) && isLocator(value.start) && isLocator(value.end);
}

export function parseAssetRef(raw: unknown): AssetRef | undefined {
  const value = parseJson(raw);
  if (!isRecord(value) || typeof value.id !== 'string' || !Array.isArray(value.chunks))
    return undefined;
  return value as unknown as AssetRef;
}

function readAsset(raw: unknown, translate: DomainTranslatePort): AssetRef | undefined {
  if (raw == null) return undefined;
  const asset = parseAssetRef(raw);
  if (!asset) throw new DomainError('ebook.error.corrupted', undefined, translate);
  return asset;
}

function clampRatio(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;
}

function progressEnvelope(raw: unknown) {
  const value = parseJson(raw);
  if (!isRecord(value)) return undefined;
  const { updatedAt, ratio, locator } = value;
  if (
    typeof updatedAt !== 'number' ||
    !Number.isFinite(updatedAt) ||
    updatedAt <= 0 ||
    !(ratio === null || (typeof ratio === 'number' && ratio >= 0 && ratio <= 1))
  )
    return undefined;
  return { ...value, updatedAt, ratio, locator };
}

export function parseEbookProgress(
  raw: unknown,
  sourceId: string,
): EbookReadingProgress | undefined {
  const value = progressEnvelope(raw);
  if (!sourceId || !value || !isLocator(value.locator)) return undefined;
  return {
    sourceId,
    updatedAt: value.updatedAt,
    anchor: { locator: value.locator, ratio: value.ratio ?? undefined },
  };
}

function ebookPositionSignature(anchor: EbookReadingProgressAnchor): string {
  return JSON.stringify([anchor.locator, clampRatio(anchor.ratio) ?? null]);
}

export function ebookCatalogEntry(
  entry: {
    readonly id: string;
    readonly remoteOnly?: boolean;
    readonly summary: Readonly<Record<string, unknown>>;
  },
  translate: DomainTranslatePort = defaultTranslate,
): EbookCatalogEntry {
  const summary = entry.summary as Partial<EbookCatalogSummary>;
  return {
    id: ebookId(entry.id, translate),
    remoteOnly: entry.remoteOnly,
    title: summary.title ?? '',
    authors: Array.isArray(summary.authors) ? summary.authors : [],
    fileType: summary.fileType ?? '',
    layout: summary.layout ?? '',
    fileName: summary.fileName ?? '',
    size: summary.size ?? 0,
    importedAt: summary.importedAt ?? 0,
    updatedAt: summary.updatedAt ?? 0,
    isDeleted: summary.isDeleted === 1,
    isFavorite: summary.isFavorite === 1,
    fileAssetId: summary.fileAssetId ?? '',
    coverAsset: parseAssetRef(summary.coverAsset),
    ratio: clampRatio(summary.progress?.[1]),
    lastReadAt: typeof summary.progress?.[0] === 'number' ? summary.progress[0] : undefined,
  };
}

const DEFAULT_CLOCK: DomainClock = Object.freeze({
  generateId: defaultGenerateId,
  now: defaultNow,
  translate: defaultTranslate,
});

export class EbookDocument {
  constructor(
    private readonly document: LoroDoc,
    private readonly clock: DomainClock = DEFAULT_CLOCK,
  ) {}

  static create(
    input: EbookMetadata,
    fileAsset: AssetRef,
    coverAsset?: AssetRef,
    importedAt?: number,
    previous?: EbookCatalogEntry,
    clock: DomainClock = DEFAULT_CLOCK,
  ): EbookDocument {
    const timestamp = importedAt ?? clock.now();
    const document = new LoroDoc();
    document.getMap('synapse').set('itemId', previous?.id ?? clock.generateId());
    const map = document.getMap('ebook');
    map.set('v', EBOOK_DOCUMENT_VERSION);
    map.set('title', previous?.title ?? input.title);
    map.set('authors', [...(previous?.authors ?? input.authors)]);
    map.set('fileType', input.fileType);
    map.set('layout', input.layout);
    map.set('importedAt', timestamp);
    map.set('updatedAt', previous?.updatedAt ?? timestamp);
    map.set('isFavorite', previous?.isFavorite ?? false);
    map.set('isDeleted', false);
    const assets = document.getMap('ebook.assets');
    assets.set(EBOOK_ASSET_KEYS.file, fileAsset);
    assets.set(EBOOK_ASSET_KEYS.cover, coverAsset ?? null);
    for (const key of ['language', 'publisher', 'description', 'publishedAt'] as const) {
      const value = input[key];
      if (value) map.set(key, value);
    }
    document.commit();
    return new EbookDocument(document, clock);
  }

  commit(options?: { readonly touch?: boolean }): LoroDoc {
    if (this.document.getPendingTxnLength() > 0 && options?.touch !== false) this.touch();
    this.document.commit();
    return this.document;
  }

  getId(): EbookId {
    return ebookId(this.document.getMap('synapse').get('itemId') as string, this.clock.translate);
  }

  private checkedMap() {
    const map = this.document.getMap('ebook');
    if (map.get('v') !== EBOOK_DOCUMENT_VERSION) {
      throw new DomainError('ebook.error.unsupportedVersion', undefined, this.clock.translate);
    }
    return map;
  }

  isDeleted(): boolean {
    return this.checkedMap().get('isDeleted') === true;
  }

  setDeleted(deleted: boolean): void {
    const map = this.checkedMap();
    if (map.get('isDeleted') !== deleted) map.set('isDeleted', deleted);
  }

  updateTitle(title: string): void {
    const map = this.checkedMap();
    if (map.get('title') !== title) map.set('title', title);
  }

  isFavorite(): boolean {
    return this.checkedMap().get('isFavorite') === true;
  }

  setFavorite(favorite: boolean): void {
    const map = this.checkedMap();
    if (map.get('isFavorite') !== favorite) map.set('isFavorite', favorite);
  }

  getFileAsset(): AssetRef {
    const file = readAsset(
      this.document.getMap('ebook.assets').get(EBOOK_ASSET_KEYS.file),
      this.clock.translate,
    );
    if (!file) throw new DomainError('ebook.error.corrupted', undefined, this.clock.translate);
    return file;
  }

  getCoverAsset(): AssetRef | undefined {
    return readAsset(
      this.document.getMap('ebook.assets').get(EBOOK_ASSET_KEYS.cover),
      this.clock.translate,
    );
  }

  setCoverAsset(cover?: AssetRef): void {
    this.document.getMap('ebook.assets').set(EBOOK_ASSET_KEYS.cover, cover ?? null);
  }

  getAllAssets(): AssetRef[] {
    this.checkedMap();
    const assets = [this.getFileAsset()];
    for (const [key, raw] of this.document.getMap('ebook.assets').entries()) {
      if (key === EBOOK_ASSET_KEYS.file) continue;
      const asset = readAsset(raw, this.clock.translate);
      if (asset) assets.push(asset);
    }
    return assets;
  }

  getMetadata(): StoredEbookMetadata {
    const map = this.checkedMap();
    const file = this.getFileAsset();
    const text = (key: string) => {
      const value = map.get(key);
      return typeof value === 'string' && value ? value : undefined;
    };
    const authors = map.get('authors');
    return {
      title: (map.get('title') as string) ?? '',
      authors: Array.isArray(authors)
        ? authors.filter((item): item is string => typeof item === 'string')
        : [],
      fileType: text('fileType') ?? '',
      layout: text('layout') ?? '',
      language: text('language'),
      publisher: text('publisher'),
      description: text('description'),
      publishedAt: text('publishedAt'),
      fileName: file.fileName ?? '',
      size: file.byteLength,
      importedAt: (map.get('importedAt') as number) ?? 0,
    };
  }

  addAnnotation(annotation: EbookAnnotation): void {
    this.checkedMap();
    const annotations = this.document.getMap('ebook.annotations');
    if (
      annotations.get(annotation.id) !== undefined ||
      annotation.kind !== 'text' ||
      annotation.v !== EBOOK_ANNOTATION_VERSION ||
      !isLocatorRange(annotation.range)
    ) {
      throw new DomainError('ebook.error.invalidAnnotationRange', undefined, this.clock.translate);
    }
    const map = annotations.setContainer(annotation.id, new LoroMap());
    map.set('kind', 'text');
    map.set('v', EBOOK_ANNOTATION_VERSION);
    map.set('range', JSON.stringify(annotation.range));
    map.set('text', annotation.text);
    map.set('note', annotation.note);
    map.set('color', annotation.color);
    map.set('style', annotation.style);
    if (annotation.page !== undefined) map.set('page', annotation.page);
    map.set('isDeleted', false);
    map.set('createdAt', annotation.createdAt);
    map.set('updatedAt', annotation.updatedAt);
  }

  getAnnotations(): readonly EbookAnnotation[] {
    const value = this.document.getMap('ebook.annotations').toJSON();
    const annotations: EbookAnnotation[] = [];
    for (const [id, item] of Object.entries(value)) {
      if (
        !isRecord(item) ||
        item.kind !== 'text' ||
        item.v !== EBOOK_ANNOTATION_VERSION ||
        item.isDeleted === true
      )
        continue;
      const range = parseJson(item.range);
      if (!isLocatorRange(range)) continue;
      if (typeof item.text !== 'string') continue;
      annotations.push({
        id,
        kind: 'text',
        v: EBOOK_ANNOTATION_VERSION,
        range: { start: range.start, end: range.end },
        text: item.text,
        note: typeof item.note === 'string' ? item.note : '',
        color: typeof item.color === 'string' ? item.color : 'yellow',
        style: typeof item.style === 'string' ? item.style : 'highlight',
        page: isPageNumber(item.page) ? item.page : undefined,
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : 0,
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : 0,
      });
    }
    // oxlint-disable-next-line unicorn/no-array-sort -- ES2022 lib 不含 Array#toSorted。
    annotations.sort(
      (left, right) =>
        (left.range.start.progression ?? 0) - (right.range.start.progression ?? 0) ||
        left.createdAt - right.createdAt ||
        left.id.localeCompare(right.id),
    );
    return annotations;
  }

  private getAnnotationMap(id: string): LoroMap {
    this.checkedMap();
    const annotation = this.document.getMap('ebook.annotations').get(id);
    if (
      !(annotation instanceof LoroMap) ||
      annotation.get('kind') !== 'text' ||
      annotation.get('v') !== EBOOK_ANNOTATION_VERSION ||
      typeof annotation.get('text') !== 'string' ||
      !isLocatorRange(parseJson(annotation.get('range')))
    ) {
      throw new DomainError('error.annotationNotFound', { annotationId: id }, this.clock.translate);
    }
    return annotation;
  }

  updateAnnotation(id: string, { color, style, note }: EbookAnnotationChanges): void {
    const annotation = this.getAnnotationMap(id);
    if (color !== undefined) annotation.set('color', color);
    if (style !== undefined) annotation.set('style', style);
    if (note !== undefined) annotation.set('note', note);
    annotation.set('updatedAt', this.clock.now());
  }

  setAnnotationDeleted(id: string, deleted: boolean): void {
    this.getAnnotationMap(id).set('isDeleted', deleted);
  }

  getReadingProgress(): EbookReadingProgress | undefined {
    let latest: EbookReadingProgress | undefined;
    const prefix = EBOOK_READING_PROGRESS_VERSION + '/';
    for (const [key, raw] of this.document.getMap('ebook.readingProgress').entries()) {
      if (!key.startsWith(prefix)) continue;
      const value = parseEbookProgress(raw, key.slice(prefix.length));
      if (
        value &&
        (!latest ||
          value.updatedAt > latest.updatedAt ||
          (value.updatedAt === latest.updatedAt && value.sourceId > latest.sourceId))
      )
        latest = value;
    }
    return latest;
  }

  private latestProgressEnvelope() {
    let latest: ReturnType<typeof progressEnvelope>;
    let latestKey = '';
    for (const [key, raw] of this.document.getMap('ebook.readingProgress').entries()) {
      const value = progressEnvelope(raw);
      if (!value) return undefined;
      if (
        !latest ||
        value.updatedAt > latest.updatedAt ||
        (value.updatedAt === latest.updatedAt && key > latestKey)
      ) {
        latest = value;
        latestKey = key;
      }
    }
    return latest ? { ...latest, key: latestKey } : null;
  }

  private summaryProgress(): EbookCatalogSummary['progress'] {
    const latest = this.latestProgressEnvelope();
    if (!latest) return latest;
    return latest.ratio === null ? [latest.updatedAt] : [latest.updatedAt, latest.ratio];
  }

  updateReadingProgress({ sourceId, updatedAt, anchor }: EbookReadingProgress): boolean {
    this.checkedMap();
    if (
      !sourceId ||
      sourceId.length > MAX_SOURCE_ID_LENGTH ||
      !Number.isFinite(updatedAt) ||
      updatedAt <= 0 ||
      !isLocator(anchor.locator)
    )
      return false;
    const key = EBOOK_READING_PROGRESS_VERSION + '/' + sourceId;
    const map = this.document.getMap('ebook.readingProgress');
    const ratio = clampRatio(anchor.ratio) ?? null;
    const raw = map.get(key);
    const existing = progressEnvelope(raw);
    if (raw !== undefined) {
      if (!existing || existing.updatedAt >= updatedAt || !isLocator(existing.locator))
        return false;
      if (
        ebookPositionSignature({
          locator: existing.locator,
          ratio: existing.ratio ?? undefined,
        }) === ebookPositionSignature(anchor) &&
        this.latestProgressEnvelope()?.key === key
      )
        return false;
    }
    map.set(key, JSON.stringify({ ...existing, updatedAt, ratio, locator: anchor.locator }));
    return true;
  }

  private touch(updatedAt = this.clock.now()): void {
    const map = this.checkedMap();
    map.set('updatedAt', Math.max(updatedAt, ((map.get('updatedAt') as number) ?? 0) + 1));
  }

  getSummary(): EbookCatalogSummary {
    const metadata = this.getMetadata();
    const coverAsset = this.getCoverAsset();
    const progress = this.summaryProgress();
    return {
      title: metadata.title,
      authors: metadata.authors,
      fileType: metadata.fileType,
      layout: metadata.layout,
      fileName: metadata.fileName,
      size: metadata.size,
      importedAt: metadata.importedAt,
      updatedAt: (this.checkedMap().get('updatedAt') as number) ?? metadata.importedAt,
      isDeleted: this.isDeleted() ? 1 : 0,
      isFavorite: this.isFavorite() ? 1 : 0,
      fileAssetId: this.getFileAsset().id,
      coverAsset: coverAsset ? JSON.stringify(coverAsset) : null,
      ...(progress === undefined ? {} : { progress }),
    };
  }
}

export const ebookSyncDocuments: SyncDocuments = Object.freeze({
  assets: (doc: LoroDoc) => new EbookDocument(doc).getAllAssets(),
  summary: (doc: LoroDoc) => new EbookDocument(doc).getSummary(),
  summarySchemaVersion: EBOOK_SUMMARY_SCHEMA_VERSION,
});

export const ebookSyncOptions = Object.freeze({ publishDelay: 2000, minRefreshInterval: 30_000 });
