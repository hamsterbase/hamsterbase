import type { EbookRepositoryPort } from '@hamsterbase/domain';

/** 电子书独立 namespace 的数据操作。Web 直接调用，Electron 经 IPC 传输相同的参数和结果。 */
export interface EbookDocuments extends Omit<EbookRepositoryPort, 'onDidChange'> {
  sync(): Promise<void>;
  onDidChange?(listener: (initialSyncComplete?: boolean) => void): () => void;
}
