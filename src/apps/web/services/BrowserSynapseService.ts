import { createIndexedDbBackend } from '@hamsterbase-modules/synapse/providers/local-backend/indexeddb';
import { LocalSynapseService } from '@/services/synapse/common/LocalSynapseService';
import type { OpenSynapseRequest } from '@/services/synapse/common/synapseService';
import { estimateIndexedDbBytes } from './estimateIndexedDbBytes';
import { createBrowserGoogleDriveTokenProvider } from './googleDriveTokenStore';

function localDatabaseName(libraryScope: string): string {
  return `hamsterbase-synapse-v1-${libraryScope}`;
}

/**
 * 申请持久化存储，避免浏览器在存储压力下回收未同步的本地编辑和资料库配置。
 * 不等待结果：部分浏览器会弹出授权提示，不应阻塞打开资料库；被拒绝或不支持时保持现状。
 */
function requestPersistentStorage(): void {
  const storage = globalThis.navigator?.storage;
  if (!storage?.persist) return;
  void storage
    .persisted()
    .then((persisted) => (persisted ? true : storage.persist()))
    .catch(() => undefined);
}

export class BrowserSynapseService extends LocalSynapseService {
  protected local(libraryScope: string) {
    return createIndexedDbBackend({ name: localDatabaseName(libraryScope) });
  }
  protected override googleDriveTokenProvider(libraryScope: string, signal?: () => AbortSignal) {
    return createBrowserGoogleDriveTokenProvider(libraryScope, { signal });
  }
  override async open(request: OpenSynapseRequest) {
    const session = await super.open(request);
    requestPersistentStorage();
    return session;
  }
  async estimateLocalCacheBytes(signal: AbortSignal): Promise<number | undefined> {
    const session = this.getSession();
    if (!session || !globalThis.indexedDB) return undefined;
    return estimateIndexedDbBytes(localDatabaseName(session.libraryScope), signal);
  }
}
