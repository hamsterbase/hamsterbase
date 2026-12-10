import { useSortable } from '@dnd-kit/react/sortable';
import { ChevronRight, GripVertical, Layers2 } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { localize } from '@/base/locales/nls';
import type { SmartView } from '@/core/smartViewModels';
import { mobileViewEditPath } from '@/mobile/services/routes/mobileRoutes';

export interface MobileSortableViewItemProps {
  readonly view: SmartView;
  readonly index: number;
  readonly label: string;
  readonly editable: boolean;
  readonly canDrag: boolean;
  readonly onReorderKeyDown: (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    viewId: string,
  ) => void;
}

/** 资料库「视图」编辑态可排序行：左侧进入编辑页，右侧拖拽手柄接入 @dnd-kit/react。 */
export function MobileSortableViewItem({
  view,
  index,
  label,
  editable,
  canDrag,
  onReorderKeyDown,
}: MobileSortableViewItemProps) {
  const { ref, handleRef } = useSortable({
    id: view.id,
    index,
    disabled: { draggable: !canDrag },
  });

  return (
    <li ref={ref} className="m-view-edit-item" data-testid="mobile-view-edit-item">
      {editable ? (
        <Link
          to={mobileViewEditPath(view.id)}
          draggable={false}
          className="m-nav-row m-view-edit-link"
          data-testid="mobile-view-edit-row"
        >
          <span className="m-nav-row-icon" aria-hidden>
            <Layers2 size={18} strokeWidth={1.65} />
          </span>
          <div className="m-nav-row-body">
            <div className="m-nav-row-title">{label}</div>
          </div>
          <span className="m-nav-row-trailing" aria-hidden>
            <ChevronRight size={16} strokeWidth={1.65} className="m-nav-row-chevron" />
          </span>
        </Link>
      ) : (
        <div
          className="m-nav-row m-view-edit-link is-disabled"
          aria-disabled="true"
          data-testid="mobile-view-edit-row"
        >
          <span className="m-nav-row-icon" aria-hidden>
            <Layers2 size={18} strokeWidth={1.65} />
          </span>
          <div className="m-nav-row-body">
            <div className="m-nav-row-title">{label}</div>
          </div>
        </div>
      )}
      <button
        ref={handleRef}
        type="button"
        className="m-view-drag-handle"
        disabled={!canDrag}
        aria-label={localize('view.reorderItem', { name: label })}
        data-testid="mobile-view-drag-handle"
        onKeyDown={(event) => onReorderKeyDown(event, index, view.id)}
      >
        <GripVertical aria-hidden size={18} strokeWidth={1.65} />
      </button>
    </li>
  );
}
