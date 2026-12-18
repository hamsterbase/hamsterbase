import type { NetworkState, SyncLifecycle } from '@hamsterbase/domain';
import type { ElectronBridge } from '@/electron/common/electronBridge';
import { documentProxy } from '@/electron/common/documentCommands';
import {
  folderSyncEvents,
  type SynapseService,
  type SynapseSession,
} from '@/services/synapse/common/synapseService';
import type { FolderStorageService } from './folder-storage/folderStorageService';

function watchBrowserNetwork(listener: (state: NetworkState) => void): () => void {
  const nav = globalThis.navigator as
    | (Navigator & {
        connection?: EventTarget & { readonly type?: string };
      })
    | undefined;
  const connection = nav?.connection;
  const notify = (online: boolean, reconnected = false) => {
    const type = online && connection?.type;
    listener({
      online,
      reconnected,
      type: type === 'wifi' || type === 'ethernet' || type === 'cellular' ? type : 'unknown',
    });
  };
  const offline = () => notify(false);
  const online = () => notify(true, true);
  const change = () => notify(nav?.onLine !== false);
  globalThis.addEventListener?.('offline', offline);
  globalThis.addEventListener?.('online', online);
  connection?.addEventListener('change', change);
  change();
  return () => {
    globalThis.removeEventListener?.('offline', offline);
    globalThis.removeEventListener?.('online', online);
    connection?.removeEventListener('change', change);
  };
}

/** 窗口只持有异步文档代理。主进程按发送窗口选择资料库的 Synapse 实例。 */
export class ElectronRendererSynapseService implements SynapseService {
  readonly _serviceBrand = undefined;
  private session?: SynapseSession;
  private stopNetwork?: () => void;
  constructor(
    private readonly bridge: ElectronBridge,
    private readonly storage: FolderStorageService,
    readonly lifecycle: SyncLifecycle,
  ) {}
  getSession() {
    return this.session;
  }
  async open() {
    // 正文与翻译配置共用窗口的文档代理，由主进程访问对应资料库。
    const bridge = this.bridge;
    const documents = documentProxy(bridge.documents);
    this.stopNetwork?.();
    this.stopNetwork = watchBrowserNetwork((state) => {
      void bridge.folders.networkChanged?.(state).catch(() => undefined);
    });
    this.session = {
      libraryScope: this.storage.info.scope,
      ...folderSyncEvents(this.storage),
      webpages: {
        ...documents,
        ready: () => documents.ready?.() ?? documents.sync(),
      },
      lifecycle: this.lifecycle,
      requestSync: (reason) => {
        void (bridge.folders.requestSync?.(reason) ?? bridge.folders.syncCloud()).catch(
          () => undefined,
        );
      },
      ebooks: {
        ...documentProxy(bridge.ebooks),
        onDidChange: (listener) =>
          bridge.onChange((change) => {
            if (typeof change === 'object' && 'ebooks' in change)
              listener(change.ebooks.initialSyncComplete);
          }),
      },
    };
    return this.session;
  }
  async estimateLocalCacheBytes() {
    return this.bridge.folders.cacheBytes();
  }
  async close() {
    await this.lifecycle.flush();
    this.stopNetwork?.();
    this.stopNetwork = undefined;
    this.session = undefined;
  }
}
