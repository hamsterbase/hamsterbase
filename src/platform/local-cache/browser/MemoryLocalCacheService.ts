import { MemoryLocalCache } from '@hamsterbase-vendor/local-cache';
import type { LocalCacheService } from '../common/localCacheService';

export class MemoryLocalCacheService extends MemoryLocalCache implements LocalCacheService {
  declare readonly _serviceBrand: undefined;
}
