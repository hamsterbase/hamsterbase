import type { MessageKey } from '@/base/locales/common/messages';
import { WEBPAGE_SORT_FIELDS, type WebpageSort, type WebpageSortField } from '@hamsterbase/domain';
import {
  ActionSheet,
  SettingsGroup,
  Sheet,
  type ActionSheetItem,
} from '@hamsterbase-modules/ui-mobile';
import { ArrowDownWideNarrow, Ellipsis, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
const SORT_LABELS: Record<WebpageSortField, MessageKey> = {
  updatedAt: 'list.sortUpdatedAt',
  importedAt: 'list.sortImportedAt',
  createdAt: 'list.sortCreatedAt',
  title: 'list.sortTitle',
  size: 'list.sortSize',
};

export interface MobileSortControlProps {
  readonly value: WebpageSort;
  readonly disabled?: boolean;
  readonly directSort?: boolean;
  readonly hideSort?: boolean;
  readonly extraItems?: readonly ActionSheetItem[];
  readonly onChange: (change: Partial<WebpageSort>) => void;
}

/** 顶栏排序入口，有其他操作时先展开菜单。 */
export function MobileSortControl({
  value,
  disabled = false,
  directSort = false,
  hideSort = false,
  extraItems,
  onChange,
}: MobileSortControlProps) {
  const [sheet, setSheet] = useState<'closed' | 'menu' | 'sort'>('closed');
  const sortOnly = directSort && !hideSort && !extraItems?.length;
  const Icon = sortOnly ? ArrowDownWideNarrow : Ellipsis;
  const menuItems: ActionSheetItem[] = [
    ...(!hideSort
      ? [
          {
            id: 'sort',
            label: localize('mobile.sort'),
            icon: <SlidersHorizontal size={17} strokeWidth={1.7} />,
            'data-testid': 'mobile-sort-menu-option',
            onSelect: () => setSheet('sort'),
          } satisfies ActionSheetItem,
        ]
      : []),
    ...(extraItems ?? []),
  ];

  return (
    <>
      <button
        type="button"
        className="m-glass m-top-action"
        disabled={disabled || menuItems.length === 0}
        aria-label={localize(sortOnly ? 'mobile.sort' : 'mobile.moreActions')}
        aria-haspopup="dialog"
        data-testid="mobile-sort-trigger"
        onClick={() => setSheet(sortOnly ? 'sort' : 'menu')}
      >
        <Icon aria-hidden size={18} strokeWidth={1.75} />
      </button>

      <ActionSheet
        open={sheet === 'menu'}
        aria-label={localize('mobile.moreActions')}
        data-testid="mobile-sort-menu-sheet"
        onClose={() => setSheet('closed')}
        items={menuItems}
      />

      <Sheet
        open={sheet === 'sort'}
        aria-label={localize('mobile.sort')}
        data-testid="mobile-sort-sheet"
        onClose={() => setSheet('closed')}
      >
        <SettingsGroup
          items={[
            {
              id: 'field',
              type: 'select',
              title: localize('list.ordering'),
              value: value.field,
              options: WEBPAGE_SORT_FIELDS.map((field) => ({
                value: field,
                label: localize(SORT_LABELS[field]),
              })),
              disabled,
              'data-testid': 'mobile-sort-field',
              onChange: (next) => {
                const field = WEBPAGE_SORT_FIELDS.find((candidate) => candidate === next);
                if (field) onChange({ field });
              },
            },
            {
              id: 'direction',
              type: 'select',
              title: localize('mobile.sortDirectionLabel'),
              value: value.direction,
              options: [
                { value: 'desc', label: localize('list.sortDesc') },
                { value: 'asc', label: localize('list.sortAsc') },
              ],
              disabled,
              'data-testid': 'mobile-sort-direction',
              onChange: (next) => onChange({ direction: next === 'asc' ? 'asc' : 'desc' }),
            },
          ]}
        />
      </Sheet>
    </>
  );
}
