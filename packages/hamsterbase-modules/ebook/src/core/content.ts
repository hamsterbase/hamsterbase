import type {
  ContentBlock,
  ContentContext,
  ContentPage,
  Locator,
  SearchHit,
  SearchOptions,
  SourcePoint,
} from '../types.js';
import type { Engine } from './engine.js';
import {
  check,
  countTokens,
  isCjk,
  isWs,
  offsetOf,
  requireData,
} from './common.js';
import { getCachedTokenCounts } from './cache.js';
import { locator } from './adapter.js';

// Track only the first slice of a continued paragraph, without adding
// internal fields to public ContentBlocks or their cached representation.
const continuations = new WeakSet<Locator>();

function shift(at: Locator, n: number): Locator {
  return locator({ ...at.source, char: (at.source.char ?? 0) + n });
}
function slice(block: ContentBlock, start: number, end?: number): ContentBlock {
  return {
    ...block,
    text: block.text.slice(start, end),
    location: start ? shift(block.location, start) : block.location,
  };
}

async function* blocks(
  book: Engine,
  unit: number,
  signal?: AbortSignal
): AsyncGenerator<{ block: ContentBlock; tokens?: number }> {
  const source = book.adapter.units[unit].start;
  let char = 0;
  for await (const part of book.texts(unit, signal)) {
    const cachedTokens = getCachedTokenCounts(part);
    const validTokens =
      cachedTokens && cachedTokens.length === part.blocks.length
        ? cachedTokens
        : undefined;
    for (let i = 0; i < part.blocks.length; i++) {
      const block = part.blocks[i];
      check(signal);
      const { offset, text, headingLevel } = block;
      const at =
        source.kind === 'page'
          ? { ...source, char }
          : { ...source, offset, char: 0 };
      const location = locator(at);
      if (block.continued || (part.continued && i === 0))
        continuations.add(location);
      yield {
        block: {
          text,
          location,
          type: headingLevel
            ? 'heading'
            : source.kind === 'page'
            ? 'text'
            : 'paragraph',
          headingLevel,
        },
        tokens: validTokens ? validTokens[i] : undefined,
      };
      char += text.length + 1;
    }
  }
}

// Count CJK characters and words, keeping a hard bound even for unbroken strings.
// Split only on Unicode scalar boundaries. Text offsets in the DOM remain UTF-16.
function boundaries(text: string) {
  const ends: number[] = [];
  const len = text.length;
  for (let i = 0; i < len; ) {
    const c = text.charCodeAt(i);
    if (isCjk(c)) {
      i++;
      ends.push(i);
    } else if (isWs(c)) {
      i++;
    } else {
      let cp = 0;
      while (i < len && cp < 32) {
        const ch = text.charCodeAt(i);
        if (isCjk(ch) || isWs(ch)) break;
        if (ch >= 0xd800 && ch <= 0xdbff && i + 1 < len) {
          const lo = text.charCodeAt(i + 1);
          if (lo >= 0xdc00 && lo <= 0xdfff) i += 2;
          else i += 1;
        } else i += 1;
        cp++;
      }
      ends.push(i);
    }
  }
  return ends;
}
interface Start {
  unit: number;
  point: SourcePoint;
  block: number;
}
const STARTS_KEY = 'content/starts/v2';
function validStarts(value: unknown, unitCount: number): value is Start[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (s) =>
        !!s &&
        typeof s === 'object' &&
        Number.isInteger((s as Start).unit) &&
        (s as Start).unit >= 0 &&
        (s as Start).unit < unitCount &&
        !!(s as Start).point &&
        typeof (s as Start).point.kind === 'string' &&
        Number.isInteger((s as Start).block) &&
        (s as Start).block >= 0
    )
  );
}
async function* pages(
  book: Engine,
  first: number,
  last: number,
  signal?: AbortSignal,
  onlyUnit?: number
): AsyncGenerator<ContentPage> {
  const { units, rendition } = book.adapter;
  const fixed = rendition.layout === 'fixed';
  // A local context must not read or overwrite the whole-book page table.
  const cacheStarts = !fixed && onlyUnit === undefined && book.cache.enabled;
  const cachedStarts = cacheStarts
    ? await book.cache.get<unknown>(STARTS_KEY)
    : undefined;
  const starts: Start[] = validStarts(cachedStarts, units.length)
    ? cachedStarts
    : [];
  // A complete index lets a cold reader start directly in the containing unit.
  const resume = starts[first - 1];
  let page = fixed || resume ? first : 1;
  let items: ContentBlock[] = [],
    count = 0,
    unitStart = 0,
    blockStart: number | undefined;
  const saveStarts = cacheStarts && !starts.length;
  const finish = (at: SourcePoint) => {
    const location = items[0]?.location ?? locator(at);
    const value = { page: page++, blocks: items, location };
    if (saveStarts)
      starts.push({
        unit: unitStart,
        point: location.source,
        block: blockStart ?? 0,
      });
    items = [];
    count = 0;
    blockStart = undefined;
    return value;
  };
  const begin = onlyUnit ?? (fixed ? first - 1 : resume?.unit ?? 0);
  const end = onlyUnit === undefined ? units.length : onlyUnit + 1;
  let resumed = !resume;
  for (let u = begin; u < end; u++) {
    check(signal);
    const unit = units[u];
    const single = fixed || unit.fixed;
    if (single && items.length) {
      const value = finish(unit.start);
      if (value.page >= first) yield value;
      if (page > last) return;
    }
    let blockIdx = 0;
    for await (const entry of blocks(book, u, signal)) {
      const curBlock = blockIdx++;
      let item = entry.block;
      let tokLen = entry.tokens;
      if (single) {
        items.push(item);
        continue;
      }
      if (!resumed && resume && u === resume.unit) {
        if (curBlock < resume.block) continue;
        resumed = true;
        if (curBlock === resume.block && resume.point.char) {
          item = slice(item, resume.point.char);
          tokLen = undefined;
        }
      }
      const tokenCount = tokLen ?? countTokens(item.text);
      // Prefer intact paragraphs. Long paragraphs may span several pages.
      if (
        count &&
        (count >= 1000 || (tokenCount <= 1000 && count + tokenCount > 1000))
      ) {
        const value = finish(unit.start);
        if (value.page >= first) yield value;
        if (page > last) return;
      }
      if (count + tokenCount <= 1000) {
        if (!items.length) {
          unitStart = u;
          blockStart = curBlock;
        }
        count += tokenCount;
        items.push(item);
        continue;
      }
      const ends = boundaries(item.text);
      let from = 0;
      for (let i = 0; i < ends.length; ) {
        if (!items.length) {
          unitStart = u;
          blockStart = curBlock;
        }
        const take = Math.min(1000 - count, ends.length - i);
        count += take;
        i += take;
        if (i === ends.length) break;
        items.push(slice(item, from, ends[i - 1]));
        from = ends[i - 1];
        const value = finish(unit.start);
        if (value.page >= first) yield value;
        if (page > last) return;
      }
      if (!items.length) {
        unitStart = u;
        blockStart = curBlock;
      }
      items.push(from ? slice(item, from) : item);
    }
    if (single) {
      unitStart = u;
      const value = finish(unit.start);
      if (value.page >= first) yield value;
      if (page > last) return;
    }
  }
  if (items.length || page === 1) {
    const value = finish(units[begin].start);
    if (value.page >= first) yield value;
  }
  if (saveStarts) await book.cache.set(STARTS_KEY, starts);
}

export async function contentCount(book: Engine, signal?: AbortSignal) {
  if (book.adapter.rendition.layout === 'fixed')
    return book.adapter.units.length;
  const starts = await book.cache.get<unknown>(STARTS_KEY);
  if (validStarts(starts, book.adapter.units.length)) return starts.length;
  let count = 0;
  for await (const page of pages(book, 1, Infinity, signal)) count = page.page;
  return count;
}
export async function contentPage(
  book: Engine,
  n: number,
  signal?: AbortSignal
) {
  requireData(Number.isSafeInteger(n) && n >= 1, '页码无效');
  for await (const page of pages(book, n, n, signal)) return page;
  throw new RangeError('页码超出书籍范围');
}

// A PDF page is a unit. For reflowable books paginate locally from the unit
// containing the locator, so looking up a passage never scans the book prefix.
export async function around(
  book: Engine,
  location: Locator,
  before: number,
  after: number,
  maxPages: number,
  signal?: AbortSignal
): Promise<ContentContext> {
  const point = location.source,
    pos = book.unitFor(point);
  requireData(pos >= 0 && pos < book.adapter.units.length, '位置无效');
  const result: ContentBlock[] = [];
  if (!before && !after) return { location, blocks: result };

  let back = Math.floor((maxPages - 1) / 2);
  let forward = maxPages - 1 - back;
  const localPages = (unit: number) => pages(book, 1, Infinity, signal, unit);

  // Keep a sliding suffix while locating the anchor or reading a previous
  // unit. Empty pages count toward the limit even when they yield no text.
  const prior: { blocks: readonly ContentBlock[]; size: number }[] = [];
  let length = 0;
  function remember(page: ContentPage, limit: number) {
    if (!before || !limit) return;
    const size = page.blocks.reduce((n, b) => n + b.text.length, 0);
    prior.push({ blocks: page.blocks, size });
    length += size;
    while (prior.length > limit || length - prior[0].size >= before)
      length -= prior.shift()!.size;
  }
  function prepend(items: readonly ContentBlock[]) {
    for (let i = items.length - 1; i >= 0 && before > 0; i--) {
      const block = items[i];
      const start = Math.max(0, block.text.length - before);
      result.unshift(start ? slice(block, start) : block);
      before -= block.text.length - start;
    }
  }
  function append(items: readonly ContentBlock[]) {
    for (const block of items) {
      if (after <= 0) break;
      result.push(block.text.length > after ? slice(block, 0, after) : block);
      after -= block.text.length;
    }
  }

  let found = false;
  for await (const page of localPages(pos)) {
    if (found) {
      append(page.blocks);
      forward--;
    } else {
      const i = page.blocks.findIndex(({ location: at, text }) => {
        const diff = offsetOf(at.source) - offsetOf(point);
        return (
          diff > 0 ||
          (diff === 0 && (point.char ?? 0) < (at.source.char ?? 0) + text.length)
        );
      });
      if (i < 0) {
        remember(page, back + 1);
        continue;
      }
      found = true;
      const block = page.blocks[i];
      const start = block.location.source;
      const cut =
        offsetOf(start) === offsetOf(point)
          ? Math.max(0, (point.char ?? 0) - (start.char ?? 0))
          : 0;
      const begin = Math.max(0, cut - before);
      if (begin < cut || after) result.push(slice(block, begin, cut + after));
      before -= cut - begin;
      after -= block.text.length - cut;
      prepend(page.blocks.slice(0, i));
      if (after > 0) append(page.blocks.slice(i + 1));
    }
    if (!forward || after <= 0) break;
  }
  // An empty page or a locator at the very end still occupies the center.
  if (!found && prior.length) prepend(prior.pop()!.blocks);
  for (
    let u = pos + 1;
    forward > 0 && after > 0 && u < book.adapter.units.length;
    u++
  ) {
    for await (const page of localPages(u)) {
      append(page.blocks);
      if (--forward === 0 || after <= 0) break;
    }
  }
  for (let u = pos - 1; before > 0 && back > 0; u--) {
    while (prior.length && before > 0 && back > 0) {
      prepend(prior.pop()!.blocks);
      back--;
    }
    if (u < 0 || !before || !back) break;
    length = 0;
    for await (const page of localPages(u)) remember(page, back);
  }
  return { location, blocks: result };
}

export async function* search(
  book: Engine,
  query: string,
  o: SearchOptions,
  fold?: (text: string) => string
): AsyncGenerator<SearchHit> {
  const { fromPage = 1, toPage = Infinity, limit = Infinity, signal } = o;
  requireData(
    Number.isSafeInteger(fromPage) &&
      fromPage >= 1 &&
      toPage >= fromPage &&
      (toPage === Infinity || Number.isSafeInteger(toPage)) &&
      (limit === Infinity || (Number.isSafeInteger(limit) && limit >= 0)),
    '搜索范围无效'
  );
  if (!query || !limit) return;
  if (fold) query = fold(query);
  const re = new RegExp(
    query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    o.caseSensitive ? 'gu' : 'giu'
  );
  // Classify queries where indexOf is proven identical to RegExp /gu or /giu:
  // - Case-sensitive: identical for any query free of lone UTF-16 surrogates.
  // - Case-insensitive: among all Unicode scalars, only U+0130 expands under
  //   toLowerCase() (none shrink) and only U+017F folds to ASCII 's'/'S' without
  //   lowercasing to 's'; CJK and ASCII non-letters have no case-folding partners.
  let hasLoneSurrogate = false;
  let allAsciiOrCjk = true;
  let hasAsciiLetter = false;
  let hasAsciiS = false;
  for (let i = 0; i < query.length; i++) {
    const c = query.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      if (
        i + 1 < query.length &&
        query.charCodeAt(i + 1) >= 0xdc00 &&
        query.charCodeAt(i + 1) <= 0xdfff
      ) {
        allAsciiOrCjk = false;
        i++;
      } else {
        hasLoneSurrogate = true;
        allAsciiOrCjk = false;
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      hasLoneSurrogate = true;
      allAsciiOrCjk = false;
    } else if (c < 128) {
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
        hasAsciiLetter = true;
        if (c === 83 || c === 115) hasAsciiS = true;
      }
    } else if (!isCjk(c)) {
      allAsciiOrCjk = false;
    }
  }
  const exactIndexOf =
    (!!o.caseSensitive && !hasLoneSurrogate) ||
    (!o.caseSensitive && allAsciiOrCjk && !hasAsciiLetter);
  const foldIndexOf = !exactIndexOf && !o.caseSensitive && allAsciiOrCjk;
  const needle = exactIndexOf ? query : foldIndexOf ? query.toLowerCase() : '';
  const qLen = query.length;
  let hits = 0;
  // Only carry a suffix across slices of the same paragraph. Keep its original
  // page and anchor so a match spanning a page boundary starts on the right page.
  let tail: { text: string; at: Locator; page: number }[] = [];
  for await (const page of pages(book, fromPage, toPage, signal)) {
    for (const block of page.blocks) {
      check(signal);
      const point = block.location.source;
      if (
        point.kind === 'page' ||
        (!point.char && !continuations.has(block.location))
      )
        tail = [];
      let text: string;
      if (tail.length === 0) {
        text = block.text;
      } else if (tail.length === 1) {
        text = tail[0].text + block.text;
      } else {
        let prefix = '';
        for (let t = 0; t < tail.length; t++) prefix += tail[t].text;
        text = prefix + block.text;
      }
      tail.push({ text: block.text, at: block.location, page: page.page });
      let consumed = 0;
      // Match equal-length variants, but slice excerpts and anchors from source.
      const folded = fold ? fold(text) : text;
      let hay: string | undefined;
      if (exactIndexOf) {
        hay = folded;
      } else if (foldIndexOf) {
        const lower = folded.toLowerCase();
        if (
          lower.length === folded.length &&
          (!hasAsciiS || !folded.includes('\u017f'))
        )
          hay = lower;
      }
      if (hay !== undefined) {
        let pos = hay.indexOf(needle, 0);
        while (pos >= 0) {
          const start = pos > 24 ? pos - 24 : 0,
            end = pos + qLen;
          consumed = end;
          let n = pos;
          let origin = tail[0];
          for (let t = 0; t < tail.length; t++) {
            const seg = tail[t];
            if (n < seg.text.length) {
              origin = seg;
              break;
            }
            n -= seg.text.length;
          }
          yield {
            page: origin.page,
            location: shift(origin.at, n),
            excerpt: text.slice(start, end + 24),
            matchOffset: pos - start,
            matchLength: qLen,
          };
          if (++hits >= limit) return;
          pos = hay.indexOf(needle, end);
        }
      } else {
        for (const m of folded.matchAll(re)) {
          const i = m.index!,
            start = Math.max(i - 24, 0),
            end = i + m[0].length;
          consumed = end;
          let n = i;
          const origin = tail.find((t) => {
            if (n < t.text.length) return true;
            n -= t.text.length;
            return false;
          })!;
          const location = shift(origin.at, n);
          yield {
            page: origin.page,
            location,
            excerpt: text.slice(start, end + 24),
            matchOffset: i - start,
            matchLength: m[0].length,
          };
          if (++hits >= limit) return;
        }
      }
      let trim = Math.max(consumed, text.length - qLen + 1);
      while (tail.length && trim >= tail[0].text.length)
        trim -= tail.shift()!.text.length;
      if (trim && tail.length) {
        const first = tail[0];
        first.text = first.text.slice(trim);
        first.at = shift(first.at, trim);
      }
    }
  }
}
