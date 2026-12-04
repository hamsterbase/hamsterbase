import type { CatalogEntry } from '@/core/documentModels';
import { sameWebpageSort, sortCatalogEntries, type WebpageSort } from '@/core/webpageSort';
import { isToRead } from './webpageRules';

/** 一次待读浏览按进入时的顺序保留成员。暂存已删除行的排序值，供撤销恢复。 */
export class ToReadSnapshot {
  private rows: CatalogEntry[];

  constructor(
    items: readonly CatalogEntry[],
    private sort: WebpageSort,
    currentId?: string,
  ) {
    const now = Date.now();
    this.rows = sortCatalogEntries(
      items.filter((item) => isToRead(item, now) || item.id === currentId),
      sort,
    );
  }

  contains(id: string): boolean {
    return this.rows.some((item) => item.id === id);
  }

  update(items: readonly CatalogEntry[], sort: WebpageSort, removeRead = false): CatalogEntry[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    this.rows = this.rows.map((row) => byId.get(row.id) ?? row);
    if (removeRead) this.rows = this.rows.filter((row) => !row.isRead);
    if (!sameWebpageSort(this.sort, sort)) {
      this.sort = sort;
      this.rows = sortCatalogEntries(this.rows, sort);
    }
    return this.rows.filter((row) => byId.has(row.id));
  }
}
