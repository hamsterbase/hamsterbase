import { displayAnnotationColor, type WebpageAnnotationChanges } from '@hamsterbase/domain';
import { Menu } from '@hamsterbase-modules/ui';
import { localize } from '@/base/locales/nls';
import { errorMessage } from '@hamsterbase/base';
import type { ReaderAnnotation } from '@/core/readerAnnotations';
import { Ellipsis } from 'lucide-react';
import { desktopMenus } from '@/library/services/desktop-menus/desktopMenus';
import { useMenu } from '@/library/view/shared/hooks/useMenu';
import { useRef, useState } from 'react';
import { cx } from '@/base/styles/cx';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { DesktopAnnotationColorPicker } from '@/library/view/shared/components/DesktopAnnotationColorPicker/DesktopAnnotationColorPicker';

export function DesktopAnnotationCard({
  active,
  annotation,
  onDelete,
  onFocus,
  onUpdate,
}: {
  readonly active: boolean;
  readonly annotation: ReaderAnnotation;
  readonly onDelete: (annotationId: string) => Promise<void>;
  readonly onFocus: (annotationId: string) => void;
  readonly onUpdate: (annotationId: string, changes: WebpageAnnotationChanges) => Promise<void>;
}) {
  const [edit, setEdit] = useState<{ readonly initialNote: string; readonly draft: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const color = displayAnnotationColor(annotation.color);

  // 结束编辑时把焦点还给操作按钮。
  const finishEdit = () => {
    setEdit(undefined);
    menuButton.current?.focus();
  };
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (value) {
      setError(errorMessage(value));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      if (!edit) return;
      const note = edit.draft.trim();
      if (note !== edit.initialNote.trim()) await onUpdate(annotation.id, { note });
      finishEdit();
    });

  const menuItems = useMenu(desktopMenus.annotationCard, {
    annotation,
    busy,
    run,
    closeMenu: () => setMenuOpen(false),
    startEdit: () => {
      const note = annotation.note ?? '';
      setEdit({ initialNote: note, draft: note });
      setError(undefined);
    },
    delete: () => onDelete(annotation.id),
  });

  return (
    <article
      className={cx(
        annotationStyles.Card,
        annotationStyles.CardColor[color],
        active ? annotationStyles.CardActive : annotationStyles.CardRest,
      )}
      data-annotation-id={annotation.id}
      data-active={active}
      data-testid={annotation.style ? 'ebook-annotation-item' : desktopTestIds.annotationItem}
      onFocusCapture={() => {
        if (!active && !annotation.style) onFocus(annotation.id);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || busy || event.nativeEvent.isComposing || !edit) return;
        finishEdit();
        event.stopPropagation();
        event.preventDefault();
      }}
    >
      <Menu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        size="small"
        align="end"
        aria-label={localize('annotation.actions')}
        className={menuStyles.Annotation}
        header={
          <DesktopAnnotationColorPicker
            showShortcut={false}
            disabled={busy}
            value={color}
            onChange={(next) => {
              if (next !== color) void run(() => onUpdate(annotation.id, { color: next }));
            }}
          />
        }
        items={menuItems}
      >
        <button
          ref={menuButton}
          type="button"
          className={annotationStyles.MoreButton}
          aria-label={localize('annotation.actions')}
        >
          <Ellipsis aria-hidden size={16} strokeWidth={1.5} />
        </button>
      </Menu>
      <button
        className={annotationStyles.QuoteButton}
        data-annotation-quote
        aria-current={active ? 'true' : undefined}
        type="button"
        onClick={() => onFocus(annotation.id)}
      >
        <span
          className={
            annotation.style === 'wavy'
              ? annotationStyles.QuoteUnderline + ' decoration-wavy'
              : annotation.style === 'underline'
                ? annotationStyles.QuoteUnderline
                : annotationStyles.QuoteText
          }
        >
          {annotation.text}
        </span>
      </button>
      {edit ? (
        <div className={annotationStyles.Editor}>
          <textarea
            autoFocus
            className={annotationStyles.NoteInput}
            aria-label={localize('annotation.editNote')}
            placeholder={localize('annotation.notePlaceholder')}
            rows={1}
            value={edit.draft}
            disabled={busy}
            onChange={(event) => setEdit({ ...edit, draft: event.target.value })}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                (event.metaKey || event.ctrlKey) &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void save();
              }
            }}
          />
          <div className={annotationStyles.CardActions}>
            <button
              className={annotationStyles.SecondaryButton}
              type="button"
              disabled={busy}
              onClick={finishEdit}
            >
              {localize('common.cancel')}
            </button>
            <button
              className={annotationStyles.PrimaryButton}
              type="button"
              disabled={busy}
              aria-label={localize('annotation.save')}
              onClick={() => void save()}
            >
              {localize(busy ? 'annotation.saving' : 'common.save')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {annotation.note ? (
            <div className={annotationStyles.NoteSection}>
              <p className={annotationStyles.Note}>{annotation.note}</p>
            </div>
          ) : null}
        </>
      )}
      {error ? (
        <p role="alert" className={annotationStyles.Error}>
          {error}
        </p>
      ) : null}
    </article>
  );
}
