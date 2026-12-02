import { Link2 } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import './bookmarkBadge.css';

/** 书签阅读页顶栏中央的类型标签，占据快照页「原文 / 阅读」切换的位置。 */
export function BookmarkBadge({ className }: { className?: string }) {
  return (
    <span
      className={className ? `hb-bookmark-badge ${className}` : 'hb-bookmark-badge'}
      data-testid="bookmark-badge"
    >
      <Link2 aria-hidden size={13} strokeWidth={1.75} />
      {localize('import.bookmark')}
    </span>
  );
}
