import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { displayAnnotationColor } from '@/base/webpage-annotations/webpageAnnotations';
import type { MobileAnnotationTarget } from '@/mobile/services/reader/MobileReaderAnnotations';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileSheet } from '@/mobile/view/shared/components/MobileSheet/MobileSheet';
import { MobileAnnotationColors } from '../MobileAnnotationColors/MobileAnnotationColors';
import './mobileAnnotationSheet.css';

/** showModal 按 autofocus 属性选择初始焦点，而 React 的 autoFocus 不写入该属性。 */
function focusOnOpen(element: HTMLElement | null) {
  element?.setAttribute('autofocus', '');
}

/** 批注详情：改颜色、写笔记、删除。任何方式关闭都会保存笔记。 */
export function MobileAnnotationSheet({ target }: { readonly target: MobileAnnotationTarget }) {
  const { annotations } = useService(IMobileReaderService);
  useWatchEvent(annotations.onDidChange);
  const { annotation, focusNote } = target;
  const [note, setNote] = useState(annotation.note);
  const { busy, error } = annotations;

  return (
    <MobileSheet
      open
      title={localize('library.annotations')}
      testId="mobile-annotation-sheet"
      closeDisabled={busy}
      onClose={() => {
        // 保存失败后再次关闭表示放弃改动，避免弹层无法退出。
        if (error) annotations.cancelEditing();
        else void annotations.finishEditing(note);
      }}
    >
      <div className="m-annotation-editor">
        <blockquote
          className="m-annotation-quote"
          data-annotation-color={displayAnnotationColor(annotation.color)}
        >
          <mark className="m-annotation-mark">{annotation.text}</mark>
        </blockquote>
        <MobileAnnotationColors
          value={displayAnnotationColor(annotation.color)}
          disabled={busy}
          onChange={(color) => void annotations.update(annotation.id, { color })}
        />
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
        <div className="m-annotation-editor-actions">
          <button
            type="button"
            className="m-button is-danger"
            disabled={busy}
            data-testid="mobile-annotation-delete"
            onClick={() => void annotations.remove(annotation.id)}
          >
            {localize('annotation.delete')}
          </button>
          <button
            type="button"
            className="m-button is-primary"
            disabled={busy}
            data-testid="mobile-annotation-save"
            onClick={() => void annotations.finishEditing(note)}
          >
            {localize('annotation.save')}
          </button>
        </div>
      </div>
    </MobileSheet>
  );
}
