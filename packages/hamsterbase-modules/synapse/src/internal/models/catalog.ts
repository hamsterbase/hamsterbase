import { sha256 } from '@noble/hashes/sha2.js';
import type { LoroCounter, LoroDoc, LoroMap } from 'loro-crdt';

import type { ItemSummary } from '../../namespace.js';
import { toHex, utf8 } from '../bytes.js';

type SummaryValue = ItemSummary[string];

function summaryValueEqual(a: SummaryValue, b: SummaryValue): boolean {
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) && a.length === b.length && a.every((value, index) => value === b[index])
    );
  }
  return !Array.isArray(b) && a === b;
}

/** 只比较投影提供的字段，保留其他客户端写入的未知键。 */
export function summaryContains(current: ItemSummary, projection: ItemSummary): boolean {
  return Object.entries(projection).every(
    ([key, value]) => Object.hasOwn(current, key) && summaryValueEqual(current[key]!, value),
  );
}

/** 字段各自合并；把生成时的字段指纹与两个来源标记原子保存。 */
interface SummarySource {
  readonly version: string;
  readonly schemaVersion: number;
  /** 新条目直接存储完整的 SHA-256 字节。已有十六进制指纹和旧式整份摘要保持原格式。 */
  readonly digest?: Uint8Array;
  readonly fieldsHash?: string;
  /** 摘要对应的正文版本边界。首次发布计数递增前，其他设备就可能读到正文。 */
  readonly frontiers?: ReturnType<LoroDoc['frontiers']>;
  /** 仅旧整份摘要与逐字段覆盖同时存在时，用来识别旧端之后对同一键的修改。 */
  readonly legacyHashes?: Readonly<Record<string, string>>;
}

function summaryDigest(summary: ItemSummary): Uint8Array {
  // Loro Map 的遍历顺序不稳定。摘要值只有标量和数组，数组内部顺序需保留。
  const entries = Object.keys(summary)
    .sort()
    .map((key) => [key, summary[key]]);
  return sha256(utf8(JSON.stringify(entries)));
}

function summaryHash(summary: ItemSummary): string {
  return toHex(summaryDigest(summary));
}

function sourceHash(source: SummarySource | undefined): string | undefined {
  if (source?.fieldsHash !== undefined) return source.fieldsHash;
  const digest = source?.digest;
  return digest instanceof Uint8Array && digest.length === 32 ? toHex(digest) : undefined;
}

function matchesFields(source: SummarySource | undefined, summary: ItemSummary): boolean {
  const hash = sourceHash(source);
  return hash !== undefined && hash === summaryHash(summary);
}

/** Catalog prefix 文档中保存全部 entry 的 map；key 为 itemId。 */
const ENTRIES_MAP = 'entries';
const COUNTER = 'counter';
const SUMMARY_FIELDS = 'summaryFields';

interface EntryValue {
  /** 兼容已有的整份摘要；新写入只更新 summaryFields，不重写旧对象。 */
  readonly summary?: ItemSummary;
  readonly summaryFields?: ItemSummary;
  readonly summarySource?: SummarySource;
  readonly counter?: number;
}

export interface CatalogEntryRecord {
  readonly id: string;
  readonly summary: ItemSummary;
  readonly summaryVersion?: string;
  readonly summarySchemaVersion?: number;
  /** 已发布 Item Head 的单调 CRDT 计数；0 表示尚未发布。 */
  readonly counter: number;
}

function ensureEntry(doc: LoroDoc, itemId: string): LoroMap {
  return doc.getMap(ENTRIES_MAP).ensureMergeableMap(itemId);
}

function readCounter(entry: LoroMap): number {
  const counter = entry.get(COUNTER) as LoroCounter | null | undefined;
  return counter?.value ?? 0;
}

function mergedSummary(entry: EntryValue): ItemSummary {
  const merged = { ...entry.summary, ...entry.summaryFields };
  const legacy = entry.summary;
  const hashes = entry.summarySource?.legacyHashes;
  if (legacy && hashes) {
    for (const [key, hash] of Object.entries(hashes)) {
      if (!Object.hasOwn(legacy, key)) continue;
      const value = legacy[key]!;
      if (summaryHash({ [key]: value }) !== hash) {
        merged[key] = value;
      }
    }
  }
  return merged;
}

function entryRecord(itemId: string, entry: EntryValue): CatalogEntryRecord {
  return {
    id: itemId,
    summary: mergedSummary(entry),
    ...(entry.summarySource === undefined
      ? {}
      : {
          summaryVersion: entry.summarySource.version,
          summarySchemaVersion: entry.summarySource.schemaVersion,
        }),
    counter: entry.counter ?? 0,
  };
}

/** Catalog prefix 文档的领域封装，不包含 Head 寻址或持久化职责。 */
export class CatalogDocument {
  constructor(readonly doc: LoroDoc) {}

  /** 只更新传入字段，未知字段保留。完整投影也能单独修复来源指纹。 */
  setSummary(
    itemId: string,
    summary: ItemSummary,
    itemVersion?: string,
    schemaVersion = 1,
    mode: 'patch' | 'projection' = 'patch',
    itemFrontiers?: SummarySource['frontiers'],
  ): boolean {
    const entry = ensureEntry(this.doc, itemId);
    const before = entry.toJSON() as EntryValue;
    const previous = mergedSummary(before);
    const legacy = before.summary;
    const hashes = legacy && new Map(Object.entries(before.summarySource?.legacyHashes ?? {}));
    // 投影只覆盖真正变化的键。复制旧 summary 的同值键会遮住旧客户端后续的更新。
    const existing = mode === 'projection' ? previous : before.summaryFields;
    let changed = existing === undefined;
    let fields = changed ? entry.ensureMergeableMap(SUMMARY_FIELDS) : undefined;
    for (const [key, value] of Object.entries(summary)) {
      const legacyValue = legacy && Object.hasOwn(legacy, key) ? legacy[key] : undefined;
      if (legacyValue !== undefined && summaryValueEqual(legacyValue, value)) {
        // 即使当前显示值已经正确，也要移除旧的覆盖，否则旧端改回原值后会再次被遮住。
        if (before.summaryFields && Object.hasOwn(before.summaryFields, key)) {
          fields ??= entry.ensureMergeableMap(SUMMARY_FIELDS);
          fields.delete(key);
          hashes?.delete(key);
          changed = true;
        }
        continue;
      }
      const current = hashes?.has(key) ? previous[key] : existing?.[key];
      if (current !== undefined && summaryValueEqual(current, value)) continue;
      if (legacyValue !== undefined) hashes?.set(key, summaryHash({ [key]: legacyValue }));
      fields ??= entry.ensureMergeableMap(SUMMARY_FIELDS);
      fields.set(key, value);
      changed = true;
    }
    const source = before.summarySource;
    const sameSource = source?.version === itemVersion && source?.schemaVersion === schemaVersion;
    if (itemVersion !== undefined && (changed || !sameSource || mode === 'projection')) {
      // 保存部分字段时，省略的键可能还属于旧版正文。
      // 只有完整投影，或首次写入，或同一 Schema 的已验证基线键全部被覆盖时，才记录合并结果的指纹。
      const verified =
        mode === 'projection' ||
        ((source === undefined ||
          (source.schemaVersion === schemaVersion && matchesFields(source, previous))) &&
          Object.keys(previous).every((key) => Object.hasOwn(summary, key))) ||
        (sameSource && matchesFields(source, previous));
      const digest = verified ? summaryDigest({ ...previous, ...summary }) : undefined;
      if (!changed && sameSource && sourceHash(source) === (digest && toHex(digest))) return false;
      const frontiers =
        itemFrontiers ?? (source?.version === itemVersion ? source.frontiers : undefined);
      entry.set('summarySource', {
        version: itemVersion,
        ...(frontiers ? { frontiers } : {}),
        schemaVersion,
        ...(digest === undefined
          ? {}
          : legacy || source?.fieldsHash !== undefined
            ? { fieldsHash: toHex(digest) }
            : { digest }),
        ...(hashes?.size ? { legacyHashes: Object.fromEntries(hashes) } : {}),
      });
      changed = true;
    }
    if (changed) this.doc.commit();
    return changed;
  }

  /** 仅在显式修复时校验，列表和同步扫描不需要计算摘要哈希。 */
  matchesSummarySource(record: CatalogEntryRecord): boolean {
    return this.verifiedSummaryHash(record) !== undefined;
  }

  verifiedSummaryHash(record: CatalogEntryRecord): string | undefined {
    const entry = this.doc.getMap(ENTRIES_MAP).get(record.id) as LoroMap | undefined;
    const source = entry?.get('summarySource') as SummarySource | undefined;
    const hash = sourceHash(source);
    return hash !== undefined && hash === summaryHash(record.summary) ? hash : undefined;
  }

  /** 新正文包含摘要来源的全部操作才可覆盖该摘要。旧格式没有可比较的来源。 */
  compareSummarySource(itemId: string, item: LoroDoc): number | undefined {
    const entry = this.doc.getMap(ENTRIES_MAP).get(itemId) as LoroMap | undefined;
    const source = entry?.get('summarySource') as SummarySource | undefined;
    return source?.frontiers && item.cmpWithFrontiers(source.frontiers);
  }

  /** 同一分片的其他条目发生变化，不影响当前条目的投影。 */
  sameEntry(itemId: string, other: CatalogDocument): boolean {
    if (this === other) return true;
    const a = this.entry(itemId);
    const b = other.entry(itemId);
    if (!a || !b) return a === b;
    return (
      a.counter === b.counter &&
      a.summaryVersion === b.summaryVersion &&
      a.summarySchemaVersion === b.summarySchemaVersion &&
      summaryContains(a.summary, b.summary) &&
      summaryContains(b.summary, a.summary)
    );
  }

  /** 记录一次已经成功发布的新 Item Head，并返回递增后的计数。 */
  increment(itemId: string): number {
    const entry = ensureEntry(this.doc, itemId);
    const counter = entry.ensureMergeableCounter(COUNTER);
    counter.increment(1);
    this.doc.commit();
    return readCounter(entry);
  }

  get size(): number {
    return this.doc.getMap(ENTRIES_MAP).size;
  }

  hasUnpublishedItems(): boolean {
    return this.doc
      .getMap(ENTRIES_MAP)
      .values()
      .some((entry: LoroMap) => readCounter(entry) === 0);
  }

  counter(itemId: string): number | undefined {
    const entry = this.doc.getMap(ENTRIES_MAP).get(itemId) as LoroMap | undefined;
    return entry === undefined ? undefined : readCounter(entry);
  }

  entries(): CatalogEntryRecord[] {
    const records: CatalogEntryRecord[] = [];
    // snapshot 刚载入时，逐个物化浅层 entry 比递归 toJSON 整张父 Map 更快；
    // 同时只跨一次父 Map 边界，不再执行 keys() 后逐 key get()。
    for (const [itemId, value] of this.doc.getMap(ENTRIES_MAP).entries()) {
      records.push(entryRecord(itemId, (value as LoroMap).toJSON() as EntryValue));
    }
    return records;
  }

  /** 单个 entry 的定点读取（O(1)），避免逐 Item 热路径重建整表。 */
  entry(itemId: string): CatalogEntryRecord | undefined {
    const entry = this.doc.getMap(ENTRIES_MAP).get(itemId) as LoroMap | undefined;
    return entry === undefined ? undefined : entryRecord(itemId, entry.toJSON() as EntryValue);
  }
}
