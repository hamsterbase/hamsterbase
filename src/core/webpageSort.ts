import type { CatalogEntry } from './documentModels';

export const BUILTIN_WEBPAGE_FILTERS = ['all', 'unread', 'favorites'] as const;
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

export const WEBPAGE_SORT_FIELDS: readonly WebpageSortField[] = [
  'updatedAt',
  'importedAt',
  'createdAt',
  'title',
  'size',
];

export const DEFAULT_WEBPAGE_SORT: WebpageSort = {
  field: 'updatedAt',
  direction: 'desc',
};

const SORT_FIELD_SET = new Set<string>(WEBPAGE_SORT_FIELDS);

export function isWebpageSortField(value: unknown): value is WebpageSortField {
  return typeof value === 'string' && SORT_FIELD_SET.has(value);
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
  let diff = 0;
  if (sort.field === 'title') {
    diff = left.title.localeCompare(right.title, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  } else {
    diff = left[sort.field] - right[sort.field];
  }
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
