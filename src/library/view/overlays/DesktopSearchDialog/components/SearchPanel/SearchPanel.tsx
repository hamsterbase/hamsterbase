import type { ReactNode } from 'react';
import { searchStyles } from '@/library/view/overlays/DesktopSearchDialog/styles/searchStyles';

interface SearchPanelProps {
  readonly label: string;
  readonly zIndex: number;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly 'data-testid'?: string;
}

/** 搜索面板外壳：透明遮罩上居中的浮层，按 Esc 或点击外部关闭。 */
export function SearchPanel({ label, zIndex, onClose, children, ...props }: SearchPanelProps) {
  return (
    <div
      className={searchStyles.Layer}
      style={{ zIndex }}
      onMouseDown={(event) => {
        // 遮罩的默认聚焦会覆盖关闭时恢复的焦点。
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        if (event.button === 0 && event.target === event.currentTarget) onClose();
      }}
    >
      <section
        {...props}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={searchStyles.Panel}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          } else if (event.key === 'Tab') {
            event.preventDefault();
          }
        }}
      >
        {children}
      </section>
    </div>
  );
}
