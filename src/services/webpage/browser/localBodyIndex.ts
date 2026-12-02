import { localize } from '@/base/locales/nls';
import type { CatalogEntry } from '@/core/documentModels';
import type { IndexedPage, LocalSearchStorage } from '@/core/localSearchStorage';
import type { LibraryDocuments, StoredSnapshot } from '@/services/synapse/common/libraryDocuments';

function extract(worker: Worker, snapshot: StoredSnapshot): Promise<string> {
  // 分块拼装或 IPC 返回的视图可能只占底层缓冲区的一段。
  const bytes = snapshot.bytes.slice().buffer;
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) =>
      data.error
        ? reject(new Error(localize('search.localPartial'), { cause: data.error }))
        : resolve(data.body);
    worker.onerror = (event) =>
      reject(new Error(localize('search.localPartial'), { cause: event.message }));
    worker.postMessage({ bytes, format: snapshot.format }, [bytes]);
  });
}

/** 每个资料库一条写入队列，扫描中的目录变更在下一轮合并。 */
export class LocalBodyIndex {
  private items: readonly CatalogEntry[] = [];
  private known?: Map<string, { asset: string; meta: string }>;
  private active = false;
  private running = false;
  private dirty = false;
  partial = false;

  constructor(
    readonly storage: LocalSearchStorage,
    private readonly snapshot: NonNullable<LibraryDocuments['localSnapshot']>,
    private readonly changed: () => void,
  ) {}

  get pending() {
    return this.running;
  }

  update(items: readonly CatalogEntry[]) {
    this.items = items;
    this.dirty = true;
    if (this.active) this.start();
  }

  activate() {
    this.active = true;
    this.start();
  }

  private start() {
    if (this.running || !this.dirty) return;
    this.running = true;
    void this.drain().finally(() => {
      this.running = false;
      if (this.dirty) this.start();
      this.changed();
    });
  }

  private async drain() {
    let worker: Worker | undefined;
    try {
      while (this.dirty) {
        this.dirty = false;
        this.partial = false;
        const items = this.items;
        if (!this.known) {
          const rows = await this.storage({ op: 'list' });
          this.known = new Map(
            rows.map(([id, asset, meta]) => [id!, { asset: asset!, meta: meta! }]),
          );
        }
        const pages = items
          .filter((item) => !item.remoteOnly && item.snapshotAssetId)
          .map(indexedPage);
        const ids = new Set<string>(pages.map((page) => page.id));
        const removed = [...this.known.keys()].filter((id) => !ids.has(id));
        if (removed.length) {
          await this.storage({ op: 'remove', ids: removed });
          for (const id of removed) this.known.delete(id);
        }
        let lastNotification = performance.now();
        for (const page of pages) {
          if (this.dirty) break;
          const previous = this.known.get(page.id);
          if (previous?.asset === page.asset) {
            if (previous.meta === page.meta) continue;
            await this.storage({ op: 'meta', ...page });
          } else {
            let body: string;
            try {
              const snapshot = await this.snapshot(page.id, page.asset);
              if (!snapshot) continue;
              if (!worker) {
                // 使用 Blob worker，支持 iOS 与 Electron 的应用自定义协议。
                const { default: SnapshotWorker } =
                  await import('@/base/webpage-reader/snapshotText.worker?worker&inline');
                worker = new SnapshotWorker();
              }
              body = await extract(worker, snapshot);
            } catch {
              this.partial = true;
              worker?.terminate();
              worker = undefined;
              continue;
            }
            await this.storage({ op: 'put', ...page, body });
          }
          this.known.set(page.id, page);
          if (performance.now() - lastNotification > 350) {
            lastNotification = performance.now();
            this.changed();
          }
        }
      }
    } catch (error) {
      this.partial = true;
      this.known = undefined;
      console.warn('本地全文索引更新失败', error);
    } finally {
      worker?.terminate();
    }
  }
}

export function indexedPage(item: CatalogEntry): IndexedPage {
  return {
    id: item.id,
    asset: item.snapshotAssetId!,
    meta: JSON.stringify([item.title, item.url, item.tags.join(' ')]),
  };
}
