import { createMemoryLocalBackend } from '@hamsterbase-modules/synapse/providers/local-backend/memory';
import { LocalSynapseService } from './LocalSynapseService';

export class MemorySynapseService extends LocalSynapseService {
  protected local() {
    return createMemoryLocalBackend();
  }
  async estimateLocalCacheBytes(): Promise<undefined> {
    return undefined;
  }
}
