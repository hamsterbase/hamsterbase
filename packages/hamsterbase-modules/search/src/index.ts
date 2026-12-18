export interface SearchDocument {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly tags: readonly string[];
  readonly importedAt: number;
}

interface IndexedWebpage<T extends SearchDocument> {
  readonly webpage: T;
  readonly title: string;
  readonly domain: string;
  readonly url: string;
  readonly tags: readonly string[];
}

// 标题命中优先于标签、域名和链接；同一字段内前缀和词首命中优先于中间命中。
const SCORE = {
  titleExact: 120,
  titlePrefix: 90,
  titleWord: 70,
  titleContains: 50,
  tagExact: 60,
  tagPrefix: 40,
  tagContains: 30,
  domainPrefix: 35,
  domainContains: 25,
  urlContains: 10,
  phraseInTitle: 30,
} as const;

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/**
 * 网页的本地搜索索引：只读取目录摘要中的标题、域名、链接和标签，
 * 不加载正文，输入时即时返回结果。资料库变化后重新创建。
 */
export class WebpageSearchIndex<T extends SearchDocument> {
  private readonly entries: readonly IndexedWebpage<T>[];

  constructor(webpages: readonly T[], domainOf: (url: string) => string) {
    this.entries = webpages.map((webpage) => ({
      webpage,
      title: normalize(webpage.title),
      domain: normalize(domainOf(webpage.url)),
      url: normalize(webpage.url),
      tags: webpage.tags.map(normalize),
    }));
  }

  /** 每个关键词都需命中任一字段；按得分排序，同分时新导入的在前。 */
  search(query: string, limit: number): readonly T[] {
    const phrase = normalize(query).trim().replace(/\s+/g, ' ');
    if (!phrase || limit <= 0) return [];
    const terms = [...new Set(phrase.split(' '))];
    const matches: { readonly webpage: T; readonly score: number }[] = [];
    for (const entry of this.entries) {
      let score = 0;
      for (const term of terms) {
        const termScore = scoreTerm(entry, term);
        if (termScore === 0) {
          score = 0;
          break;
        }
        score += termScore;
      }
      if (score === 0) continue;
      if (terms.length > 1 && entry.title.includes(phrase)) score += SCORE.phraseInTitle;
      if (entry.title === phrase) score += SCORE.titleExact;
      matches.push({ webpage: entry.webpage, score });
    }
    matches.sort(
      (left, right) =>
        right.score - left.score ||
        right.webpage.importedAt - left.webpage.importedAt ||
        left.webpage.id.localeCompare(right.webpage.id),
    );
    return matches.slice(0, limit).map((match) => match.webpage);
  }
}

function normalize(value: string): string {
  return value.normalize('NFKC').toLowerCase();
}

function scoreTerm(entry: IndexedWebpage<SearchDocument>, term: string): number {
  let best = scoreText(entry.title, term, SCORE.titlePrefix, SCORE.titleWord, SCORE.titleContains);
  for (const tag of entry.tags) {
    if (tag === term) best = Math.max(best, SCORE.tagExact);
    else if (tag.startsWith(term)) best = Math.max(best, SCORE.tagPrefix);
    else if (tag.includes(term)) best = Math.max(best, SCORE.tagContains);
  }
  if (entry.domain.startsWith(term)) best = Math.max(best, SCORE.domainPrefix);
  else if (entry.domain.includes(term)) best = Math.max(best, SCORE.domainContains);
  if (best === 0 && entry.url.includes(term)) best = SCORE.urlContains;
  return best;
}

function scoreText(
  text: string,
  term: string,
  prefix: number,
  word: number,
  contains: number,
): number {
  let index = text.indexOf(term);
  if (index < 0) return 0;
  if (index === 0) return prefix;
  // 任一命中位于词首即按词首计分，例如 “react hooks” 中的 “hooks”。
  while (index > 0) {
    if (!WORD_CHARACTER.test(text[index - 1]!)) return word;
    index = text.indexOf(term, index + 1);
  }
  return contains;
}

// jieba_query 接收普通文字，FTS 运算符和标点不进入查询表达式。
export function normalizeBodyQuery(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 512);
}
