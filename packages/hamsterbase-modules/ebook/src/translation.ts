import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { createTranslationBatches as batch } from '@hamsterbase-modules/translation';
import type {
  Book,
  Locator,
  SourcePoint,
  TextLayer,
  TocItem,
  TranslationBlock,
  TranslationContent,
  TranslationScope,
} from './types.js';
import type { IndexedBook } from './core/adapter.js';
import { locator } from './core/adapter.js';
import { bytes, check, EbookError, requireData } from './core/common.js';
import { orderedToc, sourceOrder, shardIndex } from './core/positions.js';

export function translationId(p: SourcePoint) {
  if (p.kind === 'page') return 'page:' + p.page + ':' + (p.char || 0);
  return (p.kind === 'entry' ? 'entry:' + p.href : 'text') + ':' + p.offset;
}

// PDFium reports visual lines. Join adjacent, aligned lines in the same column
// while retaining character positions in the original text layer.
export function pdfParagraphs(layer: TextLayer) {
  const rows: { text: string; char: number; end: number }[] = [];
  let previous: TextLayer['runs'][number] | undefined;
  let char = 0;
  for (const run of layer.runs) {
    const text = run.text.trim();
    const end = char + run.text.length;
    const last = rows[rows.length - 1];
    // Measure alignment on the horizontal axis. A first-line indent can
    // span two CJK characters, independent of the page aspect ratio.
    const glyph = run.width / Math.max(1, Array.from(text).length);
    if (
      text &&
      previous &&
      last &&
      run.y > previous.y &&
      run.y - previous.y < previous.height * 2 &&
      previous.x - run.x <= glyph * 2.5 &&
      run.x - previous.x <= glyph &&
      Math.abs(run.height - previous.height) < previous.height * 0.35 &&
      (!/[.!?。！？：:]$/.test(last.text) ||
        previous.x + previous.width >= run.x + run.width - glyph)
    ) {
      last.text += (/[-\u3000-\u9fff]$/.test(last.text) ? '' : ' ') + text;
      last.end = end;
    } else if (text) rows.push({ text, char, end });
    char = end + 1;
    previous = text ? run : undefined;
  }
  return rows;
}

function chapterBounds(
  index: IndexedBook,
  compare: ReturnType<typeof sourceOrder>,
  toc: readonly TocItem[],
  at: Locator,
  id?: string
) {
  const flat = orderedToc(toc, compare);
  const item =
    id !== undefined
      ? flat.find((t) => t.id === id)
      : flat.filter((t) => compare(t.target.source, at.source) <= 0).pop();
  requireData(id === undefined || item, '章节不存在');
  const start = item?.target.source ?? index.shards[0].start;
  const end = flat.find((t) => compare(t.target.source, start) > 0)?.target
    .source;
  return { start, end, title: item?.title };
}

export async function translationContent(
  book: Book,
  toc: readonly TocItem[],
  at: Locator,
  options: Exclude<TranslationScope, { scope: 'visible' }>,
  signal?: AbortSignal
): Promise<TranslationContent> {
  check(signal);
  const index = book.index as IndexedBook;
  const compare = sourceOrder(index);
  let start: SourcePoint,
    end: SourcePoint | undefined,
    title: string | undefined;
  let remaining = Infinity;
  if (options.scope === 'after') {
    remaining = options.characters;
    requireData(
      Number.isSafeInteger(remaining) && remaining >= 0,
      '预读字数无效'
    );
    start = options.location.source;
  } else if (options.scope === 'page') {
    const page =
      options.page ?? (at.source.kind === 'page' ? at.source.page : 0);
    requireData(
      book.format === 'pdf' &&
        Number.isSafeInteger(page) &&
        page > 0 &&
        page <= index.shards.length,
      '请指定有效的 PDF 页码'
    );
    start = { kind: 'page', page };
    end = { kind: 'page', page: page + 1 };
    title = '第 ' + page + ' 页';
  } else if (options.scope === 'range') {
    start = options.range.start.source;
    end = options.range.end.source;
    requireData(compare(start, end) < 0, '翻译范围无效');
  } else {
    ({ start, end, title } = chapterBounds(
      index,
      compare,
      toc,
      at,
      options.tocId
    ));
  }
  const blocks: TranslationBlock[] = [];
  const first = shardIndex(index.shards, start);
  requireData(first >= 0, '未找到翻译起点');
  for (let i = first; i < index.shards.length && remaining > 0; i++) {
    check(signal);
    const shard = index.shards[i],
      source = shard.start;
    if (end && compare(source, end) >= 0) break;
    const rows: Omit<TranslationBlock, 'hash'>[] = [];
    function add(
      from: SourcePoint,
      until: number,
      text: string,
      type: TranslationBlock['type']
    ) {
      const to = { ...from, char: until };
      if (
        remaining <= 0 ||
        !text.trim() ||
        compare(to, start) <= 0 ||
        (end && compare(from, end) >= 0)
      )
        return;
      if (remaining !== Infinity) remaining -= Array.from(text.trim()).length;
      rows.push({
        id: translationId(from),
        text: text.trim(),
        type,
        language: index.metadata.language,
        range: { start: locator(from), end: locator(to) },
      });
    }
    if (book.format === 'pdf' && source.kind === 'page') {
      const layer = await book.readTextLayer(shard.id, signal);
      for (const row of pdfParagraphs(layer))
        add({ ...source, char: row.char }, row.end, row.text, 'text');
    } else if (shard.kind === 'flow' && source.kind !== 'page') {
      const { blocks: parts } = await book.extractText(shard.id, signal);
      // Inline text before and after a nested block shares a source offset.
      const grouped = new Map<number, string>();
      for (const part of parts)
        grouped.set(part.offset, (grouped.get(part.offset) ?? '') + part.text);
      for (const { offset, headingLevel } of parts) {
        const text = grouped.get(offset);
        if (!text) continue;
        grouped.delete(offset);
        add(
          { ...source, offset, char: 0 },
          text.length,
          text,
          headingLevel ? 'heading' : 'paragraph'
        );
      }
    }
    // Web Crypto is unavailable on HTTP intranets. Use the same SHA-256
    // representation in every environment so cache keys remain portable.
    check(signal);
    for (const row of rows)
      blocks.push({ ...row, hash: bytesToHex(sha256(bytes.encode(row.text))) });
  }
  check(signal);
  const current = blocks.find(
    (b) => compare(b.range.end.source, at.source) > 0
  );
  return {
    title,
    blocks,
    currentBlockId: current?.id,
    range: blocks.length
      ? {
          start: blocks[0].range.start,
          end: blocks[blocks.length - 1].range.end,
        }
      : undefined,
  };
}

export function createTranslationBatches(
  blocks: readonly Pick<TranslationBlock, 'id' | 'text'>[],
  options?: { maxCharacters?: number; maxBlocks?: number }
) {
  try {
    return batch(blocks, options);
  } catch (error) {
    if (error instanceof RangeError)
      throw new EbookError('corrupted', error.message);
    throw error;
  }
}
