import { Ellipsis, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { localize, type MessageKey } from '@/base/locales/nls';
import {
  WEBPAGE_SORT_FIELDS,
  type WebpageSort,
  type WebpageSortDirection,
  type WebpageSortField,
} from '@/core/webpageSort';
import {
  MobileSelectDialog,
  type MobileSelectOption,
} from '../MobileSelectDialog/MobileSelectDialog';
import { MobileSheet } from '../MobileSheet/MobileSheet';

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
  readonly onChange: (change: Partial<WebpageSort>) => void;
}

/** 移动端页面右上角圆形「更多」按钮：菜单进入排序面板，再以双三角行打开单选弹窗切换排序方式与方向。 */
export function MobileSortControl({ value, disabled = false, onChange }: MobileSortControlProps) {
  const [sheet, setSheet] = useState<'closed' | 'menu' | 'sort'>('closed');

  const fieldOptions: readonly MobileSelectOption<WebpageSortField>[] = WEBPAGE_SORT_FIELDS.map(
    (field) => ({
      value: field,
      label: localize(SORT_LABELS[field]),
    }),
  );

  const directionOptions: readonly MobileSelectOption<WebpageSortDirection>[] = [
    { value: 'desc', label: localize('list.sortDesc') },
    { value: 'asc', label: localize('list.sortAsc') },
  ];

  return (
    <>
      <button
        type="button"
        className="m-glass m-top-action"
        disabled={disabled}
        aria-label={localize('mobile.moreActions')}
        aria-haspopup="dialog"
        data-testid="mobile-sort-trigger"
        onClick={() => setSheet('menu')}
      >
        <Ellipsis aria-hidden size={18} strokeWidth={1.75} />
      </button>

      <MobileSheet
        open={sheet === 'menu'}
        label={localize('mobile.moreActions')}
        testId="mobile-sort-menu-sheet"
        onClose={() => setSheet('closed')}
      >
        <div className="m-sheet-group">
          <button
            type="button"
            className="m-sheet-action"
            data-testid="mobile-sort-menu-option"
            onClick={() => setSheet('sort')}
          >
            <span>{localize('mobile.sort')}</span>
            <SlidersHorizontal aria-hidden size={17} strokeWidth={1.7} className="m-sheet-icon" />
          </button>
        </div>
      </MobileSheet>

      <MobileSheet
        open={sheet === 'sort'}
        label={localize('mobile.sort')}
        testId="mobile-sort-sheet"
        onClose={() => setSheet('closed')}
      >
        <div className="m-sheet-group">
          <MobileSelectDialog
            variant="sheet-row"
            label={localize('list.ordering')}
            value={value.field}
            options={fieldOptions}
            disabled={disabled}
            testId="mobile-sort-field"
            dialogTestId="mobile-sort-field-dialog"
            onChange={(field) => onChange({ field })}
          />
          <MobileSelectDialog
            variant="sheet-row"
            label={localize('mobile.sortDirectionLabel')}
            value={value.direction}
            options={directionOptions}
            disabled={disabled}
            testId="mobile-sort-direction"
            dialogTestId="mobile-sort-direction-dialog"
            onChange={(direction) => onChange({ direction })}
          />
        </div>
      </MobileSheet>
    </>
  );
}
