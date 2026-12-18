import type { EbookAnnotationStyle } from '@hamsterbase/domain';
import { Popover } from '@hamsterbase-modules/ui';
import { useRef } from 'react';
import { EbookMarkToolbar } from '../EbookMarkToolbar/EbookMarkToolbar';
import type { EbookViewportRect } from '@/services/ebook/common/EbookReaderSession';
import { ebookReaderStyles } from '@/library/view/modules/EbookReader/styles/ebookReaderStyles';

/** 正文选区上方的标记工具条：选择样式或颜色即创建批注。 */
export function EbookSelectionPopover({
  rect,
  defaultColor,
  onMark,
  onNote,
  onCopy,
  onDismiss,
}: {
  readonly rect: EbookViewportRect;
  readonly defaultColor?: string;
  readonly onMark: (change: { style?: EbookAnnotationStyle; color?: string }) => void;
  readonly onNote: () => void;
  readonly onCopy: () => void;
  readonly onDismiss: () => void;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span
        ref={anchorRef}
        aria-hidden
        className={ebookReaderStyles.AnchorBox}
        style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      />
      <Popover
        key={`${rect.left}:${rect.top}:${rect.width}:${rect.height}`}
        anchor={anchorRef}
        side="top"
        align="center"
        padding="none"
        className={ebookReaderStyles.MarkPopover}
        open
        autoFocus={false}
        restoreFocus={false}
        onOpenChange={(open) => {
          if (!open) onDismiss();
        }}
        data-testid="ebook-selection-toolbar"
      >
        <EbookMarkToolbar
          color={defaultColor}
          showShortcuts
          onDismiss={onDismiss}
          onStyleChange={(style) => onMark({ style })}
          onColorChange={(color) => onMark({ color })}
          onNote={onNote}
          onCopy={onCopy}
        />
      </Popover>
    </>
  );
}
