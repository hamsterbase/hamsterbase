import type { LoroDoc } from 'loro-crdt';
import pMap from 'p-map';
import { parseItemSummary } from '../internal/schemas.js';
import {
  copyAssets,
  mergedDocument,
  projectAssets,
  SummaryError,
  summaryProjection,
} from './projection.js';
import type {
  AssetRef,
  CatalogEntry,
  ItemSummary,
  LocalRecordStore,
  Namespace,
  PublishedItem,
} from '../index.js';

/** 业务定义 Item 所需的 Asset 和 Catalog 摘要。 */
export interface SyncDocuments {
  assets(document: LoroDoc): readonly AssetRef[];
  summary(document: LoroDoc): ItemSummary;
  readonly summarySchemaVersion: number;
}

export { SummaryError } from './projection.js';

/** 读取不存在的 Loro 容器也会改变导出的快照，不能直接在待保存正文上执行投影。 */
export function projectSummary(schema: SyncDocuments, id: string, doc: LoroDoc) {
  const input = doc.fork();
  try {
    const result = schema.summary(input);
    if (input.getPendingTxnLength() || input.version().compare(doc.version()) !== 0)
      throw new Error('Summary projection modified the document');
    return parseItemSummary(result);
  } catch (cause) {
    throw new SummaryError([id], { cause });
  }
}

export class ItemUnavailableError extends Error {
  constructor(readonly id: string) {
    super(`Item not published: ${id}`);
    this.name = 'ItemUnavailableError';
  }
}

async function publishItem(
  id: string,
  source: Namespace,
  target: Namespace,
  document: LoroDoc,
  known: readonly AssetRef[],
  documents: SyncDocuments,
): Promise<PublishedItem> {
  await copyAssets(source, target, projectAssets(documents, id, document), known);
  await target.saveItem(
    id,
    document,
    projectSummary(documents, id, document),
    documents.summarySchemaVersion,
  );
  const published = await target.syncItem(id);
  if (!published) throw new ItemUnavailableError(id);
  return published;
}

type CatalogRevision = Pick<CatalogEntry, 'summaryVersion' | 'summarySchemaVersion' | 'counter'>;

interface ItemProgress {
  generation?: string;
  itemVersion: string;
  /** 字段相同的投影不改目录版本，单独记录两侧实际完成的校验。 */
  checkedSchemaVersion?: number;
  folder: CatalogRevision;
  cloud: CatalogRevision;
}

function revision({
  summaryVersion,
  summarySchemaVersion,
  counter,
}: CatalogEntry): CatalogRevision {
  return { summaryVersion, summarySchemaVersion, counter };
}

function matches(saved: CatalogRevision | undefined, entry: CatalogEntry) {
  return (
    saved?.counter === entry.counter &&
    saved.summaryVersion === entry.summaryVersion &&
    saved.summarySchemaVersion === entry.summarySchemaVersion
  );
}

function readProgress(bytes: Uint8Array | undefined): ItemProgress | undefined {
  if (!bytes) return;
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof value?.itemVersion === 'string') return value;
  } catch {
    // 设备工作记录损坏时，重新核对两个存储端。
  }
}

function isConfirmed(
  saved: ItemProgress | undefined,
  generation: string | undefined,
  folder: CatalogEntry,
  cloud: CatalogEntry,
  summarySchemaVersion: number,
) {
  if (!saved || saved.generation !== generation) return false;
  const checked =
    saved.checkedSchemaVersion ??
    Math.min(folder.summarySchemaVersion ?? 0, cloud.summarySchemaVersion ?? 0);
  return (
    Number.isSafeInteger(checked) &&
    checked >= summarySchemaVersion &&
    matches(saved.folder, folder) &&
    matches(saved.cloud, cloud)
  );
}

async function stillCurrent(namespace: Namespace, entry: CatalogEntry, published: PublishedItem) {
  if (entry.summaryVersion === published.versionHash) return true;
  // 并发合并后，摘要内容不变时 Synapse 允许保留旧来源标记。用已加载的 Item 判断。
  const current = await namespace.getItem(entry.id);
  return current?.version().compare(published.document.version()) === 0;
}

/** 两个 namespace 都由宿主持有。每个方法执行一次请求，失败由宿主决定何时重试。 */
export class SynapseSync {
  private async repair(id: string) {
    const project = summaryProjection(this.documents);
    const failures = await Promise.all(
      [this.folder, this.cloud].map((ns) =>
        ns.fixSummary(this.documents.summarySchemaVersion, project, id),
      ),
    );
    if (failures.some((ids) => ids.length > 0)) throw new SummaryError([id]);
  }

  constructor(
    private readonly folder: Namespace,
    private readonly cloud: Namespace,
    private readonly documents: SyncDocuments,
    private readonly progress: Pick<LocalRecordStore, 'get' | 'put'>,
    private readonly generation: () => string | undefined = () => undefined,
  ) {}

  async item(id: string): Promise<void> {
    const { folder, cloud, documents } = this;
    const generation = this.generation();
    const [local, cached] = await Promise.all([folder.syncItem(id), cloud.getLocalItem(id)]);
    // 标记重建后，缓存的正文仍可用于合并，但不能证明云端存在旧附件。
    const recheck =
      generation !== undefined &&
      local !== null &&
      readProgress(await this.progress.get(id))?.generation !== generation;
    let checked: readonly AssetRef[] | undefined;
    if (recheck && cached) {
      checked = projectAssets(documents, id, mergedDocument(local.document, cached));
      await copyAssets(folder, cloud, checked);
    }
    let published: PublishedItem | null;
    if (local && cached && local.document.version().compare(cached.version()) === 1) {
      // 本机已包含上次见到的云端版本。发布时 syncItem 仍会列举、校验并合并远端新 Head。
      published = await publishItem(
        id,
        folder,
        cloud,
        local.document,
        checked ?? projectAssets(documents, id, cached),
        documents,
      );
    } else {
      published = await cloud.syncItem(id);
      if (local) {
        const merged = mergedDocument(local.document, published?.document);
        if (recheck && !checked) {
          checked = projectAssets(documents, id, merged);
          await copyAssets(folder, cloud, checked);
        }
        const order = published && local.document.version().compare(published.document.version());
        if (order !== 0 && order !== -1)
          published = await publishItem(
            id,
            folder,
            cloud,
            merged,
            checked ?? (published ? projectAssets(documents, id, published.document) : []),
            documents,
          );
      }
    }
    if (!published) throw new ItemUnavailableError(id);
    let delivered = local;
    if (published.versionHash !== local?.versionHash) {
      delivered = await publishItem(
        id,
        cloud,
        folder,
        published.document,
        local ? projectAssets(documents, id, local.document) : [],
        documents,
      );
    }
    await this.repair(id);
    // 只能确认实际发布的两个 Head。较晚的本地保存仍需下一轮传输。
    const [folderEntry, cloudEntry] = await Promise.all([folder.entry(id), cloud.entry(id)]);
    if (
      delivered?.versionHash === published.versionHash &&
      folderEntry &&
      cloudEntry &&
      delivered.counter === folderEntry.counter &&
      published.counter === cloudEntry.counter
    ) {
      const [folderCurrent, cloudCurrent] = await Promise.all([
        stillCurrent(folder, folderEntry, delivered),
        stillCurrent(cloud, cloudEntry, published),
      ]);
      if (folderCurrent && cloudCurrent && this.generation() === generation) {
        const saved: ItemProgress = {
          generation,
          itemVersion: published.versionHash,
          checkedSchemaVersion: documents.summarySchemaVersion,
          folder: revision(folderEntry),
          cloud: revision(cloudEntry),
        };
        await this.progress.put(id, new TextEncoder().encode(JSON.stringify(saved)));
      }
    }
  }

  async global(): Promise<void> {
    const scope = { kind: 'global' } as const;
    await this.folder.sync(scope);
    const [draft, previous] = await Promise.all([this.folder.getGlobal(), this.cloud.getGlobal()]);
    const order = draft.version().compare(previous.version());
    if (order === 1 || order === undefined) await this.cloud.saveGlobal(draft);
    await this.cloud.sync(scope);
    const merged = await this.cloud.getGlobal();
    if (merged.version().compare(draft.version()) !== 0) {
      await this.folder.saveGlobal(merged);
      await this.folder.sync(scope);
    }
  }

  /** iCloud 或按需恢复时，Item 和正文可能分别到达。仅补齐此版本所缺的块。 */
  async downloadAssets(document: LoroDoc): Promise<void> {
    await copyAssets(this.cloud, this.folder, projectAssets(this.documents, undefined, document));
  }

  private async matchesProgress(
    generation: string | undefined,
    folder: CatalogEntry | undefined,
    cloud: CatalogEntry | undefined,
  ) {
    if (!folder || !cloud) return false;
    // 进度是可重建的缓存。扫描时把读失败的条目列为待核对，实际传输仍会报告存储错误。
    const saved = readProgress(await this.progress.get(folder.id).catch(() => undefined));
    return isConfirmed(saved, generation, folder, cloud, this.documents.summarySchemaVersion);
  }

  /** 并发传输结束后，仅用两侧当前目录和进度判断它是否覆盖了这次扫描。 */
  async isItemConfirmed(id: string) {
    const [folder, cloud] = await Promise.all([this.folder.entry(id), this.cloud.entry(id)]);
    return this.matchesProgress(this.generation(), folder, cloud);
  }

  async overview(downloadAll: boolean) {
    const generation = this.generation();
    const [localGroups, remoteGroups] = await Promise.all([
      this.folder.entries(),
      this.cloud.entries(),
    ]);
    const local = new Map(
      localGroups.flatMap((group) => group.items.map((entry) => [entry.id, entry] as const)),
    );
    const remote = new Map(
      remoteGroups.flatMap((group) => group.items.map((entry) => [entry.id, entry] as const)),
    );
    const ids = new Set(local.keys());
    if (downloadAll) for (const id of remote.keys()) ids.add(id);
    const pending = await pMap(
      ids,
      async (id) => {
        const folderEntry = local.get(id);
        if (await this.matchesProgress(generation, folderEntry, remote.get(id))) return undefined;
        return { id, remoteOnly: !folderEntry };
      },
      { concurrency: 10 },
    );
    return { remote: [...remote.values()], pending: pending.filter((item) => item !== undefined) };
  }

  async discover(downloadAll: boolean) {
    await Promise.all([this.folder.sync(), this.cloud.sync()]);
    return this.overview(downloadAll);
  }
}
