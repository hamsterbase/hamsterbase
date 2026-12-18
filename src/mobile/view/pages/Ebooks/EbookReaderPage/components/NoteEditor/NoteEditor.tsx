import type { EbookAnnotation } from '@hamsterbase/domain';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import type { BookSelection } from '@hamsterbase-modules/ebook';
import { Check, Copy, Trash2 } from 'lucide-react';
import { useState, type Ref } from 'react';
import { localize } from '@/base/locales/nls';
import { MobileAnnotationColors } from '@/mobile/view/shared/components/MobileAnnotationColors/MobileAnnotationColors';
import { MobileConfirmSheet } from '@/mobile/view/shared/components/MobileConfirmSheet/MobileConfirmSheet';
import { PenStyles } from '../PenStyles/PenStyles';
import { type Pen } from '../../ebookPen';
import { Quote } from '../Quote/Quote';
import '@/mobile/view/shared/styles/mobileAnnotationEditor.css';

export type Target = EbookAnnotation | BookSelection;

function focusNote(element: HTMLTextAreaElement | null) {
  element?.setAttribute('autofocus', '');
}

export function NoteEditor({
  ref,
  target,
  initial,
  busy,
  save,
  copy,
  remove,
  close,
}: {
  ref: Ref<HTMLDivElement>;
  target: Target;
  initial: Pen;
  busy: boolean;
  save: (pen: Pen, note: string) => void;
  copy(): void;
  remove?: () => void;
  close(): void;
}) {
  const [pen, setPen] = useState(initial);
  const [note, setNote] = useState('note' in target ? target.note : '');
  const [confirm, setConfirm] = useState(false);
  const dirty =
    note.trim() !== ('note' in target ? target.note : '') ||
    pen.color !== initial.color ||
    pen.style !== initial.style;
  return (
    <>
      <Sheet
        open
        title={localize('ebook.note')}
        closeLabel={localize('common.cancel')}
        dismissible={!busy}
        data-testid="mobile-ebook-note-editor"
        onClose={() => (dirty ? setConfirm(true) : close())}
        action={
          <button
            type="button"
            className="m-annotation-save-btn"
            disabled={busy}
            aria-label={localize('annotation.save')}
            onClick={() => ('id' in target && !dirty ? close() : save(pen, note.trim()))}
          >
            <Check size={18} />
          </button>
        }
      >
        <div ref={ref} className="m-annotation-editor m-book-note">
          <blockquote className="m-annotation-quote">
            <Quote text={target.text} pen={pen} />
          </blockquote>
          <PenStyles pen={pen} busy={busy} change={setPen} />
          <div className="m-annotation-editor-toolbar">
            <MobileAnnotationColors
              disabled={busy}
              value={pen.color}
              onChange={(color) => setPen({ ...pen, color })}
            />
            <div className="m-annotation-editor-tools">
              <button
                type="button"
                disabled={busy}
                className="m-icon-button"
                aria-label={localize('annotation.copy')}
                onClick={copy}
              >
                <Copy aria-hidden size={17} strokeWidth={1.75} />
              </button>
              {remove && (
                <button
                  type="button"
                  disabled={busy}
                  className="m-icon-button m-annotation-danger-icon"
                  aria-label={localize('annotation.delete')}
                  onClick={remove}
                >
                  <Trash2 aria-hidden size={17} strokeWidth={1.75} />
                </button>
              )}
            </div>
          </div>
          <div className="m-input-box is-textarea">
            <textarea
              ref={focusNote}
              className="m-textarea"
              rows={3}
              aria-label={localize('ebook.note')}
              placeholder={localize('annotation.notePlaceholder')}
              disabled={busy}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </div>
      </Sheet>
      <MobileConfirmSheet
        open={confirm}
        danger
        title={localize('ebook.discardChanges')}
        confirmLabel={localize('ebook.discard')}
        onConfirm={close}
        onClose={() => setConfirm(false)}
      />
    </>
  );
}
