import { Plus } from 'lucide-react';
import { localize } from '@/base/locales/nls';

/** 主 Tab 页右上角的导入入口，与「更多」按钮共用圆形玻璃顶栏按钮样式。 */
export function MobileImportButton({ onClick }: { onClick(): void }) {
  return (
    <button
      className="m-glass m-top-action"
      type="button"
      aria-label={localize('import.heading')}
      data-testid="mobile-import-open"
      onClick={onClick}
    >
      <Plus aria-hidden size={18} strokeWidth={1.75} />
    </button>
  );
}
