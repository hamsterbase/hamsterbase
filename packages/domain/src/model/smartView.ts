import { LoroDoc, LoroMap } from 'loro-crdt';
import { defaultGenerateId, defaultNow, defaultTranslate, type DomainClock } from '../ports';
import { DomainError } from './errors';
import type { CatalogEntry, WebpageAnnotation } from './webpage';
import type { WebpageId } from './ids';

export const BUILTIN_WEBPAGE_FILTERS = Object.freeze(['all', 'unread', 'favorites'] as const);
export type BuiltinWebpageFilter = (typeof BUILTIN_WEBPAGE_FILTERS)[number];
export type WebpageListScope =
  | { kind: 'builtin'; filter: BuiltinWebpageFilter }
  | { kind: 'view'; viewId: string };

export type WebpageSortField = 'updatedAt' | 'importedAt' | 'createdAt' | 'title' | 'size';
export type WebpageSortDirection = 'asc' | 'desc';

export interface WebpageSort {
  readonly field: WebpageSortField;
  readonly direction: WebpageSortDirection;
}

export type BuiltinWebpageSorts = Partial<Record<BuiltinWebpageFilter, WebpageSort>>;

export const WEBPAGE_SORT_FIELDS: readonly WebpageSortField[] = Object.freeze([
  'updatedAt',
  'importedAt',
  'createdAt',
  'title',
  'size',
]);

export const DEFAULT_WEBPAGE_SORT: WebpageSort = Object.freeze({
  field: 'updatedAt',
  direction: 'desc',
});

export function isWebpageSortField(value: unknown): value is WebpageSortField {
  return typeof value === 'string' && WEBPAGE_SORT_FIELDS.includes(value as WebpageSortField);
}

export function isWebpageSortDirection(value: unknown): value is WebpageSortDirection {
  return value === 'asc' || value === 'desc';
}

export function normalizeWebpageSort(
  input?: { readonly field?: unknown; readonly direction?: unknown } | null,
): WebpageSort {
  return {
    field: isWebpageSortField(input?.field) ? input.field : DEFAULT_WEBPAGE_SORT.field,
    direction: isWebpageSortDirection(input?.direction)
      ? input.direction
      : DEFAULT_WEBPAGE_SORT.direction,
  };
}

export function sameWebpageSort(left: WebpageSort, right: WebpageSort): boolean {
  return left.field === right.field && left.direction === right.direction;
}

export function webpageSortKey(sort: WebpageSort): string {
  return `${sort.field}:${sort.direction}`;
}

export function compareCatalogEntries(
  left: CatalogEntry,
  right: CatalogEntry,
  sort: WebpageSort,
): number {
  const factor = sort.direction === 'asc' ? 1 : -1;
  const diff =
    sort.field === 'title'
      ? left.title.localeCompare(right.title, undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      : left[sort.field] - right[sort.field];
  return diff !== 0 ? diff * factor : left.id.localeCompare(right.id);
}

export function sortCatalogEntries(
  items: readonly CatalogEntry[],
  sort: WebpageSort,
): CatalogEntry[] {
  const copy = [...items];
  // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
  copy.sort((left, right) => compareCatalogEntries(left, right, sort));
  return copy;
}

export type AnnotationGroupBy = 'webpage' | 'time';
export type AnnotationSortField = 'createdAt' | 'updatedAt';
export type AnnotationSortDirection = 'asc' | 'desc';

export interface AnnotationSort {
  readonly field: AnnotationSortField;
  readonly direction: AnnotationSortDirection;
}

export interface WebpageAnnotationCollection {
  readonly webpageId: WebpageId;
  readonly annotations: readonly WebpageAnnotation[];
}

export interface GlobalAnnotationEntry {
  readonly webpage: CatalogEntry;
  readonly annotation: WebpageAnnotation;
}

export interface WebpageAnnotationGroup {
  readonly webpage: CatalogEntry;
  readonly annotations: readonly WebpageAnnotation[];
  readonly sortTimestamp: number;
}

export const ANNOTATION_SORT_FIELDS: readonly AnnotationSortField[] = Object.freeze([
  'createdAt',
  'updatedAt',
]);

export const DEFAULT_ANNOTATION_SORT: AnnotationSort = Object.freeze({
  field: 'createdAt',
  direction: 'desc',
});

export function isAnnotationSortField(value: unknown): value is AnnotationSortField {
  return typeof value === 'string' && ANNOTATION_SORT_FIELDS.includes(value as AnnotationSortField);
}

export function isAnnotationSortDirection(value: unknown): value is AnnotationSortDirection {
  return value === 'asc' || value === 'desc';
}

export function normalizeAnnotationSort(
  input?: { readonly field?: unknown; readonly direction?: unknown } | null,
): AnnotationSort {
  return {
    field: isAnnotationSortField(input?.field) ? input.field : DEFAULT_ANNOTATION_SORT.field,
    direction: isAnnotationSortDirection(input?.direction)
      ? input.direction
      : DEFAULT_ANNOTATION_SORT.direction,
  };
}

export function compareAnnotations(
  left: Pick<WebpageAnnotation, 'id' | 'createdAt' | 'updatedAt'>,
  right: Pick<WebpageAnnotation, 'id' | 'createdAt' | 'updatedAt'>,
  sort: AnnotationSort,
): number {
  const factor = sort.direction === 'asc' ? 1 : -1;
  const diff = left[sort.field] - right[sort.field];
  if (diff !== 0) return diff * factor;
  const fallback = left.createdAt - right.createdAt;
  if (fallback !== 0) return fallback * factor;
  return left.id.localeCompare(right.id);
}

export function sortGlobalAnnotations(
  entries: readonly GlobalAnnotationEntry[],
  sort: AnnotationSort,
): GlobalAnnotationEntry[] {
  const copy = [...entries];
  // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
  copy.sort(
    (left, right) =>
      compareAnnotations(left.annotation, right.annotation, sort) ||
      left.webpage.id.localeCompare(right.webpage.id),
  );
  return copy;
}

export function groupGlobalAnnotationsByWebpage(
  entries: readonly GlobalAnnotationEntry[],
  sort: AnnotationSort,
): WebpageAnnotationGroup[] {
  const byWebpage = new Map<
    WebpageId,
    { readonly webpage: CatalogEntry; readonly list: WebpageAnnotation[] }
  >();
  for (const entry of entries) {
    let bucket = byWebpage.get(entry.webpage.id);
    if (!bucket) {
      bucket = { webpage: entry.webpage, list: [] };
      byWebpage.set(entry.webpage.id, bucket);
    }
    bucket.list.push(entry.annotation);
  }
  const factor = sort.direction === 'asc' ? 1 : -1;
  const groups: WebpageAnnotationGroup[] = [];
  for (const { webpage, list } of byWebpage.values()) {
    // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
    list.sort((left, right) => compareAnnotations(left, right, sort));
    const sortTimestamp = list[0]![sort.field];
    groups.push({ webpage, annotations: list, sortTimestamp });
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- Array#toSorted 不在当前 ES2022 lib 中。
  groups.sort((left, right) => {
    const diff = left.sortTimestamp - right.sortTimestamp;
    if (diff !== 0) return diff * factor;
    return left.webpage.id.localeCompare(right.webpage.id);
  });
  return groups;
}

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

export type ViewEdit =
  | { kind: 'create'; input: SmartViewInput }
  | { kind: 'update'; id: string; patch: Partial<SmartViewInput> }
  | { kind: 'move'; id: string; index: number }
  | { kind: 'delete'; id: string }
  | { kind: 'sort'; scope: WebpageListScope; change: Partial<WebpageSort> };

export interface ViewData {
  readonly views: readonly SmartView[];
  readonly builtinSorts: BuiltinWebpageSorts;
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

const DEFAULT_CLOCK: DomainClock = Object.freeze({
  generateId: defaultGenerateId,
  now: defaultNow,
  translate: defaultTranslate,
});

export class SmartViewDocument {
  private readonly list;
  constructor(
    private readonly doc: LoroDoc,
    private readonly clock: DomainClock = DEFAULT_CLOCK,
  ) {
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
    if (scope.kind === 'view') map.set('updatedAt', this.clock.now());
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
    const id = this.clock.generateId();
    const now = this.clock.now();
    const map = this.list.pushContainer(new LoroMap());
    for (const [key, value] of Object.entries({
      name: input.name,
      description: input.description,
      rule: input.rule,
      id,
      schemaVersion: SMART_VIEW_SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
    })) {
      map.set(key, value);
    }
    if (isWebpageSortField(input.sortBy)) map.set('sortBy', input.sortBy);
    if (isWebpageSortDirection(input.sortOrder)) map.set('sortOrder', input.sortOrder);
    return id;
  }

  private findIndex(id: string, entries = this.list.toArray()): number {
    const index = entries.findIndex((entry) => isVisibleView(entry) && entry.get('id') === id);
    if (index < 0) throw new DomainError('view.missing', undefined, this.clock.translate);
    return index;
  }

  private editable(id: string, entries = this.list.toArray()) {
    const index = this.findIndex(id, entries);
    const map = entries[index] as LoroMap;
    if (Number(map.get('schemaVersion') ?? 1) > SMART_VIEW_SCHEMA_VERSION) {
      throw new DomainError('view.upgrade', undefined, this.clock.translate);
    }
    return { map, index };
  }

  update(id: string, patch: Partial<SmartViewInput>): void {
    const { map } = this.editable(id);
    for (const key of ['name', 'description', 'rule'] as const) {
      if (patch[key] !== undefined) map.set(key, patch[key]);
    }
    if ('sortBy' in patch) {
      if (isWebpageSortField(patch.sortBy)) map.set('sortBy', patch.sortBy);
      else map.delete('sortBy');
    }
    if ('sortOrder' in patch) {
      if (isWebpageSortDirection(patch.sortOrder)) map.set('sortOrder', patch.sortOrder);
      else map.delete('sortOrder');
    }
    map.set('updatedAt', this.clock.now());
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
