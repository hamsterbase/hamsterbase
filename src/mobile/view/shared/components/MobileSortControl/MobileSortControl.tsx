import { ActionSheet, SettingsGroup, Sheet, type ActionSheetItem } from '@hamsterbase/ui/mobile';
import { Ellipsis, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { localize, type MessageKey } from '@/base/locales/nls';
import { WEBPAGE_SORT_FIELDS, type WebpageSort, type WebpageSortField } from '@/core/webpageSort';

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
  readonly hideSort?: boolean;
  readonly extraItems?: readonly ActionSheetItem[];
  readonly onChange: (change: Partial<WebpageSort>) => void;
}

/** 移动端页面右上角圆形「更多」按钮：菜单进入排序面板，再以单选弹窗切换排序方式与方向。 */
export function MobileSortControl({
  value,
  disabled = false,
  hideSort = false,
  extraItems,
  onChange,
}: MobileSortControlProps) {
  const [sheet, setSheet] = useState<'closed' | 'menu' | 'sort'>('closed');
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
        aria-label={localize('mobile.moreActions')}
        aria-haspopup="dialog"
        data-testid="mobile-sort-trigger"
        onClick={() => setSheet('menu')}
      >
        <Ellipsis aria-hidden size={18} strokeWidth={1.75} />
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
