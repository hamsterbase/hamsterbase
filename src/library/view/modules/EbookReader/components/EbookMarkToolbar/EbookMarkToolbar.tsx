import { displayAnnotationColor, type EbookAnnotationStyle } from '@hamsterbase/domain';
import { Divider, IconButton } from '@hamsterbase-modules/ui';
import { Copy, Highlighter, Pencil, Trash2, Underline, X } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { DesktopAnnotationColorPicker } from '@/library/view/shared/components/DesktopAnnotationColorPicker/DesktopAnnotationColorPicker';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';

export function EbookMarkToolbar({
  color,
  style,
  showShortcuts = false,
  onStyleChange,
  onColorChange,
  onNote,
  onCopy,
  onDelete,
  onDismiss,
}: {
  readonly color?: string;
  readonly style?: string;
  readonly showShortcuts?: boolean;
  readonly onStyleChange: (style: EbookAnnotationStyle) => void;
  readonly onColorChange: (color: string) => void;
  readonly onNote: () => void;
  readonly onCopy: () => void;
  readonly onDelete?: () => void;
  readonly onDismiss: () => void;
}) {
  return (
    <div
      className={annotationStyles.Toolbar}
      role="toolbar"
      aria-label={localize('annotation.actions')}
    >
      <IconButton
        variant="ghost"
        aria-label={localize('ebook.highlight')}
        title={localize('ebook.highlight')}
        pressed={style === 'highlight'}
        data-testid="ebook-mark-highlight"
        onClick={() => onStyleChange('highlight')}
      >
        <Highlighter size={16} strokeWidth={1.5} />
      </IconButton>
      <IconButton
        variant="ghost"
        aria-label={localize('ebook.underline')}
        title={localize('ebook.underline')}
        pressed={style === 'underline'}
        data-testid="ebook-mark-underline"
        onClick={() => onStyleChange('underline')}
      >
        <Underline size={16} strokeWidth={1.5} />
      </IconButton>
      <Divider orientation="vertical" length={16} className={annotationStyles.ToolbarDivider} />
      <DesktopAnnotationColorPicker
        value={color ? displayAnnotationColor(color) : undefined}
        testIdPrefix="ebook-mark-color-"
        showShortcut={showShortcuts}
        onChange={onColorChange}
      />
      <Divider orientation="vertical" length={16} className={annotationStyles.ToolbarDivider} />
      <IconButton
        variant="ghost"
        aria-label={localize('common.copy')}
        title={showShortcuts ? `${localize('common.copy')} (C)` : localize('common.copy')}
        aria-keyshortcuts={showShortcuts ? 'C' : undefined}
        onClick={onCopy}
      >
        <Copy size={16} strokeWidth={1.5} />
      </IconButton>
      <IconButton
        variant="ghost"
        aria-label={localize('annotation.addNote')}
        title={
          showShortcuts ? `${localize('annotation.addNote')} (N)` : localize('annotation.addNote')
        }
        aria-keyshortcuts={showShortcuts ? 'N' : undefined}
        data-testid="ebook-mark-note"
        onClick={onNote}
      >
        <Pencil size={16} strokeWidth={1.5} />
      </IconButton>
      {onDelete && (
        <IconButton
          variant="ghost"
          aria-label={localize('annotation.delete')}
          title={localize('annotation.delete')}
          data-testid="ebook-mark-delete"
          onClick={onDelete}
        >
          <Trash2 size={16} strokeWidth={1.5} />
        </IconButton>
      )}
      <IconButton variant="ghost" aria-label={localize('common.close')} onClick={onDismiss}>
        <X size={16} strokeWidth={1.5} />
      </IconButton>
    </div>
  );
}
