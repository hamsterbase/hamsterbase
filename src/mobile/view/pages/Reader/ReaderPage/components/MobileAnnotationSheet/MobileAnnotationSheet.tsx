import { displayAnnotationColor, type WebpageAnnotationColor } from '@hamsterbase/domain';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { Check, ClipboardList, Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import type { MobileAnnotationTarget } from '@/mobile/services/reader/MobileReaderAnnotations';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileAnnotationColors } from '@/mobile/view/shared/components/MobileAnnotationColors/MobileAnnotationColors';
import '@/mobile/view/shared/styles/mobileAnnotationEditor.css';

/** showModal 按 autofocus 属性选择初始焦点，而 React 的 autoFocus 不写入该属性。 */
function focusOnOpen(element: HTMLElement | null) {
  element?.setAttribute('autofocus', '');
}

/** 批注编辑抽屉：改颜色实时生效且不关闭弹层，支持复制批注/笔记与删除，任何方式关闭均保存备注。 */
export function MobileAnnotationSheet({ target }: { readonly target: MobileAnnotationTarget }) {
  const { annotations } = useService(IMobileReaderService);
  useWatchEvent(annotations.onDidChange);
  const { annotation, focusNote } = target;
  const [note, setNote] = useState(annotation.note);
  const [pendingColor, setPendingColor] = useState<WebpageAnnotationColor>();
  const displayColor = displayAnnotationColor(pendingColor ?? annotation.color);
  const { busy, error } = annotations;
  const trimmedNote = note.trim();

  return (
    <Sheet
      open
      title={localize('library.annotations')}
      closeLabel={localize('common.close')}
      data-testid="mobile-annotation-sheet"
      dismissible={!busy}
      action={
        <button
          type="button"
          className="m-annotation-save-btn"
          disabled={busy}
          aria-label={localize('annotation.save')}
          data-testid="mobile-annotation-save"
          onClick={() => void annotations.finishEditing(note)}
        >
          <Check aria-hidden size={18} strokeWidth={2} />
        </button>
      }
      onClose={() => {
        // 保存失败后再次关闭表示放弃改动，避免弹层无法退出。
        if (error) annotations.cancelEditing();
        else void annotations.finishEditing(note);
      }}
    >
      <div className="m-annotation-editor">
        <blockquote className="m-annotation-quote" data-annotation-color={displayColor}>
          <mark className="m-annotation-mark">{annotation.text}</mark>
        </blockquote>
        <div className="m-annotation-editor-toolbar">
          <MobileAnnotationColors
            value={displayColor}
            disabled={busy}
            onChange={(next) => {
              setPendingColor(next);
              void annotations.updateColor(annotation.id, next).finally(() => {
                setPendingColor((current) => (current === next ? undefined : current));
              });
            }}
          />
          <div className="m-annotation-editor-tools">
            <button
              type="button"
              className="m-icon-button"
              aria-label={localize('annotation.copy')}
              data-testid="mobile-annotation-copy"
              onClick={() => void annotations.copyAnnotation(annotation.text)}
            >
              <Copy aria-hidden size={17} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="m-icon-button"
              disabled={!trimmedNote}
              aria-label={localize('annotation.copyNote')}
              data-testid="mobile-annotation-copy-note"
              onClick={() => void annotations.copyNote(trimmedNote)}
            >
              <ClipboardList aria-hidden size={17} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="m-icon-button m-annotation-danger-icon"
              disabled={busy}
              aria-label={localize('annotation.delete')}
              data-testid="mobile-annotation-delete"
              onClick={() => void annotations.remove(annotation.id)}
            >
              <Trash2 aria-hidden size={17} strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <div className="m-input-box is-textarea">
          <textarea
            ref={focusNote ? focusOnOpen : undefined}
            className="m-textarea"
            rows={3}
            aria-label={localize('annotation.addNote')}
            placeholder={localize('annotation.notePlaceholder')}
            value={note}
            data-testid="mobile-annotation-note"
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
        {error ? (
          <p className="m-field-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
