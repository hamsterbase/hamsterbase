import { useSortable } from '@dnd-kit/react/sortable';
import { GripVertical } from 'lucide-react';
import type { KeyboardEvent } from 'react';

/** 工具栏配置中可拖动的分割线：以上常驻底栏，以下收在更多中。 */
export function MobileReaderToolsDivider({
  id,
  index,
  label,
  handleLabel,
  onReorderKeyDown,
}: {
  readonly id: string;
  readonly index: number;
  readonly label: string;
  readonly handleLabel: string;
  readonly onReorderKeyDown: (event: KeyboardEvent<HTMLButtonElement>, index: number) => void;
}) {
  const { ref, handleRef } = useSortable({ id, index });

  return (
    <li
      ref={ref}
      className="m-view-edit-item m-reader-tools-divider"
      data-tool={id}
      data-testid="mobile-reader-tools-divider"
    >
      <div className="m-reader-tools-divider-label">{label}</div>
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
