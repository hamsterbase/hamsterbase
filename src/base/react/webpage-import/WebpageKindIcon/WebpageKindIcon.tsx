import { FileText, Link2 } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import './webpageKindIcon.css';

/** 网页列表域名前的类型图标：离线快照用文档图标，仅保存链接的书签用链接图标。 */
export function WebpageKindIcon({
  fileType,
  size = 12,
  strokeWidth = 1.75,
}: {
  fileType: string;
  size?: number;
  strokeWidth?: number;
}) {
  const bookmark = fileType === 'url';
  const label = localize(bookmark ? 'import.bookmark' : 'import.snapshotKind');
  const Icon = bookmark ? Link2 : FileText;
  return (
    <span
      className="hb-webpage-kind"
      role="img"
      aria-label={label}
      title={label}
      data-webpage-kind={bookmark ? 'bookmark' : 'snapshot'}
    >
      <Icon aria-hidden size={size} strokeWidth={strokeWidth} />
    </span>
  );
}
