import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { displayAnnotationColor } from '@/base/webpage-annotations/webpageAnnotations';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileEmptyState } from '@/mobile/view/shared/components/MobileEmptyState/MobileEmptyState';
import { MobileSheet } from '@/mobile/view/shared/components/MobileSheet/MobileSheet';
import './mobileAnnotationListSheet.css';

/** 当前网页的批注列表：点原文跳到正文，点笔记编辑。 */
export function MobileAnnotationListSheet({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const reader = useService(IMobileReaderService);
  useWatchEvent(reader.onDidChange);
  const { items } = reader.annotations;

  return (
    <MobileSheet
      open={open}
      title={localize('library.annotations')}
      testId="mobile-annotation-list"
      onClose={onClose}
    >
      {items.length === 0 ? (
        <MobileEmptyState
          title={localize('annotation.empty')}
          description={localize('annotation.emptyDescription')}
        />
      ) : (
        <ul className="m-annotation-list">
          {items.map((annotation) => (
            <li
              key={annotation.id}
              className="m-annotation-item"
              data-annotation-color={displayAnnotationColor(annotation.color)}
              data-testid="mobile-annotation-item"
            >
              <button
                type="button"
                className="m-annotation-item-text"
                onClick={() => {
                  onClose();
                  reader.revealAnnotation(annotation.id);
                }}
              >
                <mark className="m-annotation-mark">{annotation.text}</mark>
              </button>
              <button
                type="button"
                className={
                  annotation.note.trim()
                    ? 'm-annotation-item-note'
                    : 'm-annotation-item-note is-empty'
                }
                data-testid="mobile-annotation-edit"
                onClick={() => {
                  onClose();
                  reader.annotations.edit(annotation.id);
                }}
              >
                {annotation.note.trim() || localize('annotation.notePlaceholder')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </MobileSheet>
  );
}
