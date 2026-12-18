import { ebookFileTypeLabel } from '@/base/ebook-reader/ebookLabels';
import './ebookFormatIcon.css';

/** 书架作者前的格式标识：与元信息同色的小号字标，只作区分不抢视线。 */
export function EbookFormatIcon({ fileType }: { readonly fileType: string }) {
  return (
    <span className="hb-ebook-format" data-ebook-format={fileType}>
      {ebookFileTypeLabel(fileType)}
    </span>
  );
}
