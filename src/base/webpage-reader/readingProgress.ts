export type ReadingProgressMode = 'snapshot' | 'reader';

/** 跨端与跨模式共用的文本上下文阅读锚点。 */
export interface ReadingProgressAnchor {
  readonly text: string;
  readonly before: string;
  readonly after: string;
  /** 同模式兜底比例（0..1）；跨模式恢复时不使用此比例。 */
  readonly ratio: number;
}

/** 单个网页的阅读书签：保存在独立根 Map 中，按匿名客户端键原子写入，不修改网页 updatedAt。 */
export interface ReadingProgress {
  readonly anchor: ReadingProgressAnchor;
  readonly mode: ReadingProgressMode;
  readonly updatedAt: number;
  readonly sourceId: string;
}

const MAX_TEXT_LENGTH = 96;
const MAX_CONTEXT_LENGTH = 48;
const MAX_SOURCE_ID_LENGTH = 128;

export function parseReadingProgress(raw: unknown): ReadingProgress | undefined {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!isRecord(value) || !isRecord(value.anchor)) return undefined;
  const { text, before, after, ratio } = value.anchor;
  const { mode, updatedAt, sourceId } = value;
  if (
    typeof text !== 'string' ||
    typeof before !== 'string' ||
    typeof after !== 'string' ||
    typeof ratio !== 'number' ||
    !Number.isFinite(ratio) ||
    (mode !== 'snapshot' && mode !== 'reader') ||
    typeof updatedAt !== 'number' ||
    !Number.isFinite(updatedAt) ||
    updatedAt <= 0 ||
    typeof sourceId !== 'string' ||
    sourceId.length === 0 ||
    sourceId.length > MAX_SOURCE_ID_LENGTH
  ) {
    return undefined;
  }
  const normalizedText = text.trim().slice(0, MAX_TEXT_LENGTH);
  const clampedRatio = Math.min(1, Math.max(0, ratio));

  return {
    anchor: {
      text: normalizedText,
      before: before.trim().slice(-MAX_CONTEXT_LENGTH),
      after: after.trim().slice(0, MAX_CONTEXT_LENGTH),
      ratio: Math.round(clampedRatio * 10_000) / 10_000,
    },
    mode,
    updatedAt: Math.trunc(updatedAt),
    sourceId,
  };
}

export function serializeReadingProgress(progress: ReadingProgress): string | undefined {
  const normalized = parseReadingProgress(progress);
  return normalized ? JSON.stringify(normalized) : undefined;
}

export function sameReadingProgress(
  left: ReadingProgress | undefined,
  right: ReadingProgress | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.mode === right.mode &&
    left.anchor.text === right.anchor.text &&
    left.anchor.before === right.anchor.before &&
    left.anchor.after === right.anchor.after &&
    Math.abs(left.anchor.ratio - right.anchor.ratio) < 0.005
  );
}

export function shouldRestoreReadingProgress(progress: ReadingProgress | undefined): boolean {
  if (!progress) return false;
  return progress.anchor.text.length >= 4 || progress.anchor.ratio > 0.02;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
