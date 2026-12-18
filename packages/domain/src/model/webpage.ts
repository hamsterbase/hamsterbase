import type { AssetRef, CatalogEntry as SynapseEntry } from '@hamsterbase-modules/synapse';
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
import { webpageId, type WebpageId } from './ids';

export type { AssetRef };

export const webpageAnnotationColors = Object.freeze([
  'yellow',
  'green',
  'blue',
  'pink',
  'purple',
] as const);
export type WebpageAnnotationColor = (typeof webpageAnnotationColors)[number];

/** 未知颜色只在展示时降级，不将后备颜色写回文档。 */
export function displayAnnotationColor(color: string): WebpageAnnotationColor {
  return webpageAnnotationColors.find((known) => known === color) ?? 'yellow';
}

export type ReadingProgressMode = 'snapshot' | 'reader';

export interface ReadingProgressAnchor {
  readonly text: string;
  readonly before: string;
  readonly after: string;
  /** 同模式兜底比例（0..1）；跨模式恢复时不使用此比例。 */
  readonly ratio: number;
}

export interface ReadingProgress {
  readonly anchor: ReadingProgressAnchor;
  readonly mode: ReadingProgressMode;
  readonly updatedAt: number;
  readonly sourceId: string;
}

const MAX_TEXT_LENGTH = 96;
const MAX_CONTEXT_LENGTH = 48;
const MAX_SOURCE_ID_LENGTH = 128;
const MAX_READING_PROGRESS_SOURCES = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function parseReadingProgress(raw: unknown): ReadingProgress | undefined {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!isRecord(value) || !isRecord(value.anchor)) return undefined;
  const { text, before, after, ratio } = value.anchor;
  const { mode, updatedAt, sourceId } = value;
  if (
    typeof text !== 'string' ||
    typeof before !== 'string' ||
    typeof after !== 'string' ||
    typeof ratio !== 'number' ||
    !Number.isFinite(ratio) ||
    (mode !== 'snapshot' && mode !== 'reader') ||
    typeof updatedAt !== 'number' ||
    !Number.isFinite(updatedAt) ||
    updatedAt <= 0 ||
    typeof sourceId !== 'string' ||
    sourceId.length === 0 ||
    sourceId.length > MAX_SOURCE_ID_LENGTH
  ) {
    return undefined;
  }
  const normalizedText = text.trim().slice(0, MAX_TEXT_LENGTH);
  const clampedRatio = Math.min(1, Math.max(0, ratio));

  return {
    anchor: {
      text: normalizedText,
      before: before.trim().slice(-MAX_CONTEXT_LENGTH),
      after: after.trim().slice(0, MAX_CONTEXT_LENGTH),
      ratio: Math.round(clampedRatio * 10_000) / 10_000,
    },
    mode,
    updatedAt: Math.trunc(updatedAt),
    sourceId,
  };
}

export function serializeReadingProgress(progress: ReadingProgress): string | undefined {
  const normalized = parseReadingProgress(progress);
  return normalized ? JSON.stringify(normalized) : undefined;
}

export function sameReadingProgress(
  left: ReadingProgress | undefined,
  right: ReadingProgress | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.mode === right.mode &&
    left.anchor.text === right.anchor.text &&
    left.anchor.before === right.anchor.before &&
    left.anchor.after === right.anchor.after &&
    Math.abs(left.anchor.ratio - right.anchor.ratio) < 0.005
  );
}

export function shouldRestoreReadingProgress(progress: ReadingProgress | undefined): boolean {
  if (!progress) return false;
  return progress.anchor.text.length >= 4 || progress.anchor.ratio > 0.02;
}

export function parseHttpUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeHttpUrlInput(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('.')) return undefined;
  const direct = parseHttpUrl(trimmed);
  if (direct) return direct;
  // 先检查原始主机与端口，避免 URL 解析器将相对路径或反斜杠解释为主机。
  const authority = trimmed.split(/[/?#]/, 1)[0]!;
  if (/\s/.test(trimmed) || !/^(?:\[[\da-f:.]+\]|[^:@\\]+)(?::\d+)?$/i.test(authority)) {
    return undefined;
  }
  const candidate = parseHttpUrl(`https://${trimmed}`);
  if (!candidate) return undefined;
  const host = new URL(candidate).hostname.replace(/\.$/, '');
  if (host === 'localhost' || host.startsWith('[')) return candidate;
  const labels = host.split('.');
  return labels.length > 1 && labels.every((label) => /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(label))
    ? candidate
    : undefined;
}

/** 按原始字符串切片拆分协议、主机与路径，保证三段拼接严格等于原值以便突出域名。 */
export function splitUrlForDisplay(
  rawUrl: string,
): { readonly prefix: string; readonly host: string; readonly suffix: string } | undefined {
  const match = /^(https?:\/\/(?:[^/?#]+@)?)([^/?#]+)(.*)$/i.exec(rawUrl);
  if (!match) return undefined;
  return { prefix: match[1]!, host: match[2]!, suffix: match[3]! };
}

/** 系统分享可能在链接前后附上标题和标点，只接受一个 HTTP(S) 网页地址。 */
export function extractWebpageLink(text: string): { url: string; title: string } | undefined {
  const input = text.trim();
  const match = /https?:\/\/[^\s<>"“”《》，。；！、]+/iu.exec(input);
  if (!match) {
    const url = normalizeHttpUrlInput(input);
    return url ? { url, title: '' } : undefined;
  }
  let raw = match[0].replace(/[.,;!）】」』]+$/u, '');
  if (raw.endsWith(')') && raw.split(')').length > raw.split('(').length) raw = raw.slice(0, -1);
  const url = parseHttpUrl(raw);
  if (!url) return undefined;
  const title = (input.slice(0, match.index) + ' ' + input.slice(match.index + match[0].length))
    .replace(/^[\s《【「“(（:：|｜—-]+|[\s》】」”)），。:：|｜—-]+$/gu, '')
    .trim();
  return { url, title };
}

export type WebpageSnapshotFormat = 'html' | 'mhtml' | 'webarchive';
export type WebpageFileType = WebpageSnapshotFormat | 'url';

/** 仅当旧 Item 的摘要投影需要变更时递增，缺省时省略的新字段沿用原版本。 */
export const WEBPAGE_SUMMARY_SCHEMA_VERSION = 1;

function cleanFileStem(value: string): string {
  return Array.from(value.replace(/[/\\:*?"<>|\p{Cc}]+/gu, ' ').trim())
    .slice(0, 100)
    .join('')
    .trimEnd();
}

export function snapshotFileName(
  title: string,
  original: string | undefined,
  id: string,
  extension: WebpageSnapshotFormat,
): string {
  const stem =
    cleanFileStem(title) ||
    cleanFileStem((original ?? '').replace(/\.[^.]*$/u, '')) ||
    'webpage-' + id;
  return stem + '.' + extension;
}

export function mediaTypeForExtension(extension: WebpageSnapshotFormat): string {
  switch (extension) {
    case 'html':
      return 'text/html';
    case 'mhtml':
      return 'multipart/related';
    case 'webarchive':
      return 'application/x-webarchive';
  }
}

export function snapshotFormat(
  fileName: string,
  translate: DomainTranslatePort = defaultTranslate,
): WebpageSnapshotFormat {
  const extension = fileName.toLowerCase().split('.').pop();
  if (extension === 'html' || extension === 'htm') return 'html';
  if (extension === 'mhtml' || extension === 'mht') return 'mhtml';
  if (extension === 'webarchive') return 'webarchive';
  throw new DomainError('error.unsupportedSnapshotFile', { fileName }, translate);
}

export function fallbackTitle(fileName: string): string {
  return fileName.replace(/\.(?:html?|mht(?:ml)?|webarchive)$/i, '') || fileName;
}

export interface WebpageContent {
  readonly title: string;
  readonly url: string;
  readonly isRead: boolean;
  readonly isOpened: boolean;
  readonly isFavorite: boolean;
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly importedAt: number;
  readonly updatedAt: number;
  readonly fileType: WebpageFileType;
  readonly size: number;
}

export interface CatalogEntry extends WebpageContent {
  readonly id: WebpageId;
  readonly remoteOnly?: boolean;
  readonly snapshotAssetId?: string;
  readonly importContentId?: string;
}

/** 用 type 而非 interface：需要能赋给带索引签名的 Synapse ItemSummary。 */
export type WebpageCatalogSummary = {
  readonly title: string;
  readonly url: string;
  readonly isRead: 0 | 1;
  readonly isOpened?: 1;
  readonly isDeleted?: 0 | 1;
  readonly isFavorite: 0 | 1;
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly importedAt: number;
  readonly updatedAt: number;
  readonly fileType: WebpageFileType;
  readonly size: number;
  readonly snapshotAssetId?: string;
  readonly importContentId?: string;
};

export interface WebpageUrlInput {
  readonly url: string;
  readonly title: string;
  readonly isFavorite?: boolean;
  readonly isRead?: boolean;
  readonly tags?: readonly string[];
  readonly annotations?: readonly WebpageAnnotation[];
  readonly createdAt?: number;
  readonly importContentId?: string;
}

export interface WebpageInput {
  readonly title: string;
  readonly url: string;
  readonly createdAt: number;
  readonly fileType: WebpageSnapshotFormat;
  readonly size: number;
  readonly isFavorite?: boolean;
  readonly isRead?: boolean;
  readonly tags?: readonly string[];
  readonly annotations?: readonly WebpageAnnotation[];
}

export interface WebpageAnnotation {
  readonly id: string;
  readonly before: string;
  readonly text: string;
  readonly after: string;
  readonly color: string;
  readonly note: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface WebpageAnnotationInput {
  readonly before: string;
  readonly text: string;
  readonly after: string;
  readonly color?: WebpageAnnotationColor;
  readonly note?: string;
}

export interface WebpageAnnotationChanges {
  readonly color?: WebpageAnnotationColor;
  readonly note?: string;
}

export type WebpageEdit =
  | { kind: 'title' | 'url' | 'addTag' | 'removeTag'; value: string }
  | { kind: 'read' | 'favorite' | 'deleted'; value: boolean }
  | { kind: 'opened' }
  | { kind: 'addAnnotation'; annotation: WebpageAnnotation }
  | { kind: 'editAnnotation'; id: string; changes: WebpageAnnotationChanges }
  | { kind: 'deleteAnnotation'; id: string; deleted: boolean }
  | { kind: 'readingProgress'; progress: ReadingProgress };

export interface SavedWebpage {
  readonly id: WebpageId;
  readonly summary: WebpageCatalogSummary;
}

export interface StoredSnapshot {
  readonly bytes: Uint8Array;
  readonly format: WebpageSnapshotFormat;
  readonly fileName: string;
  readonly mediaType: string;
}

export type DocumentSyncScope = { kind: 'global' } | { kind: 'item'; id: WebpageId };
export type DocumentChangeScope =
  | DocumentSyncScope
  | { kind: 'items'; ids: readonly WebpageId[] }
  | { kind: 'full'; failedIds?: readonly WebpageId[] };

export interface StoredWebpageInfo extends SavedWebpage {
  readonly annotations: readonly WebpageAnnotation[];
  readonly readingProgress?: ReadingProgress;
}

export type ReadWebpageResult =
  | (StoredWebpageInfo & { status: 'ready'; snapshot?: StoredSnapshot })
  | { status: 'not-downloaded' };

export interface LibraryDocumentEntry extends SynapseEntry {
  readonly remoteOnly?: boolean;
}

export function catalogBookmark(
  entry?: Pick<LibraryDocumentEntry, 'id' | 'summary'>,
  translate: DomainTranslatePort = defaultTranslate,
): StoredWebpageInfo | undefined {
  if (entry?.summary.fileType === 'url') {
    return {
      id: webpageId(entry.id, translate),
      summary: entry.summary as WebpageCatalogSummary,
      annotations: [],
    };
  }
  return undefined;
}

export function catalogEntry(
  entry: Pick<LibraryDocumentEntry, 'id' | 'remoteOnly' | 'summary'>,
  translate: DomainTranslatePort = defaultTranslate,
): CatalogEntry {
  const summary = entry.summary as WebpageCatalogSummary;
  return {
    id: webpageId(entry.id, translate),
    remoteOnly: entry.remoteOnly,
    snapshotAssetId: summary.snapshotAssetId,
    importContentId: summary.importContentId,
    title: summary.title,
    url: summary.url,
    isRead: summary.isRead === 1,
    isOpened: summary.isOpened === 1 || summary.isRead === 1,
    isFavorite: summary.isFavorite === 1,
    tags: summary.tags,
    createdAt: summary.createdAt,
    importedAt: summary.importedAt,
    updatedAt: summary.updatedAt,
    fileType: summary.fileType,
    size: summary.size,
  };
}

export function collectAssetOwners(
  entries: readonly LibraryDocumentEntry[],
  translate: DomainTranslatePort = defaultTranslate,
) {
  const owners = new Map<string, SavedWebpage & Pick<LibraryDocumentEntry, 'remoteOnly'>>();
  for (const { id, summary, remoteOnly } of entries) {
    const webpage = summary as WebpageCatalogSummary;
    const assetId = webpage.snapshotAssetId;
    if (typeof assetId !== 'string') continue;
    const existing = owners.get(assetId);
    // 旧版本可能留下多份同内容的网页。优先保留在库的网页，其余取最近删除的一份。
    if (
      existing &&
      (existing.summary.isDeleted !== 1 ||
        (webpage.isDeleted === 1 && existing.summary.updatedAt >= webpage.updatedAt))
    )
      continue;
    owners.set(assetId, { id: webpageId(id, translate), summary: webpage, remoteOnly });
  }
  return owners;
}

const DEFAULT_CLOCK: DomainClock = Object.freeze({
  generateId: defaultGenerateId,
  now: defaultNow,
  translate: defaultTranslate,
});

export class WebpageDocument {
  constructor(
    private readonly document: LoroDoc,
    private readonly clock: DomainClock = DEFAULT_CLOCK,
  ) {}

  static create(
    input: WebpageInput,
    snapshotAsset: AssetRef,
    importedAt?: number,
    clock: DomainClock = DEFAULT_CLOCK,
  ): WebpageDocument {
    return WebpageDocument.createItem(input, snapshotAsset, importedAt ?? clock.now(), clock);
  }

  static createUrl(
    input: WebpageUrlInput,
    now?: number,
    clock: DomainClock = DEFAULT_CLOCK,
  ): WebpageDocument {
    const timestamp = now ?? clock.now();
    return WebpageDocument.createItem(
      { ...input, createdAt: input.createdAt ?? timestamp, fileType: 'url', size: 0 },
      undefined,
      timestamp,
      clock,
    );
  }

  private static createItem(
    input: Omit<WebpageInput, 'fileType'> & {
      fileType: WebpageFileType;
      readonly importContentId?: string;
    },
    snapshotAsset: AssetRef | undefined,
    importedAt: number,
    clock: DomainClock,
  ) {
    const document = new LoroDoc();
    document.getMap('synapse').set('itemId', clock.generateId());
    const map = document.getMap('webpage');
    map.set('title', input.title);
    map.set('url', input.url);
    map.set('createdAt', input.createdAt);
    map.set('importedAt', importedAt);
    map.set('updatedAt', importedAt);
    map.set('fileType', input.fileType);
    map.set('size', input.size);
    if (snapshotAsset) map.set('snapshotAsset', snapshotAsset);
    if (input.importContentId) map.set('importContentId', input.importContentId);
    if (input.isFavorite) map.set('isFavorite', true);
    if (input.isRead) map.set('isRead', true);
    if (input.tags?.length) {
      const list = document.getList('webpage.tags');
      for (const tag of new Set(input.tags.map((item) => item.trim()).filter(Boolean))) {
        list.push(tag);
      }
    }
    if (input.annotations?.length) {
      const annotationsMap = document.getMap('webpage.annotations');
      for (const annotation of input.annotations) {
        const entry = annotationsMap.setContainer(annotation.id, new LoroMap());
        for (const [key, value] of Object.entries(annotation)) entry.set(key, value);
      }
    }
    // 先提交新建内容，首次保存时不会因为“有改动”而推进 updatedAt。
    document.commit();
    return new WebpageDocument(document, clock);
  }

  commit(options?: { readonly touch?: boolean }): LoroDoc {
    if (this.document.getPendingTxnLength() > 0 && options?.touch !== false) this.touch();
    this.document.commit();
    return this.document;
  }

  getId(): WebpageId {
    return webpageId(this.document.getMap('synapse').get('itemId') as string, this.clock.translate);
  }

  isDeleted(): boolean {
    return this.document.getMap('webpage').get('isDeleted') === true;
  }

  setDeleted(deleted: boolean): void {
    const map = this.document.getMap('webpage');
    if (map.get('isDeleted') !== deleted) map.set('isDeleted', deleted);
  }

  updateTitle(title: string): void {
    const map = this.document.getMap('webpage');
    if (map.get('title') !== title) map.set('title', title);
  }

  updateUrl(url: string): void {
    const map = this.document.getMap('webpage');
    if (this.getFileType() === 'url' && !parseHttpUrl(url)) {
      throw new DomainError('import.invalidUrl', undefined, this.clock.translate);
    }
    if (map.get('url') !== url) map.set('url', url);
  }

  updateReadState(isRead: boolean): void {
    this.document.getMap('webpage').set('isRead', isRead);
  }

  markOpened(): boolean {
    const map = this.document.getMap('webpage');
    if (map.get('isOpened') === true) return false;
    map.set('isOpened', true);
    return true;
  }

  updateFavorite(isFavorite: boolean): void {
    this.document.getMap('webpage').set('isFavorite', isFavorite);
  }

  private getTags(): readonly string[] {
    return [...new Set(this.document.getList('webpage.tags').toArray() as string[])];
  }

  addTag(tag: string): void {
    const list = this.document.getList('webpage.tags');
    if (!(list.toArray() as string[]).includes(tag)) list.push(tag);
  }

  removeTag(tag: string): void {
    const list = this.document.getList('webpage.tags');
    const current = list.toArray() as string[];
    for (let index = current.length - 1; index >= 0; index -= 1) {
      if (current[index] === tag) list.delete(index, 1);
    }
  }

  replaceSnapshot(asset: AssetRef, format: WebpageSnapshotFormat, size: number) {
    const map = this.document.getMap('webpage');
    map.set('snapshotAsset', asset);
    map.set('fileType', format);
    map.set('size', size);
  }

  getSnapshotAsset(): AssetRef | undefined {
    return this.document.getMap('webpage').get('snapshotAsset') as AssetRef | undefined;
  }

  getFileType(): WebpageFileType {
    return this.document.getMap('webpage').get('fileType') as WebpageFileType;
  }

  addAnnotation(annotation: WebpageAnnotation): void {
    const map = this.document
      .getMap('webpage.annotations')
      .setContainer(annotation.id, new LoroMap());
    for (const [key, value] of Object.entries(annotation)) map.set(key, value);
  }

  getAnnotations(): readonly WebpageAnnotation[] {
    const value = this.document.getMap('webpage.annotations').toJSON() as Record<
      string,
      WebpageAnnotation & { readonly isdelete?: boolean }
    >;
    const annotations = Object.values(value).filter((annotation) => !annotation.isdelete);
    // oxlint-disable-next-line unicorn/no-array-sort -- ES2022 lib 不含 Array#toSorted。
    annotations.sort(
      (left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id),
    );
    return annotations;
  }

  updateAnnotation(id: string, { color, note }: WebpageAnnotationChanges): void {
    const annotation = this.getAnnotationMap(id);
    if (color !== undefined) annotation.set('color', color);
    if (note !== undefined) annotation.set('note', note);
    annotation.set('updatedAt', this.clock.now());
  }

  private getAnnotationMap(id: string): LoroMap {
    const annotation = this.document.getMap('webpage.annotations').get(id);
    if (!(annotation instanceof LoroMap)) {
      throw new DomainError('error.annotationNotFound', { annotationId: id }, this.clock.translate);
    }
    return annotation;
  }

  setAnnotationDeleted(id: string, deleted: boolean): void {
    this.getAnnotationMap(id).set('isdelete', deleted);
  }

  getReadingProgress(): ReadingProgress | undefined {
    const map = this.document.getMap('webpage.readingProgress');
    let latest: ReadingProgress | undefined;
    for (const value of map.values()) {
      const parsed = parseReadingProgress(value);
      if (!parsed) continue;
      if (
        !latest ||
        parsed.updatedAt > latest.updatedAt ||
        (parsed.updatedAt === latest.updatedAt && parsed.sourceId > latest.sourceId)
      ) {
        latest = parsed;
      }
    }
    return latest;
  }

  updateReadingProgress(progress: ReadingProgress): boolean {
    const serialized = serializeReadingProgress(progress);
    if (!serialized) return false;
    const map = this.document.getMap('webpage.readingProgress');
    const existingRaw = map.get(progress.sourceId);
    if (existingRaw === serialized) return false;
    const existing = parseReadingProgress(existingRaw);
    if (existing && existing.updatedAt >= progress.updatedAt) return false;
    map.set(progress.sourceId, serialized);
    if (map.size > MAX_READING_PROGRESS_SOURCES) {
      const others: { readonly key: string; readonly updatedAt: number }[] = [];
      for (const [key, value] of map.entries()) {
        if (key === progress.sourceId) continue;
        const parsed = parseReadingProgress(value);
        others.push({ key, updatedAt: parsed?.updatedAt ?? 0 });
      }
      // oxlint-disable-next-line unicorn/no-array-sort -- ES2022 lib 不含 Array#toSorted。
      others.sort((left, right) => right.updatedAt - left.updatedAt);
      for (const stale of others.slice(MAX_READING_PROGRESS_SOURCES - 1)) {
        map.delete(stale.key);
      }
    }
    return true;
  }

  private touch(updatedAt = this.clock.now()): void {
    // 单调递增，设备间时钟偏差时刚修改的网页仍排在前面。
    const map = this.document.getMap('webpage');
    map.set('updatedAt', Math.max(updatedAt, (map.get('updatedAt') as number) + 1));
  }

  /** 已读和收藏缺省为 0，删除标记缺省时省略，避免无关编辑覆盖并发删除。 */
  getSummary(): WebpageCatalogSummary {
    const map = this.document.getMap('webpage');
    const deleted = map.get('isDeleted');
    const asset = this.getSnapshotAsset();
    const importContentId = map.get('importContentId');
    return {
      title: map.get('title') as string,
      url: map.get('url') as string,
      ...(typeof deleted === 'boolean' ? { isDeleted: deleted ? 1 : 0 } : {}),
      isRead: map.get('isRead') === true ? 1 : 0,
      ...(map.get('isOpened') === true ? { isOpened: 1 } : {}),
      isFavorite: map.get('isFavorite') === true ? 1 : 0,
      tags: this.getTags(),
      createdAt: map.get('createdAt') as number,
      importedAt: map.get('importedAt') as number,
      updatedAt: map.get('updatedAt') as number,
      fileType: this.getFileType(),
      size: map.get('size') as number,
      ...(asset ? { snapshotAssetId: asset.id } : {}),
      ...(typeof importContentId === 'string' ? { importContentId } : {}),
    };
  }
}

export const webpageSyncDocuments: SyncDocuments = Object.freeze({
  assets: (doc: LoroDoc) => {
    const asset = new WebpageDocument(doc).getSnapshotAsset();
    return asset ? [asset] : [];
  },
  summary: (doc: LoroDoc) => new WebpageDocument(doc).getSummary(),
  summarySchemaVersion: WEBPAGE_SUMMARY_SCHEMA_VERSION,
});
