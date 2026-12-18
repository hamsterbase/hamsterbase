import { IndexedDbLocalCache } from '@hamsterbase-modules/local-cache';
import type { LocalCacheService } from '../common/localCacheService';

/** 已有缓存按数据库名读取，名称发布后保持不变。 */
const DATABASE_NAME = 'hamsterbase-local-cache';

export class IndexedDbLocalCacheService extends IndexedDbLocalCache implements LocalCacheService {
  declare readonly _serviceBrand: undefined;

  constructor() {
    super(DATABASE_NAME);
  }
}
