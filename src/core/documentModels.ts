import { localize } from '@/base/locales/nls';
import { randomUuid } from '@/base/utils/randomUuid';
import type { WebpageAnnotationColor } from '@/base/webpage-annotations/webpageAnnotations.ts';
import {
  parseReadingProgress,
  serializeReadingProgress,
  type ReadingProgress,
} from '@/base/webpage-reader/readingProgress';
import type { AssetRef } from '@hamsterbase-vendor/synapse';
import { LoroDoc, LoroMap } from 'loro-crdt';
import { parseHttpUrl } from './webpageUrl';
import { webpageId, type WebpageId } from './domainTypes';

export type { AssetRef } from '@hamsterbase-vendor/synapse';
export type {
  ReadingProgress,
  ReadingProgressAnchor,
  ReadingProgressMode,
} from '@/base/webpage-reader/readingProgress';

const MAX_READING_PROGRESS_SOURCES = 8;

export type WebpageSnapshotFormat = 'html' | 'mhtml' | 'webarchive';
export type WebpageFileType = WebpageSnapshotFormat | 'url';

/** 仅当旧 Item 的摘要投影需要变更时递增，缺省时省略的新字段沿用原版本。 */
export const WEBPAGE_SUMMARY_SCHEMA_VERSION = 1;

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
  /** Synapse ItemSummary 不接受 boolean，Catalog 内以 0/1 投影。 */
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
  /** 快照 Asset 的内容哈希；导入去重直接读摘要，不加载 Item。 */
  readonly snapshotAssetId?: string;
  /** 旧版导入的纯书签来源内容哈希（缺省时省略），避免按 URL 去重误合并同链接条目。 */
  readonly importContentId?: string;
};

/** Webpage Item 的业务内容；原始快照通过 WebpageDocument.snapshotAsset 关联。 */
export interface WebpageContent {
  readonly title: string;
  readonly url: string;
  readonly isRead: boolean;
  /** 用户打开过，或已标为已读。 */
  readonly isOpened: boolean;
  readonly isFavorite: boolean;
  readonly tags: readonly string[];
  readonly createdAt: number;
  readonly importedAt: number;
  readonly updatedAt: number;
  readonly fileType: WebpageFileType;
  readonly size: number;
}

/** 新建网页的输入；导入时间由创建时生成，已读、收藏默认 false，标签默认为空，均不写入文档。 */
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

/**
 * 网页批注使用文本引用定位，不依赖容易随快照处理变化的 DOM 路径。
 * before / after 保存选中文本两侧的短上下文，text 保存选中文本本身。
 */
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

export class WebpageDocument {
  constructor(private readonly document: LoroDoc) {}

  static create(
    input: WebpageInput,
    snapshotAsset: AssetRef,
    importedAt = Date.now(),
  ): WebpageDocument {
    return WebpageDocument.createItem(input, snapshotAsset, importedAt);
  }

  static createUrl(input: WebpageUrlInput, now = Date.now()): WebpageDocument {
    return WebpageDocument.createItem(
      { ...input, createdAt: input.createdAt ?? now, fileType: 'url', size: 0 },
      undefined,
      now,
    );
  }

  private static createItem(
    input: Omit<WebpageInput, 'fileType'> & {
      fileType: WebpageFileType;
      readonly importContentId?: string;
    },
    snapshotAsset: AssetRef | undefined,
    importedAt: number,
  ) {
    const document = new LoroDoc();
    document.getMap('synapse').set('itemId', randomUuid());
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
    return new WebpageDocument(document);
  }

  /** 有未提交的改动时默认推进 updatedAt，再提交；阅读进度等辅助写入可显式跳过 touch。 */
  commit(options?: { readonly touch?: boolean }): LoroDoc {
    if (this.document.getPendingTxnLength() > 0 && options?.touch !== false) this.touch();
    this.document.commit();
    return this.document;
  }

  getId(): WebpageId {
    return webpageId(this.document.getMap('synapse').get('itemId') as string);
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
    if (this.getFileType() === 'url' && !parseHttpUrl(url))
      throw new Error(localize('import.invalidUrl'));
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

  /**
   * 标签保存在独立的 Loro List 中，按添加顺序排列，不同设备并发增删会合并。
   * 并发添加同一标签会留下重复项：读取时去重，删除时一并清理。
   */
  private getTags(): readonly string[] {
    return [...new Set(this.document.getList('webpage.tags').toArray() as string[])];
  }

  /** 只增加这一个标签，不触碰其他设备合并进来的标签。 */
  addTag(tag: string): void {
    const list = this.document.getList('webpage.tags');
    if (!(list.toArray() as string[]).includes(tag)) list.push(tag);
  }

  /** 只删除这一个标签（含并发添加留下的重复项）。 */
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
    annotations.sort(
      (left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id),
    );
    return annotations;
  }

  updateAnnotation(id: string, { color, note }: WebpageAnnotationChanges): void {
    const annotation = this.getAnnotationMap(id);
    if (color !== undefined) annotation.set('color', color);
    if (note !== undefined) annotation.set('note', note);
    annotation.set('updatedAt', Date.now());
  }

  private getAnnotationMap(id: string): LoroMap {
    const annotation = this.document.getMap('webpage.annotations').get(id);
    if (!(annotation instanceof LoroMap)) {
      throw new Error(localize('error.annotationNotFound', { annotationId: id }));
    }
    return annotation;
  }

  /** 旧批注缺省为可见；删除和撤销只修改标记，以保留并发的备注和颜色编辑。 */
  setAnnotationDeleted(id: string, deleted: boolean): void {
    this.getAnnotationMap(id).set('isdelete', deleted);
  }

  /**
   * 读取最新的跨端阅读书签：按匿名客户端键分别保存原子快照，合并后取写入时间最新者，
   * 避免离线并发写入同一键时按 CRDT peer 顺序覆盖或拼装跨版本字段。
   */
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

  /** 写入当前客户端的最新阅读书签，同来源拒绝旧时间戳倒退，并严格保留最新 8 个来源；不修改网页 updatedAt。 */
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
      others.sort((left, right) => right.updatedAt - left.updatedAt);
      for (const stale of others.slice(MAX_READING_PROGRESS_SOURCES - 1)) {
        map.delete(stale.key);
      }
    }
    return true;
  }

  private touch(updatedAt = Date.now()): void {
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
