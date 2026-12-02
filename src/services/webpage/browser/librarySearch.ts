import { Emitter } from '@hamsterbase/foundation/event';
import type { CatalogEntry } from '@/core/documentModels';
import type { SearchIndexRows } from '@/core/localSearchStorage';
import { WebpageSearchIndex } from '@/core/webpageSearch';
import type { LibraryDocuments } from '@/services/synapse/common/libraryDocuments';
import type { WebpageSearchResults, WebpageSearchHit } from '../common/webpageService';
import { indexedPage, LocalBodyIndex } from './localBodyIndex';

const limit = 50;
export class LibrarySearch {
  private readonly changes = new Emitter<void>();
  readonly onDidChange = this.changes.event;
  private catalog: readonly CatalogEntry[] = [];
  private byId = new Map<string, CatalogEntry>();
  private metadata?: WebpageSearchIndex;
  private body?: LocalBodyIndex;
  private query = '';
  private revision = 0;
  private completed = -1;
  private searching = false;
  private failed = false;
  private rows: SearchIndexRows = [];

  update(namespace: LibraryDocuments, items: readonly CatalogEntry[]) {
    this.catalog = items;
    this.metadata = undefined;
    this.byId = new Map(items.map((item) => [item.id, item]));
    if (!this.body && namespace.searchIndex && namespace.localSnapshot) {
      this.body = new LocalBodyIndex(namespace.searchIndex, namespace.localSnapshot, () => {
        this.revision++;
        this.scheduleQuery();
        this.changes.fire();
      });
    }
    this.body?.update(items);
  }

  search(input: string): WebpageSearchResults {
    this.metadata ??= new WebpageSearchIndex(this.catalog);
    const results = new Map<string, WebpageSearchHit>(
      this.metadata.search(input, limit).map((item) => [item.id, item]),
    );
    // jieba_query 接收普通文字，FTS 运算符和标点不进入查询表达式。
    const query = input
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
      .trim()
      .slice(0, 512);
    if (query !== this.query) {
      this.query = query;
      this.revision++;
      this.rows = [];
      this.failed = false;
    }
    if (query && this.body) {
      this.body.activate();
      this.scheduleQuery();
      for (const [id, asset, meta, snippet] of this.rows) {
        const item = this.byId.get(id!);
        if (
          item &&
          !item.remoteOnly &&
          item.snapshotAssetId === asset &&
          indexedPage(item).meta === meta
        )
          results.set(item.id, { ...item, snippet });
      }
    }
    return {
      items: [...results.values()].slice(0, limit),
      pending: Boolean(query && this.body && (this.searching || this.body.pending)),
      partial: Boolean(query && (this.failed || this.body?.partial)),
      supportsBody: Boolean(this.body),
    };
  }

  private scheduleQuery() {
    if (!this.query || !this.body || this.searching || this.completed === this.revision) return;
    const revision = this.revision;
    const query = this.query;
    this.searching = true;
    void this.body
      .storage({ op: 'find', query })
      .then((rows) => {
        if (this.query === query) {
          this.rows = rows;
          this.failed = false;
        }
      })
      .catch(() => {
        if (this.query === query) this.failed = true;
      })
      .finally(() => {
        this.completed = revision;
        this.searching = false;
        this.scheduleQuery();
        this.changes.fire();
      });
  }
}
