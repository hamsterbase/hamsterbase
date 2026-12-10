import type { ElectronBridge } from '@/electron/common/electronBridge';
import type { SynapseService, SynapseSession } from '@/services/synapse/common/synapseService';

/** 窗口只持有异步文档代理。主进程按发送窗口选择资料库的 Synapse 实例。 */
export class ElectronRendererSynapseService implements SynapseService {
  readonly _serviceBrand = undefined;
  private session?: SynapseSession;

  constructor(
    private readonly bridge: ElectronBridge,
    private readonly scope: string,
  ) {}
  getSession() {
    return this.session;
  }
  async open() {
    // 正文与翻译配置共用窗口的文档代理，由主进程访问对应资料库。
    this.session = { libraryScope: this.scope, webpages: this.bridge.documents };
    return this.session;
  }
  async estimateLocalCacheBytes() {
    return this.bridge.folders.cacheBytes();
  }
  setSyncPaused(paused: boolean) {
    return this.bridge.folders.setSyncPaused(paused);
  }
  syncExternal() {
    return this.bridge.folders.syncCloud();
  }
  async close() {
    this.session = undefined;
  }
}
