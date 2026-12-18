import { Copy, Pencil } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import type { MobileAnnotationBounds } from '@/mobile/services/reader/MobileReaderAnnotations';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileAnnotationColors } from '@/mobile/view/shared/components/MobileAnnotationColors/MobileAnnotationColors';
import './mobileSelectionBar.css';

const BAR_HEIGHT = 46;
const TOP_CLEARANCE = 60;
const BOTTOM_CLEARANCE = 16;
/** 预留给选区下方水滴拖拽手柄的净空。 */
const GAP_BELOW_HANDLES = 28;
/** 选区过靠上时系统菜单会下翻至选区下方，此时回退到底部悬浮位避免重叠。 */
const TOP_FLIP_THRESHOLD = 124;

function resolveFloatingTop(bounds: MobileAnnotationBounds | undefined): number | undefined {
  if (!bounds || bounds.top < TOP_FLIP_THRESHOLD + bounds.safeTop) return undefined;
  const topClearance = TOP_CLEARANCE + bounds.safeTop;
  const bottomClearance = BOTTOM_CLEARANCE + bounds.safeBottom;
  const maxTop = bounds.pageHeight - bottomClearance - BAR_HEIGHT;
  const below = Math.round(bounds.bottom + GAP_BELOW_HANDLES);
  return below >= topClearance && below <= maxTop ? below : undefined;
}

/**
 * 选中正文后的就地胶囊工具栏：点颜色直接高亮，点铅笔高亮并写备注，点复制拷贝所选文字。
 * 选区上方留给系统原生菜单，自定义胶囊浮在选区下方水滴手柄下侧，靠边时回退到底栏。
 */
export function MobileSelectionBar() {
  const { annotations } = useService(IMobileReaderService);
  useWatchEvent(annotations.onDidChange);

  const top = resolveFloatingTop(annotations.selectionBounds);

  return (
    <div
      className={
        top === undefined
          ? 'm-reader-dock m-glass m-selection-bar'
          : 'm-glass m-selection-bar is-floating'
      }
      style={top === undefined ? undefined : { top: `${top}px` }}
      role="toolbar"
      aria-label={localize('annotation.add')}
      data-testid="mobile-selection-bar"
    >
      <MobileAnnotationColors
        disabled={annotations.busy}
        onChange={(color) => void annotations.highlight(color)}
      />
      <span className="m-selection-sep" aria-hidden />
      <button
        type="button"
        className="m-icon-button m-selection-action"
        disabled={annotations.busy}
        aria-label={localize('annotation.addNote')}
        data-testid="mobile-selection-note"
        onClick={() => void annotations.highlight('yellow', true)}
      >
        <Pencil aria-hidden size={17} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className="m-icon-button m-selection-action"
        disabled={annotations.busy}
        aria-label={localize('common.copy')}
        data-testid="mobile-selection-copy"
        onClick={() => void annotations.copySelection()}
      >
        <Copy aria-hidden size={17} strokeWidth={1.8} />
      </button>
    </div>
  );
}
