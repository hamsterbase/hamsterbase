import { displayAnnotationColor } from '@hamsterbase/domain';
import { ClipboardList, Copy, Pencil, Trash2 } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import type { MobileAnnotationPopoverTarget } from '@/mobile/services/reader/MobileReaderAnnotations';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileAnnotationColors } from '@/mobile/view/shared/components/MobileAnnotationColors/MobileAnnotationColors';
import './mobileAnnotationPopover.css';

const TOP_CLEARANCE = 60;
const BOTTOM_CLEARANCE = 68;
const POPOVER_GAP = 10;

function resolvePopoverTop(
  target: MobileAnnotationPopoverTarget,
  hasNote: boolean,
): number | undefined {
  const { bounds } = target;
  if (!bounds) return undefined;
  const topClearance = TOP_CLEARANCE + bounds.safeTop;
  const bottomClearance = BOTTOM_CLEARANCE + bounds.safeBottom;
  const estimatedHeight = hasNote ? 88 : 46;
  const maxTop = Math.max(
    topClearance,
    Math.round(bounds.pageHeight - estimatedHeight - bottomClearance),
  );
  const above = Math.round(bounds.top - estimatedHeight - POPOVER_GAP);
  if (above >= topClearance && above <= maxTop) return above;
  const below = Math.round(bounds.bottom + POPOVER_GAP);
  if (below >= topClearance && below <= maxTop) return below;
  return Math.max(topClearance, Math.min(maxTop, below));
}

/**
 * 点击正文中已有高亮时的就地轻量浮层：
 * 支持实时切换颜色（保持浮层不关闭）、复制原文、预览与复制笔记、进入备注编辑或一键删除（带撤销）。
 */
export function MobileAnnotationPopover({
  target,
}: {
  readonly target: MobileAnnotationPopoverTarget;
}) {
  const { annotations } = useService(IMobileReaderService);
  useWatchEvent(annotations.onDidChange);

  const { annotation } = target;
  const note = annotation.note.trim();
  const hasNote = note.length > 0;
  const top = resolvePopoverTop(target, hasNote);
  const busy = annotations.busy;

  return (
    <div
      className="m-glass m-annotation-popover"
      style={top === undefined ? undefined : { top: `${top}px` }}
      role="dialog"
      aria-label={localize('annotation.actions')}
      data-testid="mobile-annotation-popover"
    >
      <div className="m-annotation-popover-bar">
        <MobileAnnotationColors
          value={displayAnnotationColor(annotation.color)}
          disabled={busy}
          onChange={(color) => void annotations.updateColor(annotation.id, color)}
        />
        <span className="m-annotation-popover-sep" aria-hidden />
        <button
          type="button"
          className="m-icon-button m-annotation-popover-btn"
          disabled={busy}
          aria-label={localize('annotation.copy')}
          data-testid="mobile-popover-copy"
          onClick={() => void annotations.copyAnnotation(annotation.text)}
        >
          <Copy aria-hidden size={17} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="m-icon-button m-annotation-popover-btn"
          disabled={busy}
          aria-label={localize('annotation.editNote')}
          data-testid="mobile-popover-edit"
          onClick={() => annotations.edit(annotation.id, true)}
        >
          <Pencil aria-hidden size={17} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="m-icon-button m-annotation-popover-btn is-danger"
          disabled={busy}
          aria-label={localize('annotation.delete')}
          data-testid="mobile-popover-delete"
          onClick={() => void annotations.remove(annotation.id)}
        >
          <Trash2 aria-hidden size={17} strokeWidth={1.75} />
        </button>
      </div>
      {hasNote ? (
        <div className="m-annotation-popover-note">
          <button
            type="button"
            className="m-annotation-popover-note-text"
            disabled={busy}
            onClick={() => annotations.edit(annotation.id, true)}
          >
            {note}
          </button>
          <button
            type="button"
            className="m-icon-button m-annotation-popover-btn"
            disabled={busy}
            aria-label={localize('annotation.copyNote')}
            data-testid="mobile-popover-copy-note"
            onClick={() => void annotations.copyNote(note)}
          >
            <ClipboardList aria-hidden size={16} strokeWidth={1.75} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
