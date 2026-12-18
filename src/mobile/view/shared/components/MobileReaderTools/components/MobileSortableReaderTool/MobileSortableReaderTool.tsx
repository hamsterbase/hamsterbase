import { useSortable } from '@dnd-kit/react/sortable';
import { GripVertical } from 'lucide-react';
import type { KeyboardEvent, ReactNode } from 'react';

/** 工具栏配置中可拖动的工具行。 */
export function MobileSortableReaderTool({
  id,
  index,
  label,
  icon,
  handleLabel,
  onReorderKeyDown,
}: {
  readonly id: string;
  readonly index: number;
  readonly label: string;
  readonly icon: ReactNode;
  readonly handleLabel: string;
  readonly onReorderKeyDown: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
}) {
  const { ref, handleRef } = useSortable({ id, index });

  return (
    <li
      ref={ref}
      className="m-view-edit-item"
      data-tool={id}
      data-testid="mobile-reader-tools-item"
    >
      <div className="m-nav-row m-view-edit-link">
        <span className="m-nav-row-icon" aria-hidden>
          {icon}
        </span>
        <div className="m-nav-row-body">
          <div className="m-nav-row-title">{label}</div>
        </div>
      </div>
      <button
        ref={handleRef}
        type="button"
        className="m-view-drag-handle"
        aria-label={handleLabel}
        data-testid="mobile-reader-tools-handle"
        onKeyDown={(event) => onReorderKeyDown(event, index)}
      >
        <GripVertical aria-hidden size={18} strokeWidth={1.65} />
      </button>
    </li>
  );
}
