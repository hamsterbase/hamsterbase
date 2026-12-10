import type { WebpageId } from '@/core/domainTypes';
import type { LibraryDocuments } from '@/services/synapse/common/libraryDocuments';

export type WebpageSyncStatus = 'idle' | 'syncing' | 'error';

/** 同步协调器向网页服务索取的能力；协调器自身不持有界面状态。 */
export interface WebpageSyncHost {
  setSyncState(status: WebpageSyncStatus, error?: string): void;
  /** 完整同步成功后校正摘要并刷新界面，返回摘要无法生成的网页数量。 */
  completeFullSync(namespace: LibraryDocuments): Promise<number>;
  reportSummaryFailures(count: number): void;
  /** 定向发布结束后刷新界面；由网页服务排入编辑队列，避免覆盖更新的编辑结果。 */
  refreshAfterPublish(namespace: LibraryDocuments, id: WebpageId): Promise<void>;
  errorMessage(error: unknown): string;
}

/**
 * 网页同步编排：完整同步去重、编辑后的单条发布合并，以及同步状态何时落定。
 * 并发状态只在这里维护，网页服务只负责界面状态与编辑队列。
 */
export class WebpageSyncCoordinator {
  private fullSync: Promise<void> | undefined;
  private paused = false;
  private readonly itemPublishes = new Map<WebpageId, { again: boolean }>();

  constructor(private readonly host: WebpageSyncHost) {}

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /** 完整同步；已有一轮在进行时复用它。暂停期间不启动新同步。 */
  sync(namespace: LibraryDocuments): Promise<void> {
    if (this.paused) return Promise.resolve();
    if (this.fullSync) return this.fullSync;
    const operation = this.performSync(namespace).finally(() => {
      if (this.fullSync === operation) this.fullSync = undefined;
    });
    this.fullSync = operation;
    return operation;
  }

  /** 等当前轮结束后再发起全量同步，覆盖请求前已保存的改动。 */
  async syncAfterCurrent(namespace: LibraryDocuments): Promise<void> {
    if (this.paused) return;
    await this.fullSync?.catch(() => undefined);
    if (this.paused) return;
    await this.sync(namespace);
  }

  /**
   * 编辑保存后立即在后台发布该 Item，不阻塞界面，发布期间显示为同步中。同一 Item 的
   * 连续编辑合并为串行的后续一轮；失败标记同步错误，未发布的版本由下次同步继续上传。
   */
  publishItem(namespace: LibraryDocuments, id: WebpageId): void {
    if (this.paused) return;
    const running = this.itemPublishes.get(id);
    if (running) {
      running.again = true;
      return;
    }
    const state = { again: false };
    this.itemPublishes.set(id, state);
    this.host.setSyncState('syncing');
    void (async () => {
      let failure: string | undefined;
      try {
        do {
          state.again = false;
          if (this.paused) break;
          await namespace.sync({ kind: 'item', id });
        } while (state.again && !this.paused);
      } catch (error) {
        failure = this.host.errorMessage(error);
      }
      this.itemPublishes.delete(id);
      // 定向同步会合并其他设备的改动，需要刷新界面。
      await this.host.refreshAfterPublish(namespace, id).catch(() => undefined);
      if (failure) this.host.setSyncState('error', failure);
      else this.host.setSyncState(this.busy() ? 'syncing' : 'idle');
    })();
  }

  private busy(): boolean {
    return this.fullSync !== undefined || this.itemPublishes.size > 0;
  }

  private async performSync(namespace: LibraryDocuments): Promise<void> {
    this.host.setSyncState('syncing');
    try {
      await namespace.sync();
      const failed = await this.host.completeFullSync(namespace);
      this.host.setSyncState(this.itemPublishes.size > 0 ? 'syncing' : 'idle');
      if (failed > 0) this.host.reportSummaryFailures(failed);
    } catch (error) {
      this.host.setSyncState('error', this.host.errorMessage(error));
      throw error;
    }
  }
}
