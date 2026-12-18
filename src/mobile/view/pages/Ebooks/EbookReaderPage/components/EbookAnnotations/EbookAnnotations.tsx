import { displayAnnotationColor, type EbookAnnotation } from '@hamsterbase/domain';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { Pencil } from 'lucide-react';
import { useCallback, useRef, useState, type Ref } from 'react';
import { localize } from '@/base/locales/nls';
import { EbookAnnotationLocation } from '@/base/react/EbookAnnotationLocation/EbookAnnotationLocation';
import { useService } from '@/base/react/useService';
import { errorMessage } from '@hamsterbase/base';
import { IMobileToastService } from '@/mobile/services/toast/mobileToastService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { IClipboardService } from '@/platform/clipboard/common/clipboardService';
import {
  displayAnnotationStyle,
  type EbookReaderSession,
} from '@/services/ebook/common/EbookReaderSession';
import { EbookMarkMenu } from '../EbookMarkMenu/EbookMarkMenu';
import { readPen, rememberPen, type Pen } from '../../ebookPen';
import { Quote } from '../Quote/Quote';
import { NoteEditor, type Target } from '../NoteEditor/NoteEditor';
import './ebookAnnotations.css';

function penOf(annotation: EbookAnnotation): Pen {
  return {
    style: displayAnnotationStyle(annotation.style),
    color: displayAnnotationColor(annotation.color),
  };
}

export function EbookAnnotations({
  session,
  editorRef,
  listOpen,
  closeList,
}: {
  session: EbookReaderSession;
  editorRef: Ref<HTMLDivElement>;
  listOpen: boolean;
  closeList(): void;
}) {
  const clipboard = useService(IClipboardService);
  const toast = useService(IMobileToastService);
  const [lastPen, setLastPen] = useState(readPen);
  const [editing, setEditing] = useState<Target>();
  const [busy, setBusy] = useState(false);
  const listScroll = useRef(0);
  const restoreList = useCallback((element: HTMLUListElement | null) => {
    if (!element) return;
    const frame = requestAnimationFrame(() => {
      element.scrollTop = listScroll.current;
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const { selection, activeAnnotation, annotations } = session.state;
  const active = activeAnnotation && annotations.find((item) => item.id === activeAnnotation.id);
  const initialNote = activeAnnotation?.initial;
  const target = editing ?? (initialNote?.note.trim() ? initialNote : undefined);
  const dismiss = useCallback(() => {
    session.dismissAnnotation();
    if (session.state.selection) session.clearSelection();
    setEditing(undefined);
  }, [session]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.show({ message: errorMessage(error), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const copy = (text: string, exit = false) =>
    void run(async () => {
      await clipboard.writeText(text);
      if (exit) dismiss();
      toast.show({ message: localize('annotation.selectionCopied'), variant: 'success' });
    });
  const remove = (id: string) =>
    void run(async () => {
      const undo = await session.deleteAnnotation(id);
      dismiss();
      toast.show({
        message: localize('annotation.deleted'),
        action: { label: localize('common.undo'), run: undo },
      });
    });
  const remember = (pen: Pen) => {
    setLastPen(pen);
    rememberPen(pen);
  };
  if (target) {
    const existing = 'id' in target ? target : undefined;
    const initial = existing ? penOf(existing) : lastPen;
    return (
      <NoteEditor
        key={existing?.id ?? 'new'}
        ref={editorRef}
        target={target}
        initial={initial}
        busy={busy}
        close={dismiss}
        copy={() => copy(target.text)}
        remove={existing ? () => remove(existing.id) : undefined}
        save={(pen, note) =>
          void run(async () => {
            if (existing) {
              await session.updateAnnotation(existing.id, {
                ...(note !== existing.note && { note }),
                ...(pen.color !== initial.color && { color: pen.color }),
                ...(pen.style !== initial.style && { style: pen.style }),
              });
            } else await session.createAnnotation(target, pen.style, pen.color, note);
            if (!existing || pen.color !== initial.color || pen.style !== initial.style)
              remember(pen);
            dismiss();
          })
        }
      />
    );
  }

  if (listOpen) {
    const items = session.annotationItems;
    const close = () => {
      listScroll.current = 0;
      closeList();
    };
    return (
      <Sheet
        open
        title={localize('ebook.annotations') + (items.length ? ' (' + items.length + ')' : '')}
        closeLabel={localize('common.close')}
        onClose={close}
        data-testid="mobile-ebook-annotation-list"
      >
        {!items.length ? (
          <MobileEmptyState
            title={localize('annotation.empty')}
            description={localize('ebook.annotationHint')}
          />
        ) : (
          <ul
            className="m-book-annotations"
            ref={restoreList}
            onScroll={(event) => {
              listScroll.current = event.currentTarget.scrollTop;
            }}
          >
            {items.map((item, index) => (
              <li key={item.id}>
                <EbookAnnotationLocation item={item} previous={items[index - 1]} />
                <div>
                  <button
                    className="m-book-annotation-jump"
                    type="button"
                    onClick={() => {
                      close();
                      void session.goToAnnotation(item.id);
                    }}
                  >
                    <Quote text={item.text} pen={penOf(item)} />
                    {item.note && <span>{item.note}</span>}
                  </button>
                  <button
                    className="m-icon-button"
                    aria-label={localize('annotation.editNote')}
                    type="button"
                    onClick={() => setEditing(item)}
                  >
                    <Pencil aria-hidden size={17} strokeWidth={1.75} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    );
  }

  const rect = active ? activeAnnotation?.rect : selection?.rect;
  if (!rect || (!active && !selection)) return null;
  const pen = active ? penOf(active) : lastPen;
  return (
    <EbookMarkMenu
      rect={rect}
      pen={pen}
      busy={busy}
      marked={!!active}
      dismiss={dismiss}
      copy={() => copy(active?.text ?? selection?.displayText ?? selection?.text ?? '', true)}
      mark={() =>
        void run(async () => {
          const created = await session.annotateSelection(pen.style, pen.color);
          if (created) session.selectAnnotation(created.id);
        })
      }
      remove={() => active && remove(active.id)}
      note={() => {
        setEditing(active ?? selection);
        session.dismissAnnotation();
        if (selection) session.clearSelection();
      }}
      change={(next) =>
        void run(async () => {
          if (!active) return;
          await session.updateAnnotation(active.id, next);
          remember(next);
        })
      }
    />
  );
}
