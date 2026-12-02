import type { LoroDoc } from 'loro-crdt';

import type {
  AssetMeta,
  AssetProgress,
  AssetRef,
} from './assets.js';
import type {
  ItemId,
} from './shared.js';
import type {
  FullSyncProgress,
} from './sync.js';

/**
 * Item 写入 Catalog entry 的扁平摘要投影。number 与 number[] 中的值必须有限；
 * NaN 和正负 Infinity 不属于支持的摘要值。
 */
export type ItemSummary = Readonly<
  Record<
    string,
    null | number | string | readonly string[] | readonly number[]
  >
>;

/**
 * Catalog entry 的不可变快照。`summary` 由调用方从 Item 投影，供列表渲染直接
 * 使用，读取不触发 Item 加载。它是最终一致的 UI 投影，
 * 允许暂时与 Catalog 已确认发布的 Item Head 内容不同；权威内容以
 * getItem() 返回的 Item 为准。
 */
export interface CatalogEntry {
  readonly id: ItemId;
  readonly summary: ItemSummary;
  /**
   * 最近一次生成摘要时的 Item version hash（规范化 version vector 的 SHA-256）。
   * 旧格式没有标记时缺省；与加载后的 Item 不同时，由业务检查并修复摘要。
   */
  readonly summaryVersion?: string;
  /** 最近一次生成摘要使用的业务 schema 版本，旧格式缺省。与 Item 版本独立。 */
  readonly summarySchemaVersion?: number;
  /** Catalog 的单调 Item 发布计数；0 表示尚未发布。 */
  readonly counter: number;
}

/** 一个 Catalog prefix 的完整可复用快照。 */
export interface CatalogGroup {
  readonly prefix: string;
  /** 该 prefix 当前合并 Catalog Head 的不透明版本哈希。 */
  readonly version: string;
  readonly items: readonly CatalogEntry[];
}

export type NamespaceSyncScope =
  /** 只同步 Global。 */
  | { readonly kind: 'global' }
  /** 同步指定 Item 及其 Catalog prefix。 */
  | { readonly kind: 'item'; readonly id: ItemId }
  /**
   * 完整收敛。ifEmpty 为 true 时，本地已有任意有效 Global/Catalog Head 即跳过。
   */
  | {
      readonly kind: 'full';
      readonly ifEmpty?: boolean;
      /**
       * 仅在本次 full sync 内接收进度快照；回调同步抛错或异步拒绝均不影响同步。
       */
      readonly onProgressChange?: (progress: FullSyncProgress) => void;
    };

export interface PublishedItem {
  readonly document: LoroDoc;
  /** 本次确实已在目标端发布的 Item 版本。 */
  readonly versionHash: string;
  /** 此次确认使用的 Catalog 基线。稍后合并的新 Counter 留给下一次同步。 */
  readonly counter?: number;
}

/**
 * 无状态 Namespace 文件协调器。SDK 不持有返回或传入的 LoroDoc 实例；调用方负责
 * 文档实例、业务 schema、Item ID 与业务删除语义。
 */
export interface Namespace {
  /** 从全部本地 Global Head 合并并返回调用方独占的文档，不访问远端。 */
  getGlobal(): Promise<LoroDoc>;
  /**
   * 保存一个已经 commit 的 Global 文档。入口同步 fork 文档，此后的调用方修改
   * 不影响本次保存。Promise 只等待本地 Head 写入；远端发布由调用方显式调用
   * sync() 触发。
   */
  saveGlobal(document: LoroDoc): Promise<void>;

  /**
   * 返回按 Catalog prefix 分组的完整快照。previous 必须是同一 Namespace 上一次
   * 返回的未修改结果；本地单 Head 版本未变化的分组会直接复用而不加载 Loro。
   */
  entries(
    previous?: readonly CatalogGroup[],
  ): Promise<readonly CatalogGroup[]>;
  entry(id: ItemId): Promise<CatalogEntry | undefined>;

  /**
   * 上传完整 Asset 字节：全部 chunk 的发布操作成功后才 resolve。正常调用中的
   * AssetRef 由此获得，持有它即代表 Asset 已发布，可直接写入 Item，无需同步层
   * 再确认或读回验证。调用方必须保证 bytes 在 Promise settle 前保持不变。
   * 空内容（byteLength 为 0）不支持，必须拒绝。
   */
  uploadAsset(
    bytes: Uint8Array,
    meta?: AssetMeta,
    options?: {
      readonly onProgress?: (progress: AssetProgress) => void;
    },
  ): Promise<AssetRef>;
  /**
   * 从远端完整下载并验证信封认证、解压和长度，返回独立的完整字节数组。AssetRef
   * 和通过认证的 chunk 内容均视为可信，不会重新计算 chunk Hash 或完整 Asset
   * Hash。设计面向小文件（约 10 MB 以内），不做按 range 的惰性拉取；返回数组
   * 不再被引用时由 JavaScript GC 回收。S3 provider 可以使用浏览器 HTTP 缓存，
   * 但它不属于持久化离线存储保证。
   */
  readAsset(ref: AssetRef): Promise<Uint8Array>;
  readAssetChunk(chunk: AssetRef['chunks'][number]): Promise<Uint8Array>;
  /** 复用目标端有效分块，按引用中的编码从来源补齐其余分块。 */
  copyAssetFrom(source: Namespace, ref: AssetRef): Promise<void>;

  /**
   * 触发并等待指定范围的一次无状态同步尝试。省略 scope 等同 full；并发调用
   * 各自执行。核心同步错误使 Promise reject；有界并发阶段采用首错立即拒绝，
   * 已经启动的子任务不会取消，可能在 reject 后继续收尾并发送进度变化。full
   * 可通过 scope.onProgressChange 接收只属于本次调用的进度变化。
   */
  sync(scope?: NamespaceSyncScope): Promise<void>;
  /** 与 item scope 相同，另返回本次实际确认的文档，供跨端传输使用。 */
  syncItem(id: ItemId): Promise<PublishedItem | null>;

  /**
   * 检查本地已加载 Item 的摘要；传入 id 时只检查该 Item，不下载冷 Item 或 Asset。
   * summaryVersion 不等于 Item 版本，或 summarySchemaVersion 比本地低时才生成摘要。
   * projectSummary 接收独占副本，必须确定性地返回摘要，不得修改文档。
   * 只有字段内容不同才修复并执行一次额外同步；内容相同不为更新标记写入或同步。
   * 单个 Item 的摘要生成或校验失败时保留原摘要，继续处理其余 Item，返回失败的 ID。
   * 存储读写或同步失败仍会 reject；已保存的本地修复可由下一次 sync() 继续发布。
   */
  fixSummary(
    summarySchemaVersion: number,
    projectSummary: (document: LoroDoc) => ItemSummary | Promise<ItemSummary>,
    id?: ItemId,
  ): Promise<readonly ItemId[]>;

  /**
   * 本地存在可读 Item Head 时直接返回；本地为空或损坏时执行一次 item scope
   * 同步。同步后远端也没有可读 Head 时返回 null，不为缺失 Item
   * 额外读取 Catalog。
   */
  getItem(id: ItemId): Promise<LoroDoc | null>;
  /**
   * 保存一个已经 commit 的 Item 文档及其 Catalog summary。调用方负责生成 id。
   * 入口同步 fork 文档并复制校验后的 summary，此后的调用方修改不影响本次保存。
   * Promise 只等待 Item Head 与 summary 的本地写入；远端发布由调用方显式调用
   * sync() 触发，在此之前 Catalog 发布计数保持旧值或 null。
   * summary 按字段合并：只更新传入的键，省略的键保留，null 可用于显式清空。
   * 自动记录本次 Item 版本和 summarySchemaVersion（默认 1，必须是正安全整数）。
   * 摘要生成规则由业务提供，需要校正时显式调用 fixSummary()。
   */
  saveItem(
    id: ItemId,
    document: LoroDoc,
    summary: ItemSummary,
    summarySchemaVersion?: number,
  ): Promise<void>;
}
