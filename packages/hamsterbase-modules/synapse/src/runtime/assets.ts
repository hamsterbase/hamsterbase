import type { CacheBudget } from './cache.js';
import { isStorageUnavailableError } from './errors.js';
import { assertItemId } from '../internal/schemas.js';
import { RemoteKeys } from '../internal/storage-keys/remote.js';
import {
  openLibrary,
  CorruptAssetChunkError,
  MissingAssetChunkError,
  type AssetRef,
  type LocalBackend,
  type ObjectStorage,
  type Namespace,
} from '../index.js';

/** 重导原件未必包含旧封面等衍生文件。替换引用前先尝试从另一份副本按内容地址补回。 */
async function verifyWithBackup(
  target: Namespace,
  ref: AssetRef,
  originals: true | ReadonlyMap<string, Uint8Array>,
  backup?: Namespace,
  existingOnly = false,
) {
  const bytes = originals === true ? undefined : originals.get(ref.id);
  try {
    return await target.verifyAsset(ref, bytes, existingOnly);
  } catch (error) {
    if (
      originals === true ||
      bytes ||
      !backup ||
      !(error instanceof MissingAssetChunkError || error instanceof CorruptAssetChunkError)
    )
      throw error;
    await target.copyAssetFrom(backup, ref);
    return true;
  }
}

export async function verifyFolderAssets(
  local: Namespace,
  cloud: Namespace | undefined,
  refs: readonly AssetRef[],
  originals: true | ReadonlyMap<string, Uint8Array>,
  signal: AbortSignal,
  changed: boolean,
) {
  let repaired = false;
  let recheck = false;
  for (const ref of refs) {
    if (await verifyWithBackup(local, ref, originals, cloud)) repaired = true;
    if (!cloud) continue;
    if (!signal.aborted) {
      try {
        if (await verifyWithBackup(cloud, ref, originals, local)) repaired = true;
        continue;
      } catch (error) {
        if (!isStorageUnavailableError(error)) throw error;
      }
    }
    // 离线重导时正文版本可能没变，重连后仍须用原件核对云端。纯查重保留已有进度。
    if (changed || (originals !== true && originals.has(ref.id))) recheck = true;
  }
  return { repaired, recheck };
}

/** Web 默认按需读，只有 download 明确选中的文件才保留密文。 */
export class WebAssets {
  private readonly storage: ObjectStorage;
  private readonly prefix = 'runtime-assets/';
  private readonly client: ReturnType<typeof openLibrary>;
  private readonly active = new Map<string, { users: number; written: boolean; kept: boolean }>();
  private readonly records: ReturnType<CacheBudget['wrap']>;
  private readonly rootDir: string;
  private hasCachedAssets: boolean | undefined;

  constructor(
    private readonly local: LocalBackend,
    recoveryPhrase: string,
    scope: string,
    budget: CacheBudget,
  ) {
    this.rootDir = this.prefix + scope + '/';
    const records = budget.wrap(local.records, this.rootDir);
    this.records = records;
    this.storage = {
      get: (key) => records.get(this.prefix + key),
      put: async (key, value) => {
        this.hasCachedAssets = true;
        await records.put(this.prefix + key, value);
        const chunk = this.active.get(key);
        if (chunk) chunk.written = true;
      },
      delete: (key) => records.delete(this.prefix + key),
      readdir: async (directory, prefix) =>
        (await records.readdir(this.prefix + directory, prefix)).map((key) =>
          key.slice(this.prefix.length),
        ),
    };
    this.client = openLibrary({ recoveryPhrase, providers: { local, remote: this.storage } });
  }

  overlay(remote: ObjectStorage, isOffline?: () => boolean): ObjectStorage {
    return {
      ...remote,
      get: async (key, options) => {
        const isAsset = !options?.fresh && key.includes('/assets/');
        const checkedLocal = isAsset && (this.hasCachedAssets !== false || isOffline?.());
        if (checkedLocal) {
          const cached = await this.storage.get(key);
          if (cached) return cached;
        }
        try {
          const value = await remote.get(key, options);
          if (value !== undefined) return value;
        } catch (error) {
          // 多标签页共享 IndexedDB：若另一标签页已写入离线缓存，远端失败时回退补查本地缓存。
          if (isAsset && !checkedLocal) {
            const cached = await this.storage.get(key);
            if (cached) {
              this.hasCachedAssets = true;
              return cached;
            }
          }
          throw error;
        }
        if (isAsset && !checkedLocal) {
          const cached = await this.storage.get(key);
          if (cached) {
            this.hasCachedAssets = true;
            return cached;
          }
        }
        return undefined;
      },
      prefetchKeys: remote.prefetchKeys
        ? async (keys) => {
            if (this.hasCachedAssets === false) {
              await remote.prefetchKeys!(keys);
              return;
            }
            const missing: string[] = [];
            await Promise.all(
              keys.map(async (key) => {
                if (key.includes('/assets/')) {
                  const slash = key.lastIndexOf('/') + 1;
                  const found = await this.storage.readdir(key.slice(0, slash), key.slice(slash));
                  if (found.includes(key)) return;
                }
                missing.push(key);
              }),
            );
            if (missing.length) await remote.prefetchKeys!(missing);
          }
        : undefined,
    };
  }

  async open(scope: string, name: string): Promise<AssetCache> {
    if (this.hasCachedAssets === undefined) {
      this.hasCachedAssets = (await this.local.records.readdir(this.rootDir)).length > 0;
    }
    const namespace = await (await this.client).openNamespace(name);
    const paths = new RemoteKeys(scope, name);
    const checks = 'runtime-asset-checks/' + scope + '/' + name + '/';
    const records = this.local.records;
    const verify: AssetCache['verify'] = async (source, refs, originals) => {
      let repaired = false;
      for (const ref of refs) {
        if (await verifyWithBackup(source, ref, originals, namespace)) repaired = true;
        if (await verifyWithBackup(namespace, ref, originals, source, true)) repaired = true;
      }
      return repaired;
    };
    const verifyOffline: AssetCache['verifyOffline'] = async (refs, error, changedId) => {
      // 离线恢复只接受已完整校验的缓存。缺块时保留原断网错误，供上层按离线查重处理。
      try {
        for (const ref of refs) await namespace.verifyAsset(ref);
      } catch (localError) {
        if (localError instanceof MissingAssetChunkError) throw error;
        throw localError;
      }
      if (changedId)
        await records.put(checks + changedId + '.' + crypto.randomUUID(), Uint8Array.of(1));
    };
    const pendingChecks = async () => {
      // 每次恢复使用独立记录，较早的核对不能清掉另一个标签页随后登记的工作。
      const pending = (await records.readdir(checks)).map((key) => {
        const id = key.slice(checks.length).split('.')[0]!;
        assertItemId(id);
        return { key, id };
      });
      return {
        ids: new Set(pending.map(({ id }) => id)),
        complete: async (failures: ReadonlyMap<string, Error>) => {
          for (const { key, id } of pending) if (!failures.has(id)) await records.delete(key);
        },
      };
    };
    const download = async (source: Namespace, assets: readonly AssetRef[]) => {
      // 提前跳过肯定放不下的文件。压缩率未知或其他下载同时占用时，仍按实际密文逐块限额。
      const minimum = new Map<string, number>();
      for (const file of assets) {
        for (const chunk of file.chunks) {
          const key = paths.chunk(chunk.id, chunk.encoding);
          minimum.set(this.prefix + key, chunk.encoding === 'identity' ? chunk.byteLength : 1);
        }
      }
      if (!minimum.size) return;
      await this.records.checkSpace(minimum);
      const keys = Array.from(minimum.keys(), (key) => key.slice(this.prefix.length));
      for (const key of keys) {
        const chunk = this.active.get(key) ?? { users: 0, written: false, kept: false };
        chunk.users++;
        this.active.set(key, chunk);
      }
      let complete = false;
      try {
        for (const asset of assets) await namespace.copyAssetFrom(source, asset);
        complete = true;
      } finally {
        // 分块可能被其他离线文件复用。只回滚本次新增且没有任何成功下载引用的块。
        const cleanup = [];
        for (const key of keys) {
          const chunk = this.active.get(key)!;
          chunk.kept ||= complete;
          if (--chunk.users) continue;
          this.active.delete(key);
          if (chunk.written && !chunk.kept) cleanup.push(this.storage.delete(key));
        }
        await Promise.all(cleanup);
      }
    };
    const clear = async (directory: string): Promise<void> => {
      for (const key of await this.storage.readdir(directory)) {
        if (key.endsWith('/')) await clear(key);
        else await this.storage.delete(key);
      }
    };
    return {
      namespace,
      verify,
      verifyOffline,
      pendingChecks,
      download,
      hasSpace: this.records.hasSpace,
      clear: () => clear(scope + '/' + name + '/assets/'),
    };
  }
}

export interface AssetCache {
  namespace: Namespace;
  verify(
    source: Namespace,
    refs: readonly AssetRef[],
    originals: true | ReadonlyMap<string, Uint8Array>,
  ): Promise<boolean>;
  verifyOffline(refs: readonly AssetRef[], error: unknown, changedId?: string): Promise<void>;
  pendingChecks(): Promise<{
    ids: ReadonlySet<string>;
    complete(failures: ReadonlyMap<string, Error>): Promise<void>;
  }>;
  hasSpace(): boolean;
  download(source: Namespace, assets: readonly AssetRef[]): Promise<void>;
  clear(): Promise<void>;
}
