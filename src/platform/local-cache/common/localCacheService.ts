import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { LocalCache } from '@hamsterbase-modules/local-cache';

/** 可丢弃的本地 JSON 数据，例如译文。缓存规则由 vendor 的 local-cache 实现。 */
export interface LocalCacheService extends LocalCache {
  readonly _serviceBrand: undefined;
}

export const ILocalCacheService = createDecorator<LocalCacheService>(
  'hamsterbase.localCacheService',
);
