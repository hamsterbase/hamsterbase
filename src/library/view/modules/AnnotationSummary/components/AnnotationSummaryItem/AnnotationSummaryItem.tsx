import { Menu, Popover, type MenuItem } from '@hamsterbase/ui';
import { ArrowUpRight, Copy, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { localize } from '@/base/locales/nls';
import { cx } from '@/base/styles/cx';
import { errorMessage } from '@/base/utils/error';
import {
  displayAnnotationColor,
  webpageAnnotationColors,
  type WebpageAnnotationColor,
} from '@/base/webpage-annotations/webpageAnnotations';
import type {
  CatalogEntry,
  WebpageAnnotation,
  WebpageAnnotationChanges,
} from '@/core/documentModels';
import { DesktopAnnotationColorPicker } from '@/library/view/shared/components/DesktopAnnotationColorPicker/DesktopAnnotationColorPicker';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { menuStyles } from '@/library/view/shared/styles/menuStyles';
import { annotationSummaryStyles } from '../../styles/annotationSummaryStyles';

/** 全局批注汇总单条批注：默认极简无框呈现，悬停浮出工具条，点击或编辑时原位展开上下文与备注。 */
export function AnnotationSummaryItem({
  webpage,
  annotation,
  expanded,
  sourceTime,
  onExpand,
  onCollapse,
  onUpdate,
  onDelete,
  onCopyAnnotation,
  onCopyNote,
  onOpenWebpage,
  onOpenAnnotation,
}: {
  readonly webpage: CatalogEntry;
  readonly annotation: WebpageAnnotation;
  readonly expanded: boolean;
  readonly sourceTime?: string;
  readonly onExpand: () => void;
  readonly onCollapse: () => void;
  readonly onUpdate: (changes: WebpageAnnotationChanges) => Promise<void>;
  readonly onDelete: () => Promise<void>;
  readonly onCopyAnnotation: () => Promise<void>;
  readonly onCopyNote: () => Promise<void>;
  readonly onOpenWebpage: () => Promise<void>;
  readonly onOpenAnnotation: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(annotation.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [colorOpen, setColorOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const color = displayAnnotationColor(annotation.color);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const openEditor = () => {
    setDraft(annotation.note);
    setError(undefined);
    setColorOpen(false);
    setMenuOpen(false);
    onExpand();
  };

  const cancelEditor = () => {
    setDraft(annotation.note);
    setError(undefined);
    onCollapse();
  };

  const saveEditor = () =>
    run(async () => {
      const next = draft.trim();
      if (next !== annotation.note.trim()) {
        await onUpdate({ note: next });
      }
      onCollapse();
    });

  const changeColor = (next: WebpageAnnotationColor) => {
    setColorOpen(false);
    if (next !== color) {
      void run(() => onUpdate({ color: next }));
    }
  };

  const menuItems: MenuItem[] = [
    {
      id: 'copy',
      label: localize('annotation.copy'),
      icon: <Copy aria-hidden size={15} strokeWidth={1.5} />,
      disabled: busy,
      onSelect: () => void run(onCopyAnnotation),
    },
    ...(annotation.note.trim()
      ? [
          {
            id: 'copy-note',
            label: localize('annotation.copyNote'),
            icon: <Copy aria-hidden size={15} strokeWidth={1.5} />,
            disabled: busy,
            onSelect: () => void run(onCopyNote),
          } satisfies MenuItem,
        ]
      : []),
    {
      id: 'edit',
      label: localize('annotation.editNote'),
      icon: <Pencil aria-hidden size={15} strokeWidth={1.5} />,
      disabled: busy,
      onSelect: openEditor,
    },
    {
      id: 'locate',
      label: localize('annotations.jumpToWebpage'),
      icon: <ArrowUpRight aria-hidden size={15} strokeWidth={1.5} />,
      disabled: busy,
      onSelect: () => void run(onOpenAnnotation),
    },
    {
      id: 'delete',
      label: localize('annotation.delete'),
      icon: <Trash2 aria-hidden size={15} strokeWidth={1.5} />,
      danger: true,
      disabled: busy,
      onSelect: () => void run(onDelete),
    },
  ];

  return (
    <article
      className={annotationSummaryStyles.Item}
      data-annotation-id={annotation.id}
      data-color={color}
      data-expanded={expanded ? 'true' : undefined}
      data-tools-open={colorOpen || menuOpen ? 'true' : undefined}
      data-testid={desktopTestIds.annotationsItem}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || busy || event.nativeEvent.isComposing || !expanded) return;
        cancelEditor();
        event.stopPropagation();
        event.preventDefault();
      }}
    >
      {expanded ? null : (
        <div
          className={annotationSummaryStyles.Tools}
          data-testid={desktopTestIds.annotationsItemTools}
        >
          <Popover
            open={colorOpen}
            onOpenChange={setColorOpen}
            align="end"
            offset={6}
            aria-label={localize('annotation.color')}
            className="hb-ann-color-popover"
            trigger={
              <button
                type="button"
                className={annotationSummaryStyles.ToolButton}
                aria-label={localize('annotation.color')}
                title={localize('annotation.color')}
                disabled={busy}
              >
                <span
                  className={cx(annotationSummaryStyles.ToolSwatch, annotationStyles.Color[color])}
                />
              </button>
            }
          >
            <DesktopAnnotationColorPicker
              showShortcut={false}
              disabled={busy}
              value={color}
              onChange={changeColor}
            />
          </Popover>
          <button
            type="button"
            className={annotationSummaryStyles.ToolButton}
            aria-label={localize('annotation.editNote')}
            title={localize('annotation.editNote')}
            disabled={busy}
            onClick={openEditor}
          >
            <Pencil aria-hidden size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className={annotationSummaryStyles.ToolButton}
            aria-label={localize('annotation.copy')}
            title={localize('annotation.copy')}
            disabled={busy}
            onClick={() => void run(onCopyAnnotation)}
          >
            <Copy aria-hidden size={14} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className={annotationSummaryStyles.ToolButton}
            aria-label={localize('annotations.jumpToWebpage')}
            title={localize('annotations.jumpToWebpage')}
            disabled={busy}
            onClick={() => void run(onOpenAnnotation)}
          >
            <ArrowUpRight aria-hidden size={14} strokeWidth={1.5} />
          </button>
          <span aria-hidden className={annotationSummaryStyles.ToolDivider} />
          <Menu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            size="small"
            align="end"
            aria-label={localize('annotation.actions')}
            className={menuStyles.Annotation}
            items={menuItems}
          >
            <button
              type="button"
              className={annotationSummaryStyles.ToolButton}
              aria-label={localize('annotation.actions')}
              title={localize('annotation.actions')}
              disabled={busy}
            >
              <Ellipsis aria-hidden size={14} strokeWidth={1.5} />
            </button>
          </Menu>
        </div>
      )}

      <button
        type="button"
        className={annotationSummaryStyles.QuoteButton}
        data-annotation-quote
        onClick={expanded ? undefined : openEditor}
      >
        {expanded && annotation.before ? (
          <span className={annotationSummaryStyles.QuoteContext}>{annotation.before}</span>
        ) : null}
        <span className="hb-ann-summary-hl">{annotation.text}</span>
        {expanded && annotation.after ? (
          <span className={annotationSummaryStyles.QuoteContext}>{annotation.after}</span>
        ) : null}
      </button>

      {expanded ? (
        <div
          className={annotationSummaryStyles.Editor}
          data-testid={desktopTestIds.annotationsItemEditor}
        >
          <textarea
            autoFocus
            rows={1}
            className={annotationSummaryStyles.EditorInput}
            aria-label={localize('annotation.editNote')}
            placeholder={localize('annotation.notePlaceholder')}
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                (event.metaKey || event.ctrlKey) &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void saveEditor();
              }
            }}
          />
          <div className={annotationSummaryStyles.EditorFooter}>
            <div
              className={annotationSummaryStyles.EditorColors}
              role="group"
              aria-label={localize('annotation.color')}
            >
              {webpageAnnotationColors.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-label={localize(`annotation.color.${item}`)}
                  aria-pressed={item === color}
                  title={localize(`annotation.color.${item}`)}
                  disabled={busy}
                  className={annotationSummaryStyles.EditorColorButton}
                  onClick={() => changeColor(item)}
                >
                  <span
                    className={cx(
                      annotationSummaryStyles.EditorColorDot,
                      annotationStyles.Color[item],
                      item === color && annotationSummaryStyles.EditorColorDotActive,
                    )}
                  />
                </button>
              ))}
            </div>
            <span className={annotationSummaryStyles.EditorHint}>
              {localize('annotations.editShortcutHint')}
            </span>
            <div className={annotationSummaryStyles.EditorActions}>
              <button
                type="button"
                className={annotationSummaryStyles.SecondaryButton}
                disabled={busy}
                onClick={cancelEditor}
              >
                {localize('common.cancel')}
              </button>
              <button
                type="button"
                className={annotationSummaryStyles.PrimaryButton}
                disabled={busy}
                aria-label={localize('annotation.save')}
                onClick={() => void saveEditor()}
              >
                {localize(busy ? 'annotation.saving' : 'common.save')}
              </button>
            </div>
          </div>
        </div>
      ) : annotation.note ? (
        <p className={annotationSummaryStyles.Note}>{annotation.note}</p>
      ) : null}

      {sourceTime ? (
        <div className={annotationSummaryStyles.SourceLine}>
          <button
            type="button"
            className={annotationSummaryStyles.SourceTitle}
            title={webpage.title}
            onClick={() => void run(onOpenWebpage)}
          >
            {webpage.title}
          </button>
          <span aria-hidden>·</span>
          <span className={annotationSummaryStyles.SourceTime}>{sourceTime}</span>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className={annotationSummaryStyles.Error}>
          {error}
        </p>
      ) : null}
    </article>
  );
}
