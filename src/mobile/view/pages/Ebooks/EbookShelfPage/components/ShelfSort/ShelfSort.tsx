import {
  EBOOK_SHELF_SORT_FIELDS,
  isEbookShelfSortField,
  type EbookShelfSort,
} from '@hamsterbase/domain';
import { SettingsGroup, Sheet } from '@hamsterbase-modules/ui-mobile';
import { localize } from '@/base/locales/nls';
const labels = {
  recent: 'ebook.sortRecent',
  title: 'ebook.infoTitle',
  importedAt: 'list.sortImportedAt',
  progress: 'ebook.sortProgress',
} as const;

export function ShelfSort({
  sort,
  change,
  close,
}: {
  sort: EbookShelfSort;
  change: (patch: Partial<EbookShelfSort>) => void;
  close(): void;
}) {
  return (
    <Sheet
      open
      title={localize('mobile.sort')}
      closeLabel={localize('common.close')}
      onClose={close}
    >
      <SettingsGroup
        items={[
          {
            id: 'field',
            type: 'select',
            title: localize('list.ordering'),
            value: sort.field,
            options: EBOOK_SHELF_SORT_FIELDS.map((field) => ({
              value: field,
              label: localize(labels[field]),
            })),
            onChange: (field) => {
              if (isEbookShelfSortField(field)) change({ field });
            },
          },
          {
            id: 'direction',
            type: 'select',
            title: localize('mobile.sortDirectionLabel'),
            value: sort.direction,
            options: [
              { value: 'desc', label: localize('list.sortDesc') },
              { value: 'asc', label: localize('list.sortAsc') },
            ],
            onChange: (direction) => change({ direction: direction === 'asc' ? 'asc' : 'desc' }),
          },
        ]}
      />
    </Sheet>
  );
}
