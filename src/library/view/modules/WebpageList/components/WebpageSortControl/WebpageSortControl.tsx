import {
  isWebpageSortField,
  WEBPAGE_SORT_FIELDS,
  type WebpageSort,
  type WebpageSortField,
} from '@hamsterbase/domain';
import { IconButton, Select, type SelectOption } from '@hamsterbase-modules/ui';
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { localize } from '@/base/locales/nls';
const SORT_FIELD_LABELS = {
  updatedAt: 'list.sortUpdatedAt',
  importedAt: 'list.sortImportedAt',
  createdAt: 'list.sortCreatedAt',
  title: 'list.sortTitle',
  size: 'list.sortSize',
} as const satisfies Record<WebpageSortField, string>;

/** 网页列表排序控件：排序方向切换 + 排序字段选择器。 */
export function WebpageSortControl({
  value,
  disabled = false,
  size = 'small',
  onChange,
}: {
  readonly value: WebpageSort;
  readonly disabled?: boolean;
  readonly size?: 'small' | 'default';
  readonly onChange: (change: Partial<WebpageSort>) => void;
}) {
  const options: SelectOption[] = WEBPAGE_SORT_FIELDS.map((field) => ({
    value: field,
    label: localize(SORT_FIELD_LABELS[field]),
  }));
  const directionLabel = localize(value.direction === 'desc' ? 'list.sortDesc' : 'list.sortAsc');
  const toggleLabel = localize('list.sortDirection', { direction: directionLabel });
  const iconButtonSize = size === 'small' ? 'sm' : 'md';

  return (
    <div className="inline-flex min-w-0 items-center gap-1">
      <IconButton
        variant="ghost"
        size={iconButtonSize}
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
        size={size}
        disabled={disabled}
        aria-label={localize('list.ordering')}
        options={options}
        value={value.field}
        onValueChange={(next) => {
          if (isWebpageSortField(next)) {
            onChange({ field: next });
          }
        }}
      />
    </div>
  );
}
