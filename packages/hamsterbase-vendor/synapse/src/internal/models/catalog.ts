import type { LoroCounter, LoroDoc, LoroMap } from 'loro-crdt';

import type { ItemSummary } from '../../namespace.js';

type SummaryValue = ItemSummary[string];

function summaryValueEqual(a: SummaryValue, b: SummaryValue): boolean {
  if (Array.isArray(a)) {
    return Array.isArray(b)
      && a.length === b.length
      && a.every((value, index) => value === b[index]);
  }
  return !Array.isArray(b) && a === b;
}

/** 两个来源标记同属一次生成，原子保存，避免并发合并时错配。 */
interface SummarySource {
  readonly version: string;
  readonly schemaVersion: number;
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

function entryRecord(itemId: string, entry: EntryValue): CatalogEntryRecord {
  return {
    id: itemId,
    summary: { ...entry.summary, ...entry.summaryFields },
    ...(entry.summarySource === undefined ? {} : {
      summaryVersion: entry.summarySource.version,
      summarySchemaVersion: entry.summarySource.schemaVersion,
    }),
    counter: entry.counter ?? 0,
  };
}

/** Catalog prefix 文档的领域封装，不包含 Head 寻址或持久化职责。 */
export class CatalogDocument {
  constructor(readonly doc: LoroDoc) {}

  /** 仅补丁式更新传入字段，未知字段保留；值或来源标记变化时才写入。 */
  setSummary(
    itemId: string,
    summary: ItemSummary,
    itemVersion?: string,
    schemaVersion = 1,
  ): boolean {
    const entry = ensureEntry(this.doc, itemId);
    let changed = entry.get(SUMMARY_FIELDS) === undefined;
    const fields = entry.ensureMergeableMap(SUMMARY_FIELDS);
    for (const [key, value] of Object.entries(summary)) {
      const current = fields.get(key) as SummaryValue | undefined;
      if (current !== undefined && summaryValueEqual(current, value)) continue;
      fields.set(key, value);
      changed = true;
    }
    const source = entry.get('summarySource') as SummarySource | undefined;
    if (itemVersion !== undefined
      && (source?.version !== itemVersion || source?.schemaVersion !== schemaVersion)) {
      entry.set('summarySource', { version: itemVersion, schemaVersion });
      changed = true;
    }
    if (changed) this.doc.commit();
    return changed;
  }

  /** 记录一次已经成功发布的新 Item Head，并返回递增后的计数。 */
  increment(itemId: string): number {
    const entry = ensureEntry(this.doc, itemId);
    const counter = entry.ensureMergeableCounter(COUNTER);
    counter.increment(1);
    this.doc.commit();
    return readCounter(entry);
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
