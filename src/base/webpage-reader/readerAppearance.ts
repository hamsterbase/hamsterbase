import type { BrowserTheme } from '@/base/browser/browserPreferences';

export const READER_LINE_HEIGHTS = ['tight', 'compact', 'comfortable', 'loose', 'relaxed'] as const;
export const READER_PAGE_MARGINS = ['xsmall', 'small', 'medium', 'large', 'xlarge'] as const;
export const READER_PAPER_THEMES = [
  'app',
  'paper',
  'quiet',
  'sepia',
  'green',
  'calm',
  'night',
  'black',
] as const;
export const READER_FONT_SIZE_LIMITS = {
  desktop: { min: 14, max: 24 },
  mobile: { min: 15, max: 23 },
} as const;

export type ReaderDevice = keyof typeof READER_FONT_SIZE_LIMITS;
export type ReaderLineHeight = (typeof READER_LINE_HEIGHTS)[number];
export type ReaderPageMargin = (typeof READER_PAGE_MARGINS)[number];
export type ReaderPaperTheme = (typeof READER_PAPER_THEMES)[number];

export interface ReaderAppearance {
  readonly fontSize: number;
  readonly lineHeight: ReaderLineHeight;
  readonly pageMargin: ReaderPageMargin;
  readonly paperTheme: ReaderPaperTheme;
}

export const DEFAULT_READER_APPEARANCE: ReaderAppearance = {
  fontSize: 17,
  lineHeight: 'comfortable',
  pageMargin: 'medium',
  paperTheme: 'app',
};

const darkPaperThemes = new Set<ReaderPaperTheme>(['night', 'black']);

/** 计算阅读器纸张主题对应的深浅底色；跟随应用时沿用应用主题。 */
export function resolveReaderPaperTheme(
  paperTheme: ReaderPaperTheme,
  appTheme: BrowserTheme,
): BrowserTheme {
  return paperTheme === 'app' ? appTheme : darkPaperThemes.has(paperTheme) ? 'dark' : 'light';
}

const legacyColumnWidthToPageMargin: Record<string, ReaderPageMargin> = {
  wide: 'small',
  standard: 'medium',
  narrow: 'large',
};

function readChoice<T extends string>(choices: readonly T[], value: unknown, fallback: T): T {
  return choices.find((choice) => choice === value) ?? fallback;
}

/** 本地偏好按字段恢复，缺失或损坏的选项各自回到默认值，并兼容旧版列宽字段。 */
export function normalizeReaderAppearance(value: unknown, device: ReaderDevice): ReaderAppearance {
  if (!value || typeof value !== 'object') return DEFAULT_READER_APPEARANCE;
  const fields = value as Record<string, unknown>;
  const defaults = DEFAULT_READER_APPEARANCE;
  const { min, max } = READER_FONT_SIZE_LIMITS[device];
  const fallbackMargin =
    typeof fields.columnWidth === 'string'
      ? (legacyColumnWidthToPageMargin[fields.columnWidth] ?? defaults.pageMargin)
      : defaults.pageMargin;
  return {
    fontSize:
      typeof fields.fontSize === 'number' && Number.isFinite(fields.fontSize)
        ? Math.min(max, Math.max(min, Math.round(fields.fontSize)))
        : defaults.fontSize,
    lineHeight: readChoice(READER_LINE_HEIGHTS, fields.lineHeight, defaults.lineHeight),
    pageMargin: readChoice(READER_PAGE_MARGINS, fields.pageMargin, fallbackMargin),
    paperTheme: readChoice(READER_PAPER_THEMES, fields.paperTheme, defaults.paperTheme),
  };
}
