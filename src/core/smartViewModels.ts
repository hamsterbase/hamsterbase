import { LoroDoc, LoroMap } from 'loro-crdt';
import { localize } from '@/base/locales/nls';
import { randomUuid } from '@/base/utils/randomUuid';
import {
  BUILTIN_WEBPAGE_FILTERS,
  isWebpageSortDirection,
  isWebpageSortField,
  normalizeWebpageSort,
  sameWebpageSort,
  type BuiltinWebpageSorts,
  type WebpageListScope,
  type WebpageSort,
  type WebpageSortDirection,
  type WebpageSortField,
} from './webpageSort';

export const SMART_VIEW_SCHEMA_VERSION = 1;
export interface SmartViewInput {
  readonly name: string;
  readonly description: string;
  readonly rule: string;
  readonly sortBy?: WebpageSortField;
  readonly sortOrder?: WebpageSortDirection;
}
export interface SmartView extends SmartViewInput {
  readonly id: string;
  readonly schemaVersion: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

function isVisibleView(entry: unknown): entry is LoroMap {
  return (
    entry instanceof LoroMap &&
    entry.get('isDeleted') !== true &&
    typeof entry.get('id') === 'string'
  );
}

function readSort(map: LoroMap): WebpageSort {
  return normalizeWebpageSort({ field: map.get('sortBy'), direction: map.get('sortOrder') });
}

export class SmartViewDocument {
  private readonly list;
  constructor(private readonly doc: LoroDoc) {
    this.list = doc.getMovableList('views');
  }
  /** 各内置列表使用独立的根 Map，两端首次设置时也能合并各自修改的字段。 */
  builtinSorts(): BuiltinWebpageSorts {
    const sorts: BuiltinWebpageSorts = {};
    for (const filter of BUILTIN_WEBPAGE_FILTERS) {
      const map = this.doc.getMap(`builtinViews.${filter}`);
      if (map.size > 0) sorts[filter] = readSort(map);
    }
    return sorts;
  }
  setSort(scope: WebpageListScope, change: Partial<WebpageSort>): void {
    const map =
      scope.kind === 'builtin'
        ? this.doc.getMap(`builtinViews.${scope.filter}`)
        : this.editable(scope.viewId).map;
    const current = readSort(map);
    const next = {
      field: isWebpageSortField(change.field) ? change.field : current.field,
      direction: isWebpageSortDirection(change.direction) ? change.direction : current.direction,
    };
    if (sameWebpageSort(current, next)) return;
    if (next.field !== current.field) map.set('sortBy', next.field);
    if (next.direction !== current.direction) map.set('sortOrder', next.direction);
    if (scope.kind === 'view') map.set('updatedAt', Date.now());
  }
  views(): SmartView[] {
    return this.list.toArray().flatMap((entry) => {
      if (!isVisibleView(entry)) return [];
      const value = entry.toJSON();
      const sortBy = isWebpageSortField(value.sortBy) ? value.sortBy : undefined;
      const sortOrder = isWebpageSortDirection(value.sortOrder) ? value.sortOrder : undefined;
      return [
        {
          id: value.id,
          name: String(value.name ?? ''),
          description: String(value.description ?? ''),
          rule: String(value.rule ?? ''),
          ...(sortBy ? { sortBy } : undefined),
          ...(sortOrder ? { sortOrder } : undefined),
          schemaVersion: Number(value.schemaVersion ?? 1),
          createdAt: Number(value.createdAt ?? 0),
          updatedAt: Number(value.updatedAt ?? 0),
        },
      ];
    });
  }
  create(input: SmartViewInput): string {
    const id = randomUuid(),
      now = Date.now();
    const map = this.list.pushContainer(new LoroMap());
    for (const [key, value] of Object.entries({
      name: input.name,
      description: input.description,
      rule: input.rule,
      id,
      schemaVersion: SMART_VIEW_SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
    }))
      map.set(key, value);
    if (isWebpageSortField(input.sortBy)) map.set('sortBy', input.sortBy);
    if (isWebpageSortDirection(input.sortOrder)) map.set('sortOrder', input.sortOrder);
    return id;
  }
  private findIndex(id: string, entries = this.list.toArray()): number {
    const index = entries.findIndex((entry) => isVisibleView(entry) && entry.get('id') === id);
    if (index < 0) throw new Error(localize('view.missing'));
    return index;
  }
  private editable(id: string, entries = this.list.toArray()) {
    const index = this.findIndex(id, entries);
    const map = entries[index] as LoroMap;
    if (Number(map.get('schemaVersion') ?? 1) > SMART_VIEW_SCHEMA_VERSION)
      throw new Error(localize('view.upgrade'));
    return { map, index };
  }
  update(id: string, patch: Partial<SmartViewInput>): void {
    const { map } = this.editable(id);
    for (const key of ['name', 'description', 'rule'] as const)
      if (patch[key] !== undefined) map.set(key, patch[key]);
    if ('sortBy' in patch) {
      if (isWebpageSortField(patch.sortBy)) map.set('sortBy', patch.sortBy);
      else map.delete('sortBy');
    }
    if ('sortOrder' in patch) {
      if (isWebpageSortDirection(patch.sortOrder)) map.set('sortOrder', patch.sortOrder);
      else map.delete('sortOrder');
    }
    map.set('updatedAt', Date.now());
  }
  delete(id: string): void {
    const map = this.list.get(this.findIndex(id)) as LoroMap;
    map.set('isDeleted', true);
  }
  move(id: string, toIndex: number): void {
    const entries = this.list.toArray();
    const { index } = this.editable(id, entries);
    // 拖拽和 Loro.move 都使用最终下标，目标可见视图的原始下标即为落点。
    const visibleIndices = entries.flatMap((entry, i) => (isVisibleView(entry) ? [i] : []));
    const target = visibleIndices[Math.max(0, Math.min(toIndex, visibleIndices.length - 1))]!;
    if (target !== index) this.list.move(index, target);
  }
}
