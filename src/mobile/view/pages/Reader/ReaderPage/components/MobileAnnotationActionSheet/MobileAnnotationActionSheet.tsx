import { Sheet } from '@hamsterbase/ui/mobile';
import { ClipboardList, Copy, Pencil, Trash2 } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { displayAnnotationColor } from '@/base/webpage-annotations/webpageAnnotations';
import type { WebpageAnnotation } from '@/core/documentModels';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileAnnotationColors } from '../MobileAnnotationColors/MobileAnnotationColors';
import './mobileAnnotationActionSheet.css';

/** 批注列表单项的「更多」操作面板：对齐 ActionSheet 圆角分组风格，顶部可实时换色。 */
export function MobileAnnotationActionSheet({
  annotation,
  onClose,
}: {
  readonly annotation: WebpageAnnotation | undefined;
  readonly onClose: () => void;
}) {
  const { annotations } = useService(IMobileReaderService);
  useWatchEvent(annotations.onDidChange);

  if (!annotation) return null;
  const note = annotation.note.trim();
  const busy = annotations.busy;

  return (
    <Sheet
      open
      aria-label={localize('annotation.actions')}
      data-testid="mobile-annotation-action-sheet"
      dismissible={!busy}
      onClose={onClose}
    >
      <div className="m-annotation-action-groups">
        <div className="m-annotation-action-group is-colors">
          <MobileAnnotationColors
            value={displayAnnotationColor(annotation.color)}
            disabled={busy}
            onChange={(color) => void annotations.updateColor(annotation.id, color)}
          />
        </div>

        <div className="m-annotation-action-group">
          <button
            type="button"
            className="m-annotation-action-row"
            disabled={busy}
            data-testid="mobile-annotation-action-copy"
            onClick={() => {
              onClose();
              void annotations.copyAnnotation(annotation.text);
            }}
          >
            <span>{localize('annotation.copy')}</span>
            <Copy aria-hidden size={18} strokeWidth={1.75} className="m-annotation-action-icon" />
          </button>

          {note ? (
            <button
              type="button"
              className="m-annotation-action-row"
              disabled={busy}
              data-testid="mobile-annotation-action-copy-note"
              onClick={() => {
                onClose();
                void annotations.copyNote(note);
              }}
            >
              <span>{localize('annotation.copyNote')}</span>
              <ClipboardList
                aria-hidden
                size={18}
                strokeWidth={1.75}
                className="m-annotation-action-icon"
              />
            </button>
          ) : null}

          <button
            type="button"
            className="m-annotation-action-row"
            disabled={busy}
            data-testid="mobile-annotation-action-edit"
            onClick={() => {
              onClose();
              annotations.edit(annotation.id, true);
            }}
          >
            <span>{localize('annotation.editNote')}</span>
            <Pencil aria-hidden size={18} strokeWidth={1.75} className="m-annotation-action-icon" />
          </button>
        </div>

        <div className="m-annotation-action-group">
          <button
            type="button"
            className="m-annotation-action-row is-danger"
            disabled={busy}
            data-testid="mobile-annotation-action-delete"
            onClick={() => {
              onClose();
              void annotations.remove(annotation.id);
            }}
          >
            <span>{localize('annotation.delete')}</span>
            <Trash2 aria-hidden size={18} strokeWidth={1.75} className="m-annotation-action-icon" />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
