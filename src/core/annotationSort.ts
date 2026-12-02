import type { CatalogEntry, WebpageAnnotation } from './documentModels';
import type { WebpageId } from './domainTypes';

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

export const ANNOTATION_SORT_FIELDS: readonly AnnotationSortField[] = ['createdAt', 'updatedAt'];

export const DEFAULT_ANNOTATION_SORT: AnnotationSort = {
  field: 'createdAt',
  direction: 'desc',
};

const SORT_FIELD_SET = new Set<string>(ANNOTATION_SORT_FIELDS);

export function isAnnotationSortField(value: unknown): value is AnnotationSortField {
  return typeof value === 'string' && SORT_FIELD_SET.has(value);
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
  left: WebpageAnnotation,
  right: WebpageAnnotation,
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
