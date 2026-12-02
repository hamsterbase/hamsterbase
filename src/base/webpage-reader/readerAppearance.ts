export const READER_FONTS = ['sans', 'serif', 'mono'] as const;
export const READER_LINE_HEIGHTS = ['compact', 'comfortable', 'loose'] as const;
export const READER_COLUMN_WIDTHS = ['narrow', 'standard', 'wide'] as const;
export const READER_PAPER_THEMES = ['app', 'sepia', 'night'] as const;
export const READER_FONT_SIZE_LIMITS = {
  desktop: { min: 14, max: 24 },
  mobile: { min: 15, max: 23 },
} as const;

export type ReaderDevice = keyof typeof READER_FONT_SIZE_LIMITS;
export interface ReaderAppearance {
  readonly fontFamily: (typeof READER_FONTS)[number];
  readonly fontSize: number;
  readonly lineHeight: (typeof READER_LINE_HEIGHTS)[number];
  readonly columnWidth: (typeof READER_COLUMN_WIDTHS)[number];
  readonly paperTheme: (typeof READER_PAPER_THEMES)[number];
}

export const DEFAULT_READER_APPEARANCE: ReaderAppearance = {
  fontFamily: 'sans',
  fontSize: 17,
  lineHeight: 'comfortable',
  columnWidth: 'standard',
  paperTheme: 'app',
};

function readChoice<T extends string>(choices: readonly T[], value: unknown, fallback: T): T {
  return choices.find((choice) => choice === value) ?? fallback;
}

/** 本地偏好按字段恢复，缺失或损坏的选项各自回到默认值。 */
export function normalizeReaderAppearance(value: unknown, device: ReaderDevice): ReaderAppearance {
  if (!value || typeof value !== 'object') return DEFAULT_READER_APPEARANCE;
  const fields = value as Record<string, unknown>;
  const defaults = DEFAULT_READER_APPEARANCE;
  const { min, max } = READER_FONT_SIZE_LIMITS[device];
  return {
    fontFamily: readChoice(READER_FONTS, fields.fontFamily, defaults.fontFamily),
    fontSize:
      typeof fields.fontSize === 'number' && Number.isFinite(fields.fontSize)
        ? Math.min(max, Math.max(min, Math.round(fields.fontSize)))
        : defaults.fontSize,
    lineHeight: readChoice(READER_LINE_HEIGHTS, fields.lineHeight, defaults.lineHeight),
    columnWidth: readChoice(READER_COLUMN_WIDTHS, fields.columnWidth, defaults.columnWidth),
    paperTheme: readChoice(READER_PAPER_THEMES, fields.paperTheme, defaults.paperTheme),
  };
}
