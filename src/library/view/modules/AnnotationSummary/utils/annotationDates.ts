import { localize } from '@/base/locales/nls';
import type { AnnotationSortField, GlobalAnnotationEntry } from '@/core/annotationSort';

export interface AnnotationDayGroup {
  readonly key: string;
  readonly label: string;
  readonly subLabel: string;
  readonly items: readonly GlobalAnnotationEntry[];
}

function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function isSameCalendarDay(left: number, right: number): boolean {
  return dayKey(left) === dayKey(right);
}

export function formatAnnotationDayLabel(
  timestamp: number,
  locale: string,
  now = Date.now(),
): string {
  if (isSameCalendarDay(timestamp, now)) return localize('annotations.today');
  if (isSameCalendarDay(timestamp, now - 86_400_000)) return localize('annotations.yesterday');
  const date = new Date(timestamp);
  const currentYear = new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    ...(date.getFullYear() !== currentYear ? { year: 'numeric' } : undefined),
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatAnnotationDaySubLabel(
  timestamp: number,
  locale: string,
  now = Date.now(),
): string {
  const date = new Date(timestamp);
  if (isSameCalendarDay(timestamp, now) || isSameCalendarDay(timestamp, now - 86_400_000)) {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date);
  }
  return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
}

export function formatAnnotationClock(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(timestamp));
}

export function groupAnnotationsByDay(
  entries: readonly GlobalAnnotationEntry[],
  field: AnnotationSortField,
  locale: string,
  now = Date.now(),
): AnnotationDayGroup[] {
  const groups: {
    readonly key: string;
    readonly timestamp: number;
    readonly items: GlobalAnnotationEntry[];
  }[] = [];
  for (const entry of entries) {
    const timestamp = entry.annotation[field];
    const key = dayKey(timestamp);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, timestamp, items: [] };
      groups.push(group);
    }
    group.items.push(entry);
  }
  return groups.map((group) => ({
    key: group.key,
    label: formatAnnotationDayLabel(group.timestamp, locale, now),
    subLabel: formatAnnotationDaySubLabel(group.timestamp, locale, now),
    items: group.items,
  }));
}
