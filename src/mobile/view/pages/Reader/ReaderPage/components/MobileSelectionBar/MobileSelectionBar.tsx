import { Pencil } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import { useService } from '@/base/react/useService';
import { useWatchEvent } from '@/base/react/useWatchEvent';
import { IMobileReaderService } from '@/mobile/services/reader/mobileReaderService';
import { MobileAnnotationColors } from '../MobileAnnotationColors/MobileAnnotationColors';
import './mobileSelectionBar.css';

/** 选中正文后替换底部操作栏：点颜色直接高亮，点铅笔高亮并写笔记。固定在底部以避开系统的文字菜单。 */
export function MobileSelectionBar() {
  const { annotations } = useService(IMobileReaderService);
  useWatchEvent(annotations.onDidChange);

  return (
    <div
      className="m-reader-dock m-glass m-selection-bar"
      role="toolbar"
      aria-label={localize('annotation.add')}
      data-testid="mobile-selection-bar"
    >
      <MobileAnnotationColors
        disabled={annotations.busy}
        onChange={(color) => void annotations.highlight(color)}
      />
      <button
        type="button"
        className="m-reader-dock-btn"
        disabled={annotations.busy}
        aria-label={localize('annotation.addNote')}
        data-testid="mobile-selection-note"
        onClick={() => void annotations.highlight('yellow', true)}
      >
        <Pencil aria-hidden size={18} strokeWidth={1.8} />
      </button>
    </div>
  );
}
