import type { LoroDoc } from 'loro-crdt';
import pMap from 'p-map';
import type {
  AssetRef,
  CatalogEntry,
  ItemSummary,
  LocalRecordStore,
  Namespace,
  PublishedItem,
} from '../../synapse/src/index.js';

/** 业务定义 Item 所需的 Asset 和 Catalog 摘要。 */
export interface SyncDocuments {
  assets(document: LoroDoc): readonly AssetRef[];
  summary(document: LoroDoc): ItemSummary;
  readonly summarySchemaVersion: number;
}

export class ItemUnavailableError extends Error {
  constructor(readonly id: string) {
    super(`Item not published: ${id}`);
    this.name = 'ItemUnavailableError';
  }
}

function sameAsset(source: AssetRef, target: AssetRef) {
  return (
    source.id === target.id &&
    source.byteLength === target.byteLength &&
    source.chunks.length === target.chunks.length &&
    source.chunks.every((chunk, index) => {
      const existing = target.chunks[index];
      return (
        existing?.id === chunk.id &&
        existing.encoding === chunk.encoding &&
        existing.byteLength === chunk.byteLength
      );
    })
  );
}

async function publishItem(
  id: string,
  source: Namespace,
  target: Namespace,
  document: LoroDoc,
  previous: PublishedItem | null,
  documents: SyncDocuments,
): Promise<PublishedItem> {
  const known = previous ? documents.assets(previous.document) : [];
  for (const asset of documents.assets(document)) {
    if (!known.some((ref) => sameAsset(ref, asset))) await target.copyAssetFrom(source, asset);
  }
  await target.saveItem(id, document, documents.summary(document), documents.summarySchemaVersion);
  const published = await target.syncItem(id);
  if (!published) throw new ItemUnavailableError(id);
  return published;
}

type CatalogRevision = Pick<CatalogEntry, 'summaryVersion' | 'summarySchemaVersion' | 'counter'>;

interface ItemProgress {
  itemVersion: string;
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

function isConfirmed(bytes: Uint8Array, folder: CatalogEntry, cloud: CatalogEntry) {
  try {
    const saved: ItemProgress = JSON.parse(new TextDecoder().decode(bytes));
    return (
      typeof saved.itemVersion === 'string' &&
      matches(saved.folder, folder) &&
      matches(saved.cloud, cloud)
    );
  } catch {
    // 设备工作记录可以丢失或损坏，下次传输会根据两个存储端重建。
    return false;
  }
}

async function stillCurrent(namespace: Namespace, entry: CatalogEntry, published: PublishedItem) {
  if (entry.summaryVersion === published.versionHash) return true;
  // 并发合并后，摘要内容不变时 Synapse 允许保留旧来源标记。用已加载的 Item 判断。
  const current = await namespace.getItem(entry.id);
  return current?.version().compare(published.document.version()) === 0;
}

/** 两个 namespace 都由宿主持有。每个方法执行一次请求，失败由宿主决定何时重试。 */
export class SynapseSync {
  constructor(
    private readonly folder: Namespace,
    private readonly cloud: Namespace,
    private readonly documents: SyncDocuments,
    private readonly progress: Pick<LocalRecordStore, 'get' | 'put'>,
  ) {}

  async item(id: string): Promise<void> {
    const { folder, cloud, documents } = this;
    const [local, remote] = await Promise.all([folder.syncItem(id), cloud.syncItem(id)]);
    if (!local && !remote) throw new ItemUnavailableError(id);
    const order =
      local && remote ? local.document.version().compare(remote.document.version()) : undefined;
    let published = remote;
    if (local && order !== 0 && order !== -1) {
      published = await publishItem(id, folder, cloud, local.document, remote, documents);
    }
    if (!published) throw new ItemUnavailableError(id);
    let delivered = local;
    if (published.versionHash !== local?.versionHash) {
      delivered = await publishItem(id, cloud, folder, published.document, local, documents);
    }
    await Promise.all(
      [folder, cloud].map((ns) =>
        ns.fixSummary(documents.summarySchemaVersion, documents.summary, id),
      ),
    );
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
      if (folderCurrent && cloudCurrent) {
        const saved: ItemProgress = {
          itemVersion: published.versionHash,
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
    for (const ref of this.documents.assets(document))
      await this.folder.copyAssetFrom(this.cloud, ref);
  }

  async overview(downloadAll: boolean) {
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
        const cloudEntry = remote.get(id);
        if (folderEntry && cloudEntry) {
          const saved = await this.progress.get(id);
          if (saved && isConfirmed(saved, folderEntry, cloudEntry)) return undefined;
        }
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
