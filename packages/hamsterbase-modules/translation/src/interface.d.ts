/** 待译原文，任务内的 id 应唯一且稳定。 */
export interface TranslationInput {
  readonly id: string;
  readonly text: string;
}

/** 长段拆分出的片段，index 从零开始，count 为该段的片段总数。 */
export interface TranslationPart extends TranslationInput {
  readonly index: number;
  readonly count: number;
}

/** 每个请求的 Unicode 码点数和片段数上限，均须为正整数。 */
export interface BatchLimits {
  readonly maxCharacters?: number;
  readonly maxBlocks?: number;
}

/**
 * 按原文顺序分批，优先在句末切分长段，忽略纯空白片段。
 * @param blocks 待译原文
 * @param options 批次上限，默认 4000 个码点和 30 个片段
 */
export declare function createTranslationBatches(
  blocks: readonly TranslationInput[],
  options?: BatchLimits
): TranslationPart[][];

/** 由应用提供的异步存储，未命中返回 undefined。隔离和清理由应用负责。 */
export interface TranslationKV {
  get(key: string): Promise<string | undefined>;
  set(key: string, text: string): Promise<void>;
}

/** 应用按文档、目标语言及模型隔离缓存。键应包含原文摘要，不应包含密钥。 */
export interface TranslationCache<T> {
  readonly kv: TranslationKV;
  key(block: T): string;
}

/** 按输入顺序返回译文，缺失项用 undefined 表示。实现应支持取消信号。 */
export type TranslationProvider = (
  parts: readonly TranslationPart[],
  signal: AbortSignal
) => Promise<readonly (string | undefined)[]>;

/** 兼容 Chat Completions 的完整请求地址、模型和目标语言。省略 key 时不发送凭据。 */
export interface TranslationConfig {
  readonly endpoint: string;
  readonly model: string;
  readonly language: string;
  readonly key?: string;
  /** 省略时沿用接口默认的思考模式。 */
  readonly thinking?: 'disabled' | 'enabled';
}

/**
 * 创建按编号收发 JSON 译文的接口，创建后配置固定。
 * @param config 接口配置
 */
export declare function createOpenAIProvider(
  config: TranslationConfig
): TranslationProvider;

/** 翻译失败原因，便于应用区分配置、请求和内容错误。 */
export type TranslationErrorCode =
  | 'configuration'
  | 'http'
  | 'network'
  | 'timeout'
  | 'response'
  | 'validation'
  | 'provider';

/** 接口错误。不可重试的配置错误会停止队列中尚未发送的请求。 */
export declare class TranslationError extends Error {
  readonly retryable: boolean;
  readonly code: TranslationErrorCode;
  readonly httpStatus?: number;
  constructor(
    message: string,
    retryable: boolean,
    code?: TranslationErrorCode,
    httpStatus?: number
  );
}

/** 每段的完整结果，cached 表示译文来自应用缓存。 */
export type TranslationResult =
  | {
      readonly status: 'translated';
      readonly text: string;
      readonly cached: boolean;
    }
  | {
      readonly status: 'failed';
      readonly error: string;
      readonly code: TranslationErrorCode;
      readonly httpStatus?: number;
    };

/** 默认每批 1200 个码点和 8 个片段，并发 2 个请求，超时 30000 毫秒。 */
export interface TranslatorOptions<T extends TranslationInput>
  extends BatchLimits {
  readonly provider: TranslationProvider;
  /** 省略时不使用缓存。 */
  readonly cache?: TranslationCache<T>;
  readonly maxConcurrent?: number;
  readonly timeoutMs?: number;
  /** 缓存和网络结果均按完整段落校验。 */
  validate?(block: T, text: string): boolean;
  /** 仅在段落首次发出请求时触发。 */
  onStart?(blocks: readonly T[]): void;
  onResult(block: T, result: TranslationResult): void;
}

/** 翻译队列。滚动时可调整优先级或暂停派发，不中断已发出的请求。 */
export interface Translator<T extends TranslationInput> {
  setVisible(blocks: readonly TranslationInput[]): void;
  hasPending(id: string): boolean;
  add(blocks: readonly T[]): void;
  /** 丢弃尚未开始的段落，保留已开始段落的后续片段。 */
  pause(): void;
  resume(): void;
  /** 中止请求并返回未完成的段落 ID。 */
  dispose(): string[];
  /** 等待已提交的缓存写入结束，便于应用销毁队列后清理存储。 */
  flush(): Promise<void>;
}

/**
 * 创建按段落去重、分批并重试漏译片段的翻译队列。
 * @param options 接口、结果回调及可选的缓存和调度参数
 */
export declare function createTranslator<T extends TranslationInput>(
  options: TranslatorOptions<T>
): Translator<T>;
