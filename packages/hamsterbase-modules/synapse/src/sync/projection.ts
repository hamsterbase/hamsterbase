import type { LoroDoc } from 'loro-crdt';
import type { AssetRef, Namespace } from '../index.js';
import { parseAssetRef } from '../internal/schemas.js';
import type { SyncDocuments } from './index.js';

export class SummaryError extends Error {
  constructor(
    readonly ids: readonly string[],
    options?: ErrorOptions,
  ) {
    super('Unable to project summaries: ' + ids.join(', '), options);
    this.name = 'SummaryError';
  }
}

/** 只隔离文档模型解析失败。实际复制附件的存储错误仍由传输层判断是否重试。 */
export function projectAssets(schema: SyncDocuments, id: string | undefined, doc: LoroDoc) {
  const input = doc.fork();
  try {
    const refs = schema.assets(input).map(parseAssetRef);
    if (input.getPendingTxnLength() || input.version().compare(doc.version()) !== 0)
      throw new Error('Asset projection modified the document');
    return refs;
  } catch (cause) {
    if (id === undefined) throw cause;
    throw new SummaryError([id], { cause });
  }
}

/** 核对重建后的附件与重新发布时使用同一正文，避免依赖已被替换的旧资源。 */
export function mergedDocument(current: LoroDoc, other: LoroDoc | null | undefined) {
  if (!other) return current;
  const order = current.version().compare(other.version());
  if (order === 0 || order === 1) return current;
  if (order === -1) return other;
  const merged = current.fork();
  merged.import(other.export({ mode: 'snapshot' }));
  return merged;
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

export async function copyAssets(
  source: Namespace,
  target: Namespace,
  assets: readonly AssetRef[],
  known: readonly AssetRef[] = [],
) {
  for (const asset of assets) {
    if (!known.some((ref) => sameAsset(ref, asset))) await target.copyAssetFrom(source, asset);
  }
}

const projections = new WeakMap<SyncDocuments, SyncDocuments['summary']>();

/** 全量扫描与定向同步共享同一回调，以便复用 fixSummary 对未变字段的校验。 */
export function summaryProjection(schema: SyncDocuments) {
  let project = projections.get(schema);
  if (!project) {
    project = (doc) => schema.summary(doc);
    projections.set(schema, project);
  }
  return project;
}
