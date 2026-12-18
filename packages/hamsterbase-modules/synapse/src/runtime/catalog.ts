import {
  CorruptAssetChunkError,
  MissingAssetChunkError,
  type CatalogGroup,
  type Namespace,
} from '../index.js';
import { projectSummary, SummaryError, type SyncDocuments } from '../sync/index.js';
import { mergedDocument, projectAssets, summaryProjection } from '../sync/projection.js';

type Verify = () => Promise<void>;
const readOnlyVerifiers = new WeakMap<Verify, Verify>();

export function markReadOnlyVerify(verify: Verify, strict: Verify = verify): Verify {
  readOnlyVerifiers.set(verify, strict);
  readOnlyVerifiers.set(strict, strict);
  return verify;
}

export function strictVerifyOf(verify?: Verify): Verify | undefined {
  return verify && readOnlyVerifiers.get(verify);
}

export class Catalog {
  private groups?: readonly CatalogGroup[];
  readonly recoveryFailures = new Map<string, Error>();

  constructor(
    readonly ns: Namespace,
    private readonly schema: SyncDocuments,
  ) {}

  clear() {
    this.groups = undefined;
  }

  async prepareReplica(
    source: Namespace,
    options: {
      verify?: () => Promise<void>;
      concurrency: number;
      cacheOnly?: boolean;
      recheck?: ReadonlySet<string>;
      signal: AbortSignal;
    },
  ) {
    const failed = new Map<string, Error>();
    // 实例切换后，核心同步可能直接发布缓存的目录和正文，必须先恢复引用的附件。
    const generation = await this.ns.replicaGeneration('sync', {
      verify: options.verify,
      readOnlyVerify: options.verify ? readOnlyVerifiers.has(options.verify) : undefined,
      recheck: options.recheck,
      concurrency: options.concurrency,
      recover: async (doc, id) => {
        if (options.signal.aborted) throw options.signal.reason;
        // 旧云端缓存可能仍引用已被文件夹端替换的附件。先合并并发改动，仅恢复合并后仍引用的内容。
        const local = options.cacheOnly ? null : await source.getItem(id);
        const merged = mergedDocument(doc, local);
        let assets;
        let summary;
        try {
          assets = projectAssets(this.schema, id, merged);
          if (merged !== doc) summary = projectSummary(this.schema, id, merged);
        } catch (error) {
          if (!(error instanceof SummaryError)) throw error;
          failed.set(id, error);
          return false;
        }
        for (const asset of assets) {
          try {
            if (options.signal.aborted) throw options.signal.reason;
            await this.ns.copyAssetFrom(source, asset);
          } catch (error) {
            // 按需读取的附件可能未离线保存，删除确认仍会逐块核对远端。
            if (
              error instanceof MissingAssetChunkError &&
              options.cacheOnly &&
              !options.recheck?.has(id)
            )
              continue;
            if (
              !(error instanceof MissingAssetChunkError || error instanceof CorruptAssetChunkError)
            )
              throw error;
            failed.set(id, error);
            return false;
          }
        }
        if (options.signal.aborted) throw options.signal.reason;
        if (summary) await this.ns.saveItem(id, merged, summary, this.schema.summarySchemaVersion);
      },
    });
    if (options.signal.aborted) throw options.signal.reason;
    this.recoveryFailures.clear();
    for (const [id, error] of failed) this.recoveryFailures.set(id, error);
    return generation;
  }

  private async loadGroups() {
    this.groups = await this.ns.entries(this.groups);
    return this.groups;
  }

  async entries() {
    return (await this.loadGroups()).flatMap((group) => group.items);
  }

  async version() {
    return (await this.loadGroups()).map(({ prefix, version }) => prefix + version).join(',');
  }

  fixSummary(id?: string) {
    return this.ns.fixSummary(this.schema.summarySchemaVersion, summaryProjection(this.schema), id);
  }

  async repair(id: string) {
    const failures = await this.fixSummary(id);
    if (failures.length) throw new SummaryError(failures);
  }
}
