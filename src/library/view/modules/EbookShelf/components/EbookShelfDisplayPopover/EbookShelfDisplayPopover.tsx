import {
  EBOOK_SHELF_SORT_FIELDS,
  isEbookShelfSortField,
  type EbookShelfSort,
  type EbookShelfSortField,
} from '@hamsterbase/domain';
import '@/library/view/shared/styles/displayPopover.css';
import { IconButton, Popover, Select, type SelectOption } from '@hamsterbase-modules/ui';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
const SORT_FIELD_LABELS = {
  recent: 'ebook.sortRecent',
  importedAt: 'list.sortImportedAt',
  title: 'list.sortTitle',
  progress: 'ebook.sortProgress',
} as const satisfies Record<EbookShelfSortField, string>;

/** 书架头部的显示与排序浮层，与网页列表同款：排序方向切换 + 排序字段选择。 */
export function EbookShelfDisplayPopover({
  sort,
  onSortChange,
}: {
  readonly sort: EbookShelfSort;
  readonly onSortChange: (change: Partial<EbookShelfSort>) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = localize('list.displayOptions');
  const options: SelectOption[] = EBOOK_SHELF_SORT_FIELDS.map((field) => ({
    value: field,
    label: localize(SORT_FIELD_LABELS[field]),
  }));
  const directionLabel = localize(sort.direction === 'desc' ? 'list.sortDesc' : 'list.sortAsc');
  const toggleLabel = localize('list.sortDirection', { direction: directionLabel });

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      offset={6}
      aria-label={label}
      className="hb-list-display-popover"
      trigger={
        <IconButton
          size="sm"
          variant="ghost"
          pressed={open}
          title={label}
          aria-label={label}
          data-testid="ebook-shelf-display"
        >
          <Settings2 aria-hidden size={14} strokeWidth={1.5} />
        </IconButton>
      }
    >
      <div className="hb-list-display-row">
        <span className="hb-list-display-label">{localize('list.ordering')}</span>
        <div className="inline-flex min-w-0 items-center gap-1">
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={toggleLabel}
            title={toggleLabel}
            onClick={() => onSortChange({ direction: sort.direction === 'desc' ? 'asc' : 'desc' })}
          >
            {sort.direction === 'desc' ? (
              <ArrowDownWideNarrow aria-hidden size={14} strokeWidth={1.5} />
            ) : (
              <ArrowUpNarrowWide aria-hidden size={14} strokeWidth={1.5} />
            )}
          </IconButton>
          <Select
            size="small"
            aria-label={localize('list.ordering')}
            options={options}
            value={sort.field}
            onValueChange={(next) => {
              if (isEbookShelfSortField(next)) onSortChange({ field: next });
            }}
          />
        </div>
      </div>
    </Popover>
  );
}
