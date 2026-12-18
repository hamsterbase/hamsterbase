import type { ObjectStorage, ObjectStorageGetOptions } from '../providers/object-storage/index.js';

const BYPASS_INLINE = Symbol('synapse.bypassInline');
const BACKFILL_COLLECTOR = Symbol('synapse.backfillCollector');
const ON_INLINE = Symbol('synapse.onInline');

export type InlineBackfillCommit = () => void;
export type InlineBackfillCollector = (commit: InlineBackfillCommit) => void;

interface InternalObjectStorageGetOptions extends ObjectStorageGetOptions {
  readonly [BYPASS_INLINE]?: boolean;
  readonly [BACKFILL_COLLECTOR]?: InlineBackfillCollector;
  readonly [ON_INLINE]?: () => void;
}

/** 强制绕过 appProperties.v 内联值并直接下载远端正文（用于删除确认与内联校验失败回退）。 */
export function bypassInlineGetOptions(
  collectBackfill?: InlineBackfillCollector,
): ObjectStorageGetOptions {
  const options: InternalObjectStorageGetOptions = {
    fresh: true,
    [BYPASS_INLINE]: true,
    ...(collectBackfill ? { [BACKFILL_COLLECTOR]: collectBackfill } : {}),
  };
  return options;
}

/** 允许按调用方在内容与库标记均校验通过后再提交异步回填，不在 get() 内部隐式写远端。 */
export function withInlineBackfillCollector(
  options: ObjectStorageGetOptions,
  collectBackfill: InlineBackfillCollector,
  onInline?: () => void,
): ObjectStorageGetOptions {
  const internal: InternalObjectStorageGetOptions = {
    ...options,
    [BACKFILL_COLLECTOR]: collectBackfill,
    [ON_INLINE]: onInline,
  };
  return internal;
}

export function notifyInlineRead(options?: ObjectStorageGetOptions): void {
  (options as InternalObjectStorageGetOptions | undefined)?.[ON_INLINE]?.();
}

export function isBypassInline(options?: ObjectStorageGetOptions): boolean {
  return Boolean((options as InternalObjectStorageGetOptions | undefined)?.[BYPASS_INLINE]);
}

export function getInlineBackfillCollector(
  options?: ObjectStorageGetOptions,
): InlineBackfillCollector | undefined {
  return (options as InternalObjectStorageGetOptions | undefined)?.[BACKFILL_COLLECTOR];
}

export async function readInlineMetadata<T>(
  storage: ObjectStorage,
  key: string,
  decode: (bytes: Uint8Array) => T | Promise<T>,
  strict = false,
) {
  let inline = false;
  let commit: InlineBackfillCommit | undefined;
  const collect = (action: InlineBackfillCommit) => {
    commit = action;
  };
  const options = strict
    ? bypassInlineGetOptions()
    : withInlineBackfillCollector({ fresh: true }, collect, () => {
        inline = true;
      });
  const bytes = await storage.get(key, options);
  if (!bytes) return undefined;
  try {
    return { value: await decode(bytes), inline, commit };
  } catch (error) {
    // 只有内联副本可能与正文不一致，正文自身的错误必须保留。
    if (!inline) throw error;
    const body = await storage.get(key, bypassInlineGetOptions(collect));
    if (!body) return undefined;
    return { value: await decode(body), inline: false, commit };
  }
}
