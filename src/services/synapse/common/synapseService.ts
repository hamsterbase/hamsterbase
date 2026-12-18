import { createDecorator } from '@hamsterbase/foundation/instantiation';
import type { Event } from '@hamsterbase/foundation/event';
import type {
  DocumentChangeScope,
  SyncLifecycle,
  SyncState,
  SyncTrigger,
} from '@hamsterbase/domain';
import type {
  FolderSyncState,
  BrowserStorageConnection,
  FolderStorageConnection,
  EbookDocuments,
  LibraryDocuments,
} from '@hamsterbase/library';

export interface SynapseSession {
  /** 只有需要直接上传原件的资料库才跟随网络中断，本地文件夹可离线导入。 */
  readonly uploadSignal?: () => AbortSignal;
  readonly libraryScope: string;
  readonly webpages: LibraryDocuments;
  readonly ebooks?: EbookDocuments;
  readonly onSyncStateChange?: (
    listener: (state: {
      readonly activity: SyncState['activity'];
      readonly error?: Error | string;
      readonly failedWebpageIds?: readonly string[];
    }) => void,
  ) => () => void;
  readonly onDocumentsChanged?: (listener: (scope: DocumentChangeScope) => void) => () => void;
  readonly lifecycle: SyncLifecycle;
  requestSync(reason?: SyncTrigger): void;
}

/** 文件夹连接配置的错误也要展示。主进程的通知仅包含可跨进程传输的状态。 */
export function folderSyncEvents(source: {
  readonly syncState: FolderSyncState;
  readonly onDidChange: Event<void>;
  readonly onDocumentsChanged: Event<DocumentChangeScope>;
}): Required<Pick<SynapseSession, 'onSyncStateChange' | 'onDocumentsChanged'>> {
  return {
    onDocumentsChanged(listener) {
      const subscription = source.onDocumentsChanged(listener);
      return () => subscription.dispose();
    },
    onSyncStateChange(listener) {
      const send = () => {
        const { status, error, failedWebpageIds } = source.syncState;
        listener({
          // 纯本地库的传输状态始终为 local，摘要或格式错误仍须单独显示。
          activity:
            status === 'error' || error ? 'error' : status === 'syncing' ? 'syncing' : 'idle',
          error,
          failedWebpageIds,
        });
      };
      send();
      const subscription = source.onDidChange(send);
      return () => subscription.dispose();
    },
  };
}

export type OpenSynapseRequest =
  | {
      readonly storage: BrowserStorageConnection;
      readonly recoveryPhrase: string;
      readonly libraryScope?: string;
    }
  | { readonly storage: FolderStorageConnection; readonly recoveryPhrase?: never };

export interface CreateSynapseRequest {
  readonly storage: BrowserStorageConnection;
}

export interface CreateSynapseResult {
  readonly libraryScope: string;
  readonly recoveryPhrase: string;
}

export interface SynapseService {
  readonly _serviceBrand: undefined;
  getSession(): SynapseSession | undefined;
  create?(request: CreateSynapseRequest): Promise<CreateSynapseResult>;
  open(request: OpenSynapseRequest): Promise<SynapseSession>;
  estimateLocalCacheBytes(signal: AbortSignal): Promise<number | undefined>;
  close(): Promise<void>;
}

export const ISynapseService = createDecorator<SynapseService>('hamsterbase.synapseService');
