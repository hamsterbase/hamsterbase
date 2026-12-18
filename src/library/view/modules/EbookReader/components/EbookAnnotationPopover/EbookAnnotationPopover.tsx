import type { EbookAnnotation, EbookAnnotationChanges } from '@hamsterbase/domain';
import { Popover } from '@hamsterbase-modules/ui';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { localize } from '@/base/locales/nls';
import { EbookMarkToolbar } from '../EbookMarkToolbar/EbookMarkToolbar';
import type { EbookViewportRect } from '@/services/ebook/common/EbookReaderSession';
import { ebookReaderStyles } from '@/library/view/modules/EbookReader/styles/ebookReaderStyles';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';

/** 点击正文批注后的编辑浮层：改样式、颜色与笔记，或删除。 */
export function EbookAnnotationPopover({
  annotation,
  rect,
  draft,
  onEditNote,
  onChange,
  onCopy,
  onDelete,
  dismissRef,
  onDismiss,
}: {
  readonly annotation: EbookAnnotation;
  readonly rect: EbookViewportRect;
  readonly draft: string | undefined;
  readonly onEditNote: (draft: string | undefined) => void;
  readonly onChange: (changes: EbookAnnotationChanges) => Promise<boolean>;
  readonly onCopy: () => void;
  readonly onDelete: () => void;
  readonly dismissRef: Ref<() => void>;
  readonly onDismiss: () => void;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const editingNote = draft !== undefined;
  const [saving, setSaving] = useState(false);
  const showNote = editingNote || annotation.note.length > 0;
  const dismissOutside = () => {
    if (saving || (editingNote && draft.trim() !== annotation.note)) {
      noteRef.current?.focus({ preventScroll: true });
      return;
    }
    onDismiss();
  };
  useImperativeHandle(dismissRef, () => dismissOutside);
  return (
    <>
      <span
        ref={anchorRef}
        aria-hidden
        className={ebookReaderStyles.AnchorBox}
        style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      />
      <Popover
        anchor={anchorRef}
        side="bottom"
        align="center"
        padding="none"
        className={ebookReaderStyles.MarkPopover}
        open
        autoFocus={editingNote}
        initialFocusRef={editingNote ? noteRef : undefined}
        restoreFocus={false}
        onOpenChange={(open) => {
          if (!open) dismissOutside();
        }}
        data-testid="ebook-annotation-popover"
      >
        <EbookMarkToolbar
          onDismiss={onDismiss}
          color={annotation.color}
          style={annotation.style}
          onStyleChange={(style) => void onChange({ style })}
          onColorChange={(color) => void onChange({ color })}
          onNote={() => {
            if (saving) return;
            onEditNote(editingNote ? undefined : annotation.note);
          }}
          onCopy={onCopy}
          onDelete={onDelete}
        />
        {showNote ? (
          editingNote ? (
            <form
              className={annotationStyles.ComposerEditor}
              onSubmit={async (event) => {
                event.preventDefault();
                if (saving || draft.trim() === annotation.note) return;
                setSaving(true);
                const saved = await onChange({ note: draft.trim() });
                setSaving(false);
                if (saved) onEditNote(undefined);
                else noteRef.current?.focus({ preventScroll: true });
              }}
            >
              <textarea
                ref={noteRef}
                autoFocus
                rows={1}
                className={annotationStyles.NoteInput}
                value={draft}
                readOnly={saving}
                placeholder={localize('annotation.notePlaceholder')}
                aria-label={localize('annotation.editNote')}
                data-testid="ebook-annotation-note"
                onChange={(event) => onEditNote(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    if (saving) return;
                    onEditNote(undefined);
                    return;
                  }
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className={annotationStyles.ComposerActions}>
                <button
                  type="button"
                  className={annotationStyles.SecondaryButton}
                  disabled={saving}
                  onClick={() => onEditNote(undefined)}
                >
                  {localize('common.cancel')}
                </button>
                <button
                  type="submit"
                  className={annotationStyles.PrimaryButton}
                  disabled={saving || draft.trim() === annotation.note}
                  data-testid="ebook-annotation-note-save"
                >
                  {localize(saving ? 'annotation.saving' : 'common.save')}
                </button>
              </div>
            </form>
          ) : (
            <div className={annotationStyles.ComposerEditor}>
              <button
                type="button"
                className={ebookReaderStyles.NoteReadonly}
                aria-label={localize('annotation.editNote')}
                data-testid="ebook-annotation-note"
                onClick={() => onEditNote(annotation.note)}
              >
                {annotation.note}
              </button>
            </div>
          )
        ) : null}
      </Popover>
    </>
  );
}
