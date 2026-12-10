import pMap from 'p-map';
import { localize } from '@/base/locales/nls';
import type { WebpageAnnotationCollection } from '@/core/annotationSort';
import {
  WEBPAGE_SUMMARY_SCHEMA_VERSION,
  WebpageDocument,
  type WebpageInput,
  type WebpageUrlInput,
} from '@/core/documentModels';
import { webpageId, type WebpageId } from '@/core/domainTypes';
import { SmartViewDocument } from '@/core/smartViewModels';
import { readTranslationConfig, writeTranslationConfig } from '@/core/translationConfigModels';
import type { TranslationSettingsUpdate } from '@/base/webpage-translation/translationConfig';
import { snapshotFileName } from '@/core/snapshotFileName';
import {
  MissingAssetChunkError,
  UnsupportedFormatError,
  type AssetRef,
  type CatalogGroup,
  type LocalRecordStore,
  type Namespace,
} from '@hamsterbase-vendor/synapse';
import type {
  LibraryDocuments,
  StoredWebpageInfo,
  StoredSnapshot,
  WebpageEdit,
  ViewEdit,
  DocumentSyncScope,
  ReadWebpageResult,
} from './libraryDocuments';
import { catalogBookmark } from './libraryDocuments';
import { isStorageUnavailable } from './storageUnavailable';

const ITEM_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEAD_FILE_PATTERN = /^[0-9a-f]{64}\.loro$/;
const TARGETED_SUMMARY_REPAIR_LIMIT = 50;
const ASSET_CHUNK_READ_CONCURRENCY = 6;

export interface LocalSummaryRecordSource {
  readonly scope: string;
  readonly records: LocalRecordStore;
}

export class SynapseLibraryDocuments implements LibraryDocuments {
  private groups?: readonly CatalogGroup[];

  constructor(
    protected readonly namespace: Namespace,
    /** 可携带的文件夹需要在返回保存成功前完成本地发布。 */
    private readonly publishToFolder = false,
    private readonly localRecords?: LocalSummaryRecordSource,
  ) {}

  async entries() {
    this.groups = await this.namespace.entries(this.groups);
    return this.groups.flatMap((group) => group.items);
  }

  entry(id: WebpageId) {
    return this.namespace.entry(id);
  }

  protected async document(id: WebpageId) {
    const doc = await this.namespace.getItem(id);
    if (!doc) throw new Error(localize('error.webpageContentMissing', { webpageId: id }));
    return new WebpageDocument(doc);
  }

  importUrl(input: WebpageUrlInput) {
    return this.save(WebpageDocument.createUrl(input));
  }

  async replaceSnapshot(
    id: WebpageId,
    { bytes, format, fileName, mediaType }: StoredSnapshot,
    restore = false,
  ) {
    const doc = await this.document(id);
    if (doc.getFileType() !== 'url') throw new Error(localize('import.alreadySnapshot'));
    const asset = await this.namespace.uploadAsset(bytes, { fileName, mediaType });
    doc.replaceSnapshot(asset, format, bytes.byteLength);
    if (restore) doc.setDeleted(false);
    return this.save(doc);
  }

  async importWebpage(input: WebpageInput, bytes: Uint8Array, fileName: string, mediaType: string) {
    const asset = await this.namespace.uploadAsset(bytes, { fileName, mediaType });
    return this.save(WebpageDocument.create(input, asset));
  }

  private async save(document: WebpageDocument, options?: { readonly touch?: boolean }) {
    const id = document.getId();
    const committed = document.commit(options);
    const summary = document.getSummary();
    await this.namespace.saveItem(id, committed, summary, WEBPAGE_SUMMARY_SCHEMA_VERSION);
    if (this.publishToFolder) await this.sync({ kind: 'item', id });
    return { id, summary };
  }

  async edit(id: WebpageId, change: WebpageEdit) {
    let doc = await this.document(id);
    switch (change.kind) {
      case 'title':
        doc.updateTitle(change.value);
        break;
      case 'url':
        doc.updateUrl(change.value);
        break;
      case 'addTag':
        doc.addTag(change.value);
        break;
      case 'removeTag':
        doc.removeTag(change.value);
        break;
      case 'read':
        doc.updateReadState(change.value);
        break;
      case 'opened':
        if (!doc.markOpened()) return { id: doc.getId(), summary: doc.getSummary() };
        return this.save(doc, { touch: false });
      case 'favorite':
        doc.updateFavorite(change.value);
        break;
      case 'addAnnotation':
        doc.addAnnotation(change.annotation);
        break;
      case 'editAnnotation':
        doc.updateAnnotation(change.id, change.changes);
        break;
      case 'deleteAnnotation':
        doc.setAnnotationDeleted(change.id, change.deleted);
        break;
      case 'readingProgress':
        if (!doc.updateReadingProgress(change.progress)) {
          return { id: doc.getId(), summary: doc.getSummary() };
        }
        return this.save(doc, { touch: false });
      case 'deleted':
        // 对端可能已恢复或删除。离线时只有确实能产生反向变更才用本机副本。
        doc = await this.sync({ kind: 'item', id }).then(
          () => this.document(id),
          (error: unknown) => {
            if (error instanceof UnsupportedFormatError || doc.isDeleted() === change.value)
              throw error;
            return doc;
          },
        );
        doc.setDeleted(change.value);
        break;
      default:
        throw new Error(localize('error.unknownDocumentOperation'));
    }
    return this.save(doc);
  }

  async readWebpageInfo(id: WebpageId): Promise<StoredWebpageInfo> {
    return this.info(await this.document(id));
  }

  async readAllAnnotations(): Promise<readonly WebpageAnnotationCollection[]> {
    const entries = (await this.entries()).filter((entry) => entry.summary.isDeleted !== 1);
    const collections = await pMap(
      entries,
      async (entry): Promise<WebpageAnnotationCollection | undefined> => {
        try {
          const item = await this.namespace.getItem(entry.id);
          if (!item) return undefined;
          const doc = new WebpageDocument(item);
          if (doc.isDeleted()) return undefined;
          const annotations = doc.getAnnotations();
          if (annotations.length === 0) return undefined;
          return { webpageId: webpageId(entry.id), annotations };
        } catch (error) {
          if (!this.publishToFolder && isStorageUnavailable(error)) return undefined;
          throw error;
        }
      },
      { concurrency: 8 },
    );
    return collections.filter((item): item is WebpageAnnotationCollection => item !== undefined);
  }

  private info(doc: WebpageDocument) {
    return {
      id: doc.getId(),
      summary: doc.getSummary(),
      annotations: doc.getAnnotations(),
      readingProgress: doc.getReadingProgress(),
    };
  }

  async localSnapshot(id: WebpageId, asset: string) {
    const item = await this.namespace.getItem(id);
    if (!item) return undefined;
    const doc = new WebpageDocument(item);
    if (!doc.isDeleted() && doc.getSnapshotAsset()?.id === asset) return this.readSnapshot(doc);
  }

  async snapshot(id: WebpageId, allowDeleted: boolean) {
    const doc = await this.document(id);
    if (doc.isDeleted() && !allowDeleted)
      throw new Error(localize('error.webpageContentMissing', { webpageId: id }));
    return this.readSnapshot(doc);
  }

  async readWebpage(id: WebpageId): Promise<ReadWebpageResult> {
    try {
      const item = await this.namespace.getItem(id);
      if (!item) {
        const entry = await this.namespace.entry(id);
        const bookmark = catalogBookmark(entry);
        if (bookmark) return { status: 'ready', ...bookmark };
        if (entry) return { status: 'not-downloaded' };
        throw new Error(localize('error.webpageContentMissing', { webpageId: id }));
      }
      const doc = new WebpageDocument(item);
      return {
        status: 'ready',
        ...this.info(doc),
        snapshot: doc.getFileType() === 'url' ? undefined : await this.readSnapshot(doc),
      };
    } catch (error) {
      if (
        !this.publishToFolder &&
        (isStorageUnavailable(error) || error instanceof MissingAssetChunkError)
      )
        return { status: 'not-downloaded' };
      throw error;
    }
  }

  private async readAssetBytes(asset: AssetRef): Promise<Uint8Array> {
    if (asset.chunks.length <= 1) return this.namespace.readAsset(asset);
    if (!Number.isSafeInteger(asset.byteLength) || asset.byteLength <= 0) {
      return this.namespace.readAsset(asset);
    }
    const plan: { readonly chunk: AssetRef['chunks'][number]; readonly offset: number }[] = [];
    let total = 0;
    for (const chunk of asset.chunks) {
      if (!Number.isSafeInteger(chunk.byteLength) || chunk.byteLength <= 0) {
        return this.namespace.readAsset(asset);
      }
      plan.push({ chunk, offset: total });
      total += chunk.byteLength;
    }
    // 声明总长与分片总长不一致时回退 SDK 原始路径，保持校验语义完全一致。
    if (total !== asset.byteLength) return this.namespace.readAsset(asset);

    // 预分配整块输出缓冲区，每块读取完成立即写入并释放，避免分片与结果双倍占内存。
    const result = new Uint8Array(asset.byteLength);
    await pMap(
      plan,
      async ({ chunk, offset }) => {
        const bytes = await this.namespace.readAssetChunk(chunk);
        result.set(bytes, offset);
      },
      { concurrency: ASSET_CHUNK_READ_CONCURRENCY },
    );
    return result;
  }

  private async readSnapshot(doc: WebpageDocument) {
    const id = doc.getId();
    const asset = doc.getSnapshotAsset();
    const format = doc.getFileType();
    if (format === 'url') throw new Error(localize('import.noSnapshot'));
    if (!asset) throw new Error(localize('error.webpageContentMissing', { webpageId: id }));
    return {
      bytes: await this.readAssetBytes(asset),
      format,
      fileName: snapshotFileName(doc.getSummary().title, asset.fileName, id, format),
      mediaType:
        asset.mediaType ||
        { html: 'text/html', mhtml: 'multipart/related', webarchive: 'application/x-webarchive' }[
          format
        ],
    };
  }

  async fixSummary(id?: WebpageId) {
    const repair = (itemId?: WebpageId) =>
      this.namespace.fixSummary(
        WEBPAGE_SUMMARY_SCHEMA_VERSION,
        (doc) => new WebpageDocument(doc).getSummary(),
        itemId,
      );
    if (id !== undefined || !this.localRecords) return repair(id);
    const { scope, records } = this.localRecords;
    const itemsDir = `${scope}/webpages/items/`;
    const [entries, itemKeys] = await Promise.all([this.entries(), records.readdir(itemsDir)]);
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const localIds: WebpageId[] = [];
    for (const key of itemKeys) {
      if (!key.startsWith(itemsDir) || !key.endsWith('/')) continue;
      const itemId = key.slice(itemsDir.length, -1);
      if (ITEM_ID_PATTERN.test(itemId)) localIds.push(webpageId(itemId));
    }
    const staleIds: WebpageId[] = [];
    await pMap(
      localIds,
      async (itemId) => {
        const headsDir = `${itemsDir}${itemId}/heads/`;
        const headKeys = (await records.readdir(headsDir)).filter(
          (key) => key.startsWith(headsDir) && HEAD_FILE_PATTERN.test(key.slice(headsDir.length)),
        );
        if (headKeys.length === 0) return;
        const current = byId.get(itemId);
        if (
          !current ||
          !current.summaryVersion ||
          (current.summarySchemaVersion ?? 0) < WEBPAGE_SUMMARY_SCHEMA_VERSION
        ) {
          staleIds.push(itemId);
          return;
        }
        // 单一 Head 文件名即版本哈希；与目录摘要版本一致时无需反序列化 Loro 文档。
        const expected = `${headsDir}${current.summaryVersion}.loro`;
        if (headKeys.length !== 1 || headKeys[0] !== expected) {
          staleIds.push(itemId);
        }
      },
      { concurrency: 32 },
    );
    if (staleIds.length > TARGETED_SUMMARY_REPAIR_LIMIT) return repair();
    const failedIds: string[] = [];
    for (const staleId of staleIds) failedIds.push(...(await repair(staleId)));
    return failedIds;
  }
  sync(scope?: DocumentSyncScope) {
    return this.namespace.sync(scope);
  }

  async readTranslationConfig() {
    return readTranslationConfig(await this.namespace.getGlobal());
  }

  async saveTranslationConfig(update: TranslationSettingsUpdate) {
    const doc = await this.namespace.getGlobal();
    const config = writeTranslationConfig(doc, update);
    if (doc.getPendingTxnLength()) {
      doc.commit();
      await this.namespace.saveGlobal(doc);
      if (this.publishToFolder) await this.sync({ kind: 'global' });
    }
    return config;
  }

  async views() {
    const model = new SmartViewDocument(await this.namespace.getGlobal());
    return { views: model.views(), builtinSorts: model.builtinSorts() };
  }

  async editView(edit: ViewEdit) {
    const doc = await this.namespace.getGlobal();
    const model = new SmartViewDocument(doc);
    let created: string | undefined;
    switch (edit.kind) {
      case 'create':
        created = model.create(edit.input);
        break;
      case 'update':
        model.update(edit.id, edit.patch);
        break;
      case 'delete':
        model.delete(edit.id);
        break;
      case 'move':
        model.move(edit.id, edit.index);
        break;
      case 'sort':
        model.setSort(edit.scope, edit.change);
        break;
      default:
        throw new Error(localize('error.unknownDocumentOperation'));
    }
    const changed = doc.getPendingTxnLength() > 0;
    if (changed) {
      doc.commit();
      await this.namespace.saveGlobal(doc);
      if (this.publishToFolder) await this.sync({ kind: 'global' });
    }
    return { data: { views: model.views(), builtinSorts: model.builtinSorts() }, created, changed };
  }
}
