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
        if (event.button === 0 && event.target === event.currentTarget) onClose();
      }}
    >
      <section
        {...props}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={searchStyles.Panel}
        // 面板内只有输入框可聚焦，点击其他区域时保持输入焦点。
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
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
