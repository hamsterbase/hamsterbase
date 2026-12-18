import pMap from 'p-map';
import type { LoroDoc } from 'loro-crdt';
import type { Namespace, VerifyUploadOptions } from '../namespace.js';
import { CorruptAssetChunkError, MissingAssetChunkError } from '../shared.js';
import { CatalogDocument } from './models/catalog.js';
import type { HeadCandidate } from './repositories/index.js';
import type { LocalRepository } from './repositories/local.js';
import type { RemoteRepository } from './repositories/remote.js';
import { assertItemId } from './schemas.js';

function contains(published: LoroDoc, local: LoroDoc) {
  const order = published.version().compare(local.version());
  return order === 0 || order === 1;
}

function assertContains(published: LoroDoc, local: LoroDoc, name: string) {
  if (!contains(published, local)) throw new Error('Unpublished changes: ' + name);
}

/** 共享的本机缓存和文件夹都可能被其他实例写入。版本由不可变的 Head 文件名标识。 */
async function captureHeads(
  repository: LocalRepository | RemoteRepository,
  namespace: string,
  concurrency: number,
) {
  const ids =
    'listItemIds' in repository
      ? await repository.listItemIds()
      : await repository.listItemDirectories();
  const items = new Map(
    await pMap(
      ids,
      async (itemId) => {
        const heads = await repository.listHeads({ kind: 'item', namespace, itemId });
        return [itemId, heads] as const;
      },
      { concurrency },
    ),
  );
  const global = await repository.listHeads({ kind: 'global', namespace });
  const catalog = await repository.listCatalogHeadGroups();
  const keys = (heads: HeadCandidate[]) => heads.map((head) => head.key);
  const version = [
    ...keys(global),
    ...Array.from(catalog.values()).flatMap(keys),
    ...Array.from(items.values()).flatMap(keys),
  ]
    .sort()
    .join('\n');
  return { version, global, items, catalog };
}

/** 删除本机副本前的独立核对。不能用同步 Ack、文件名、HTTP 缓存或本机合并结果证明远端可读。 */
export async function verifyUpload(
  namespace: string,
  local: LocalRepository,
  remote: RemoteRepository,
  {
    assets,
    concurrency = 3,
    deferSourceCheck,
    onAssetFailure,
    onItemFailure,
  }: Omit<VerifyUploadOptions, 'source'>,
  source?: {
    namespace: string;
    local: LocalRepository;
    disk: RemoteRepository;
    refresh: Namespace['syncItem'];
  },
) {
  const capture = async () => {
    const [cache, original, folder] = await Promise.all([
      captureHeads(local, namespace, concurrency),
      source && captureHeads(source.local, source.namespace, concurrency),
      source && captureHeads(source.disk, source.namespace, concurrency),
    ]);
    return { cache, original, folder };
  };
  const before = await capture();
  const current = async () => {
    const after = await capture();
    return (
      before.cache.version === after.cache.version &&
      before.original?.version === after.original?.version &&
      before.folder?.version === after.folder?.version
    );
  };
  const global = await remote.readPublished({ kind: 'global', namespace });
  assertContains(global, await local.loadLocalGlobal(), 'global');

  // 清单包含全库的冷条目。本机真正持有的副本只有已物化正文与文件夹中的原件。
  const { folder } = before;
  const ids = new Set([
    ...before.cache.items.keys(),
    ...(before.original?.items.keys() ?? []),
    ...(folder?.items.keys() ?? []),
  ]);
  const originals = new Set<string>();
  if (source && folder) {
    assertContains(global, await source.local.loadLocalGlobal(), 'global');
    const original = await source.disk.readPublished(
      { kind: 'global', namespace: source.namespace },
      folder.global,
    );
    assertContains(global, original, 'global');
    // 外部目录可能先于正文到达，且早于本次核对的第一轮版本采样。
    await pMap(
      folder.catalog,
      async ([prefix, heads]) => {
        const disk = await source.disk.readPublished(
          { kind: 'catalog', namespace: source.namespace, prefix },
          heads,
        );
        assertContains((await source.local.loadLocalCatalog(prefix)).doc, disk, 'catalog');
      },
      { concurrency },
    );
    for (const group of await source.local.catalogGroups()) {
      for (const { id } of group.items) {
        originals.add(id);
        ids.add(id);
      }
    }
  }

  const available = new Set<string>();
  const prefixes = new Set([...ids].map((id) => id.slice(0, 2)));
  for (const prefix of prefixes) {
    const doc = await remote.readPublished({ kind: 'catalog', namespace, prefix });
    const current = await local.loadLocalCatalog(prefix);
    assertContains(doc, current.doc, prefix);
    const catalog = new CatalogDocument(doc);
    for (const { id } of current.entries()) {
      if ((catalog.counter(id) ?? 0) > 0) available.add(id);
    }
  }

  await pMap(
    ids,
    async (id) => {
      assertItemId(id);
      const cached = await local.loadLocalItem(id);
      const original = await source?.local.loadLocalItem(id);
      const disk = await source?.disk.readPublished(
        { kind: 'item', namespace: source.namespace, itemId: id },
        folder?.items.get(id) ?? [],
      );
      const onDisk = disk?.frontiers().length ? disk : undefined;
      if (source && onDisk && (!original || !contains(original, onDisk))) {
        // 让下一轮扫描能看到早于目录到达的新版本。本次仍须核对原始 Head，不能用刷新结果放行。
        await source.refresh(id);
      }
      if (!original && !onDisk && originals.has(id)) {
        throw new Error('Missing local item: ' + id);
      }
      if (!cached && !original && !onDisk && !available.has(id)) {
        if (!(await local.listLocalItemHeads(id)).length) return;
      }
      if (!available.has(id)) throw new Error('Unpublished catalog entry: ' + id);
      const published = await remote.readPublished({ kind: 'item', namespace, itemId: id });
      const missing = !published.frontiers().length;
      if (missing || [cached, original, onDisk].some((doc) => doc && !contains(published, doc))) {
        // 正文被移除时目录计数可能没变。作废持久确认，重开后全量扫描也能选中该条目。
        const error = new Error((missing ? 'Unpublished item: ' : 'Unpublished changes: ') + id);
        await local.deleteItemSyncAck(id);
        await onItemFailure?.(id, error);
        throw error;
      }
      try {
        for (const asset of assets(published, id)) await remote.verifyAsset(asset);
      } catch (error) {
        if (error instanceof MissingAssetChunkError || error instanceof CorruptAssetChunkError)
          await onAssetFailure?.(id);
        throw error;
      }
    },
    { concurrency, stopOnError: false },
  ).catch((error: unknown) => {
    if (!(error instanceof AggregateError) || !error.errors.length) throw error;
    if (error.errors.length === 1) throw error.errors[0];
    throw new AggregateError(error.errors, String(error.errors[0]));
  });
  if (deferSourceCheck) deferSourceCheck(current);
  else if (!(await current())) throw new Error('Source changed during upload verification');
}
