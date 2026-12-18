/** 除最后一个 chunk 外，每个 chunk 明文恰好 8 MiB。 */
export const CHUNK_SIZE = 8 * 1024 * 1024;

interface ChunkRange {
  readonly start: number;
  readonly end: number;
}

/**
 * 由总长计算定长分块边界；分块由内容唯一确定。
 * 空 Asset（0 字节）不支持，抛错。
 */
export function chunkRanges(byteLength: number): readonly ChunkRange[] {
  if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
    throw new Error(`invalid byteLength: ${byteLength}`);
  }
  if (byteLength === 0) {
    throw new Error('empty asset is not supported');
  }
  const ranges: ChunkRange[] = [];
  for (let start = 0; start < byteLength; start += CHUNK_SIZE) {
    ranges.push({ start, end: Math.min(start + CHUNK_SIZE, byteLength) });
  }
  return ranges;
}
