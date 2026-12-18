import type {
  BatchLimits,
  TranslationInput,
  TranslationPart,
} from './interface.js';

export function createTranslationBatches(
  blocks: readonly TranslationInput[],
  { maxCharacters = 4000, maxBlocks = 30 }: BatchLimits = {}
) {
  if (
    ![maxCharacters, maxBlocks].every((n) => Number.isSafeInteger(n) && n > 0)
  )
    throw new RangeError('翻译批次大小无效');
  const batches: TranslationPart[][] = [];
  let batch: TranslationPart[] = [],
    size = 0;
  for (const { id, text } of blocks) {
    if (!text.trim()) continue;
    const chars = Array.from(text);
    const parts: string[] = [];
    for (let start = 0; start < chars.length; ) {
      const limit = Math.min(start + maxCharacters, chars.length);
      let end = limit;
      if (limit < chars.length) {
        while (end > start && !/[。！？.!?]/.test(chars[end - 1])) end--;
        if (end === start) end = limit;
      }
      const part = chars.slice(start, end).join('');
      if (part.trim()) parts.push(part);
      start = end;
    }
    parts.forEach((value, index) => {
      const n = Array.from(value).length;
      if (batch.length >= maxBlocks || size + n > maxCharacters) {
        batch = [];
        size = 0;
      }
      if (!batch.length) batches.push(batch);
      batch.push({ id, text: value, index, count: parts.length });
      size += n;
    });
  }
  return batches;
}
