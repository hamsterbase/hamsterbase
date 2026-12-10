import { Divider, IconButton } from '@hamsterbase/ui';
import { localize } from '@/base/locales/nls';
import { Copy, Pencil, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useService } from '@/base/react/useService';
import { annotationStyles } from '@/library/view/shared/styles/annotationStyles';
import { desktopTestIds } from '@/library/view/shared/desktopTestIds';
import { DesktopAnnotationColorPicker } from '@/library/view/shared/components/DesktopAnnotationColorPicker/DesktopAnnotationColorPicker';
import { IDesktopOverlayService } from '@/library/workbench/overlay/desktopOverlayService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import {
  DESKTOP_ANNOTATION_ID,
  DesktopAnnotationController,
} from '@/library/view/overlays/DesktopAnnotationOverlay/components/DesktopAnnotationController';

export function DesktopAnnotationOverlay() {
  const service = useService(IDesktopOverlayService);
  useWatchEvent(service.onOverlayChange);
  const controller = service.getOverlay<DesktopAnnotationController>(DESKTOP_ANNOTATION_ID);
  useWatchEvent(controller?.onStatusChange);
  if (!controller) return null;
  const { options, note, editingNote, color, saving, error } = controller;
  const width = editingNote ? options.width : Math.min(280, options.width);
  const left = Math.max(
    4,
    Math.min(options.container.clientWidth - width - 4, options.left + (options.width - width) / 2),
  );
  return createPortal(
    <div
      ref={controller.setComposerElement}
      className={annotationStyles.Composer}
      data-testid={desktopTestIds.annotationComposer}
      style={{
        zIndex: controller.zIndex,
        left,
        top: editingNote
          ? Math.max(44, Math.min(options.top, options.container.clientHeight - 240))
          : options.top,
        width,
      }}
    >
      <div className={annotationStyles.Toolbar}>
        <DesktopAnnotationColorPicker
          disabled={saving}
          value={color}
          onChange={(value) => controller.setColor(value)}
        />
        <Divider orientation="vertical" length={16} className={annotationStyles.ToolbarDivider} />
        <IconButton
          variant="ghost"
          aria-label={localize('common.copy')}
          title={`${localize('common.copy')} (C)`}
          aria-keyshortcuts="C"
          disabled={saving}
          type="button"
          onClick={() => void controller.copy()}
        >
          <Copy size={16} strokeWidth={1.5} />
        </IconButton>
        <IconButton
          variant="ghost"
          aria-label={localize('annotation.addNote')}
          aria-expanded={editingNote}
          title={`${localize('annotation.addNote')} (N)`}
          aria-keyshortcuts="N"
          disabled={saving}
          type="button"
          onClick={() => controller.editNote(true)}
        >
          <Pencil size={16} strokeWidth={1.5} />
        </IconButton>
        <IconButton
          variant="ghost"
          aria-label={localize('common.close')}
          disabled={saving}
          type="button"
          onClick={() => controller.close()}
        >
          <X size={16} strokeWidth={1.5} />
        </IconButton>
      </div>
      {editingNote ? (
        <div className={annotationStyles.ComposerEditor}>
          <textarea
            autoFocus={options.selection.initialNote === undefined}
            id="annotation-note"
            aria-label={localize('annotation.addNote')}
            className={annotationStyles.NoteInput}
            disabled={saving}
            placeholder={localize('annotation.notePlaceholder')}
            rows={1}
            value={note}
            onChange={(event) => controller.setNote(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                (event.metaKey || event.ctrlKey) &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void controller.save();
              }
            }}
          />
          <div className={annotationStyles.ComposerActions}>
            <button
              className={annotationStyles.SecondaryButton}
              disabled={saving}
              type="button"
              onClick={() => controller.editNote(false)}
            >
              {localize('common.cancel')}
            </button>
            <button
              className={annotationStyles.PrimaryButton}
              disabled={saving}
              type="button"
              onClick={() => void controller.save()}
            >
              {saving ? localize('annotation.saving') : localize('annotation.save')}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className={annotationStyles.Error}>{error}</p> : null}
    </div>,
    options.container,
  );
}
