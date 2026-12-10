const MAX_TERMS = 32;
// 中文等不以空格分词的文字在整词未命中时才拆成片段，片段过长时逐段查找代价过高。
const MAX_FRAGMENT_TERM_LENGTH = 32;
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

export type SearchHighlightRange = readonly [start: number, end: number];

/**
 * 从搜索框内容提取需要高亮的关键词：既保留按空白拆分的完整词（与标题、网址和标签搜索一致），
 * 也加入去掉标点后的片段（与本地正文搜索一致）。
 */
export function searchHighlightTerms(query: string): readonly string[] {
  const terms = new Set<string>();
  for (const word of query.normalize('NFKC').toLowerCase().split(/\s+/)) {
    if (word) terms.add(word);
    for (const part of word.split(/[^\p{L}\p{M}\p{N}]+/u)) if (part) terms.add(part);
  }
  return [...terms].slice(0, MAX_TERMS);
}

/** 返回文本中需要高亮的区间（按原文位置升序且互不重叠），全角、大小写不同的写法同样命中。 */
export function searchHighlightRanges(
  text: string,
  terms: readonly string[],
): readonly SearchHighlightRange[] {
  if (!text || terms.length === 0) return [];
  // 逐字符归一化并记录每个归一化字符对应的原文区间，归一化改变长度时仍能映射回原文。
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const char of text) {
    const part = char.normalize('NFKC').toLowerCase();
    for (let index = 0; index < part.length; index++) {
      starts.push(offset);
      ends.push(offset + char.length);
    }
    folded += part;
    offset += char.length;
  }

  const ranges: [number, number][] = [];
  const mark = (needle: string): boolean => {
    let found = false;
    for (
      let index = folded.indexOf(needle);
      index >= 0;
      index = folded.indexOf(needle, index + needle.length)
    ) {
      ranges.push([starts[index]!, ends[index + needle.length - 1]!]);
      found = true;
    }
    return found;
  };

  for (const term of terms) {
    if (mark(term)) continue;
    if (term.length > MAX_FRAGMENT_TERM_LENGTH || !UNSPACED_SCRIPT.test(term)) continue;
    // 本地正文按中文分词匹配，整词可能分散出现，此时高亮文中出现的最长连续片段（至少两个字）。
    let start = 0;
    while (start < term.length - 1) {
      let end = term.length;
      while (end - start >= 2 && !folded.includes(term.slice(start, end))) end--;
      if (end - start >= 2) {
        mark(term.slice(start, end));
        start = end;
      } else {
        start++;
      }
    }
  }

  ranges.sort((left, right) => left[0] - right[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
