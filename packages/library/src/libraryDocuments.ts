import type { WebpageRepositoryPort } from '@hamsterbase/domain';
import type { LocalSearchStorage } from './core/localSearchStorage';

/** 稳定的数据操作。Web 直接调用，Electron 经 IPC 传输相同的参数和结果。 */
export interface LibraryDocuments extends Omit<WebpageRepositoryPort, 'ready' | 'download'> {
  searchIndex?: LocalSearchStorage;
  ready(): Promise<void>;
}
