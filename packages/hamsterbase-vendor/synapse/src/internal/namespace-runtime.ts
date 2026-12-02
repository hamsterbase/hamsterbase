import type { LoroDoc } from 'loro-crdt';

import type {
  AssetMeta,
  AssetProgress,
  AssetRef,
} from '../assets.js';
import type {
  CatalogGroup,
  ItemSummary,
  Namespace,
  NamespaceSyncScope,
} from '../namespace.js';
import type { ItemId } from '../shared.js';
import type { Logger } from '../shared.js';

import { encodedVersion, forkCommittedDocument, sameVersion, versionHashOf } from './loro-docs.js';
import type { CatalogDocument } from './models/catalog.js';
import { LocalRepository } from './repositories/local.js';
import { RemoteRepository } from './repositories/remote.js';
import {
  assertItemId,
  parseItemSummary,
  parseNamespaceSyncScope,
} from './schemas.js';
import { SyncEngine } from './sync-engine.js';

function assertSummarySchemaVersion(version: number): void {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new Error('summarySchemaVersion must be a positive safe integer');
  }
}

export class NamespaceRuntime implements Namespace {
  private readonly repository: LocalRepository;
  private readonly engine: SyncEngine;

  constructor(
    namespace: string,
    localRepository: LocalRepository,
    private readonly remoteRepository: RemoteRepository,
    logger: Logger | undefined,
  ) {
    this.repository = localRepository;
    this.engine = new SyncEngine(
      namespace,
      localRepository,
      remoteRepository,
      logger,
    );
  }

  // ------------------------------------------------------------ public API

  getGlobal(): Promise<LoroDoc> {
    return this.repository.loadLocalGlobal();
  }

  async saveGlobal(document: LoroDoc): Promise<void> {
    const owned = forkCommittedDocument(document);
    await this.repository.persistGlobalHead(owned);
  }

  async entry(id: ItemId) {
    assertItemId(id);
    return (await this.repository.loadLocalCatalog(id.slice(0, 2))).entry(id);
  }

  entries(
    previous?: readonly CatalogGroup[],
  ): Promise<readonly CatalogGroup[]> {
    return this.repository.catalogGroups(previous);
  }

  uploadAsset(
    bytes: Uint8Array,
    meta?: AssetMeta,
    options?: {
      readonly onProgress?: (progress: AssetProgress) => void;
    },
  ): Promise<AssetRef> {
    return this.remoteRepository.uploadAsset(bytes, meta, options);
  }

  readAsset(ref: AssetRef): Promise<Uint8Array> {
    return this.remoteRepository.readAsset(ref);
  }

  readAssetChunk(chunk: AssetRef['chunks'][number]) {
    return this.remoteRepository.readAssetChunk(chunk);
  }

  copyAssetFrom(source: Namespace, ref: AssetRef) {
    return this.remoteRepository.copyAsset(ref, (chunk) => source.readAssetChunk(chunk));
  }

  syncItem(id: ItemId) {
    assertItemId(id);
    return this.engine.syncItem(id);
  }

  async sync(scope?: NamespaceSyncScope): Promise<void> {
    await this.engine.request(
      scope === undefined ? undefined : parseNamespaceSyncScope(scope),
    );
  }

  async fixSummary(
    summarySchemaVersion: number,
    projectSummary: (document: LoroDoc) => ItemSummary | Promise<ItemSummary>,
    id?: ItemId,
  ): Promise<readonly ItemId[]> {
    assertSummarySchemaVersion(summarySchemaVersion);
    if (id !== undefined) assertItemId(id);
    const ids = id === undefined ? await this.repository.listItemIds() : [id];
    const catalogs = new Map<string, CatalogDocument>();
    const changed = new Set<string>();
    const failedIds: ItemId[] = [];
    for (const itemId of ids) {
      const document = await this.repository.loadLocalItem(itemId);
      if (document === undefined) continue;
      const prefix = itemId.slice(0, 2);
      let catalog = catalogs.get(prefix);
      if (catalog === undefined) {
        catalog = await this.repository.loadLocalCatalog(prefix);
        catalogs.set(prefix, catalog);
      }
      const current = catalog.entry(itemId);
      const version = await versionHashOf(encodedVersion(document));
      if (current?.summaryVersion === version
        && (current.summarySchemaVersion ?? 0) >= summarySchemaVersion) continue;

      let summary: ItemSummary;
      try {
        const input = forkCommittedDocument(document);
        summary = parseItemSummary(await projectSummary(input));
        if (input.getUncommittedOpsAsJson() !== undefined
          || !sameVersion(encodedVersion(input), encodedVersion(document))) {
          throw new Error('projectSummary must not modify the document');
        }
      } catch {
        // 业务格式不兼容只隔离当前 Item，保留原摘要且不标记为已修复。
        failedIds.push(itemId);
        continue;
      }
      if (current !== undefined && Object.entries(summary).every(([key, value]) =>
        JSON.stringify(current.summary[key]) === JSON.stringify(value)
      )) continue;

      catalog.setSummary(itemId, summary, version, summarySchemaVersion);
      changed.add(prefix);
    }
    for (const prefix of changed) {
      await this.repository.persistCatalogHead(prefix, catalogs.get(prefix)!.doc);
    }
    if (changed.size > 0) {
      if (id === undefined) await this.sync();
      else await this.engine.syncCatalog(id.slice(0, 2));
    }
    return failedIds;
  }

  /**
   * 优先只读本地；本地没有可读 Head 时才执行该 Item 的定向同步。
   */
  private async loadItemWithFallback(id: ItemId): Promise<LoroDoc | undefined> {
    const local = await this.repository.loadLocalItem(id);
    if (local !== undefined) {
      return local;
    }

    await this.engine.request({ kind: 'item', id });
    return this.repository.loadLocalItem(id);
  }

  async getItem(id: ItemId): Promise<LoroDoc | null> {
    assertItemId(id);
    return (await this.loadItemWithFallback(id)) ?? null;
  }

  async saveItem(
    id: ItemId,
    document: LoroDoc,
    summary: ItemSummary,
    summarySchemaVersion = 1,
  ): Promise<void> {
    assertItemId(id);
    assertSummarySchemaVersion(summarySchemaVersion);
    const ownedSummary = parseItemSummary(summary);
    const ownedDocument = forkCommittedDocument(document);
    const prefix = id.slice(0, 2);
    // Catalog 读取不依赖新的 Item Head；只把两次独立 I/O 的等待重叠起来，
    // Catalog 写入仍严格发生在 Item Head 成功持久化之后。
    const [catalog, , itemVersion] = await Promise.all([
      this.repository.loadLocalCatalog(prefix),
      this.repository.persistItemHead(id, ownedDocument),
      versionHashOf(encodedVersion(ownedDocument)),
    ]);
    // 字段值及来源版本都相同时不产生新的 Catalog Head。
    if (catalog.setSummary(id, ownedSummary, itemVersion, summarySchemaVersion)) {
      await this.repository.persistCatalogHead(prefix, catalog.doc);
    }
  }
}
