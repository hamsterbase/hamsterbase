import type { ReactNode } from 'react';
import { searchHighlightRanges } from './searchHighlight';

export interface MobileSearchHighlightProps {
  readonly text: string;
  /** 由 searchHighlightTerms 从搜索框内容生成的关键词；未提供时原样显示文本。 */
  readonly terms?: readonly string[];
}

/** 用 <mark> 标出文本中与搜索关键词匹配的部分。 */
export function MobileSearchHighlight({ text, terms = [] }: MobileSearchHighlightProps) {
  const ranges = searchHighlightRanges(text, terms);
  if (ranges.length === 0) return text;

  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(
      <mark key={start} className="m-search-mark">
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}
