import {
  ANNOTATION_SORT_FIELDS,
  isAnnotationSortField,
  type AnnotationSort,
  type AnnotationSortField,
} from '@hamsterbase/domain';
import { IconButton, Select, type SelectOption } from '@hamsterbase-modules/ui';
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { localize } from '@/base/locales/nls';
const SORT_FIELD_LABELS = {
  createdAt: 'annotations.sortCreatedAt',
  updatedAt: 'annotations.sortUpdatedAt',
} as const satisfies Record<AnnotationSortField, string>;

export function AnnotationSortControl({
  value,
  disabled = false,
  onChange,
}: {
  readonly value: AnnotationSort;
  readonly disabled?: boolean;
  readonly onChange: (change: Partial<AnnotationSort>) => void;
}) {
  const options: SelectOption[] = ANNOTATION_SORT_FIELDS.map((field) => ({
    value: field,
    label: localize(SORT_FIELD_LABELS[field]),
  }));
  const directionLabel = localize(value.direction === 'desc' ? 'list.sortDesc' : 'list.sortAsc');
  const toggleLabel = localize('list.sortDirection', { direction: directionLabel });

  return (
    <div className="inline-flex min-w-0 items-center gap-1">
      <IconButton
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-label={toggleLabel}
        title={toggleLabel}
        onClick={() => onChange({ direction: value.direction === 'desc' ? 'asc' : 'desc' })}
      >
        {value.direction === 'desc' ? (
          <ArrowDownWideNarrow aria-hidden size={14} strokeWidth={1.5} />
        ) : (
          <ArrowUpNarrowWide aria-hidden size={14} strokeWidth={1.5} />
        )}
      </IconButton>
      <Select
        size="small"
        disabled={disabled}
        aria-label={localize('list.ordering')}
        options={options}
        value={value.field}
        onValueChange={(next) => {
          if (isAnnotationSortField(next)) {
            onChange({ field: next });
          }
        }}
      />
    </div>
  );
}
