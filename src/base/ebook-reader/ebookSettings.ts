import type { ReaderSettings } from '@hamsterbase-modules/ebook';
import { READER_PAPER_THEMES, type ReaderPaperTheme } from '@/base/webpage-reader/readerAppearance';

export const EBOOK_READING_MODES = ['single', 'double', 'scroll'] as const;
export const EBOOK_PAGE_TURN_ANIMATIONS = ['none', 'slide', 'cover', 'curl'] as const;
export const EBOOK_CHINESE_SCRIPTS = ['original', 'simplified', 'traditional'] as const;
export const EBOOK_PDF_COLOR_MODES = ['paper', 'original', 'dark'] as const;
export const EBOOK_IMAGE_COLOR_MODES = ['paper', 'original', 'dark'] as const;
export const EBOOK_PDF_FITS = ['page', 'width'] as const;

export type EbookReadingMode = (typeof EBOOK_READING_MODES)[number];
export type EbookPageTurnAnimation = (typeof EBOOK_PAGE_TURN_ANIMATIONS)[number];
export type EbookChineseScript = (typeof EBOOK_CHINESE_SCRIPTS)[number];
export type EbookPdfColorMode = (typeof EBOOK_PDF_COLOR_MODES)[number];
export type EbookImageColorMode = (typeof EBOOK_IMAGE_COLOR_MODES)[number];
export type EbookPdfFit = (typeof EBOOK_PDF_FITS)[number];
export type EbookLayoutKind = 'fixed' | 'reflowable' | 'pdf';

export function ebookReaderLayout(metadata: {
  readonly fileType: string;
  readonly layout: string;
}): EbookLayoutKind {
  if (metadata.fileType === 'pdf') return 'pdf';
  return metadata.layout === 'fixed' ? 'fixed' : 'reflowable';
}

/** 仅纸张跟随桌面网页阅读偏好，PDF 单独记住翻页方式与容器宽度。 */
export interface EbookSettings {
  readonly mode: EbookReadingMode;
  readonly pdfMode: EbookReadingMode;
  readonly pageTurnAnimation: EbookPageTurnAnimation;
  readonly chineseScript: EbookChineseScript;
  readonly paperTheme: ReaderPaperTheme;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly letterSpacing: number;
  readonly paragraphSpacing: number;
  readonly imageColorMode: EbookImageColorMode;
  readonly imageContrast: number;
  readonly pdfColorMode: EbookPdfColorMode;
  readonly pdfContrast: number;
  readonly pdfFit: EbookPdfFit;
  readonly containerWidth: number;
  readonly pdfContainerWidth: number;
}

export interface EbookRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export const EBOOK_SETTING_RANGES = {
  fontSize: { min: 12, max: 32, step: 1 },
  lineHeight: { min: 1.2, max: 2.4, step: 0.1 },
  letterSpacing: { min: 0, max: 4, step: 0.5 },
  paragraphSpacing: { min: 0, max: 2, step: 0.2 },
  imageContrast: { min: 1, max: 3, step: 0.2 },
  pdfContrast: { min: 1, max: 3, step: 0.2 },
  containerWidth: { min: 480, max: 1600, step: 40 },
} as const satisfies Record<string, EbookRange>;

export const DEFAULT_EBOOK_SETTINGS: EbookSettings = {
  mode: 'single',
  pdfMode: 'single',
  pageTurnAnimation: 'none',
  chineseScript: 'original',
  paperTheme: 'app',
  fontSize: 18,
  lineHeight: 1.7,
  letterSpacing: 0,
  paragraphSpacing: 0.6,
  imageColorMode: 'original',
  imageContrast: 1,
  pdfColorMode: 'paper',
  pdfContrast: 1,
  pdfFit: 'page',
  containerWidth: 680,
  pdfContainerWidth: 680,
};

export const DEFAULT_MOBILE_EBOOK_SETTINGS: EbookSettings = {
  ...DEFAULT_EBOOK_SETTINGS,
  pageTurnAnimation: 'slide',
};

function readChoice<T extends string>(choices: readonly T[], value: unknown, fallback: T): T {
  return choices.find((choice) => choice === value) ?? fallback;
}

export function clampEbookSetting(range: EbookRange, value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const stepped = Math.round((value - range.min) / range.step) * range.step + range.min;
  return Number(Math.min(range.max, Math.max(range.min, stepped)).toFixed(2));
}

/** 本地偏好按字段恢复，缺失或损坏的选项各自回到默认值。 */
export function normalizeEbookSettings(
  value: unknown,
  defaults = DEFAULT_EBOOK_SETTINGS,
): EbookSettings {
  if (!value || typeof value !== 'object') return defaults;
  const fields = value as Record<string, unknown>;
  const ranges = EBOOK_SETTING_RANGES;
  return {
    mode: readChoice(EBOOK_READING_MODES, fields.mode, defaults.mode),
    pdfMode: readChoice(EBOOK_READING_MODES, fields.pdfMode, defaults.pdfMode),
    pageTurnAnimation: readChoice(
      EBOOK_PAGE_TURN_ANIMATIONS,
      fields.pageTurnAnimation,
      defaults.pageTurnAnimation,
    ),
    chineseScript: readChoice(EBOOK_CHINESE_SCRIPTS, fields.chineseScript, defaults.chineseScript),
    paperTheme: readChoice(READER_PAPER_THEMES, fields.paperTheme, defaults.paperTheme),
    fontSize: clampEbookSetting(ranges.fontSize, fields.fontSize, defaults.fontSize),
    lineHeight: clampEbookSetting(ranges.lineHeight, fields.lineHeight, defaults.lineHeight),
    letterSpacing: clampEbookSetting(
      ranges.letterSpacing,
      fields.letterSpacing,
      defaults.letterSpacing,
    ),
    paragraphSpacing: clampEbookSetting(
      ranges.paragraphSpacing,
      fields.paragraphSpacing,
      defaults.paragraphSpacing,
    ),
    imageColorMode: readChoice(
      EBOOK_IMAGE_COLOR_MODES,
      fields.imageColorMode,
      defaults.imageColorMode,
    ),
    imageContrast: clampEbookSetting(
      ranges.imageContrast,
      fields.imageContrast,
      defaults.imageContrast,
    ),
    pdfColorMode: readChoice(EBOOK_PDF_COLOR_MODES, fields.pdfColorMode, defaults.pdfColorMode),
    pdfContrast: clampEbookSetting(ranges.pdfContrast, fields.pdfContrast, defaults.pdfContrast),
    pdfFit: readChoice(EBOOK_PDF_FITS, fields.pdfFit, defaults.pdfFit),
    containerWidth: clampEbookSetting(
      ranges.containerWidth,
      fields.containerWidth,
      defaults.containerWidth,
    ),
    pdfContainerWidth: clampEbookSetting(
      ranges.containerWidth,
      fields.pdfContainerWidth,
      defaults.pdfContainerWidth,
    ),
  };
}

export function ebookReadingMode(
  settings: EbookSettings,
  layout?: EbookLayoutKind,
): EbookReadingMode {
  return layout === 'pdf' ? settings.pdfMode : settings.mode;
}

export function ebookContainerWidth(settings: EbookSettings, layout?: EbookLayoutKind): number {
  return layout === 'pdf' ? settings.pdfContainerWidth : settings.containerWidth;
}

export function resetEbookSettingsPatch(
  layout?: EbookLayoutKind,
  defaults = DEFAULT_EBOOK_SETTINGS,
): Partial<EbookSettings> {
  if (layout === 'pdf') {
    return {
      pdfMode: defaults.pdfMode,
      pageTurnAnimation: defaults.pageTurnAnimation,
      paperTheme: defaults.paperTheme,
      pdfColorMode: defaults.pdfColorMode,
      pdfContrast: defaults.pdfContrast,
      pdfFit: defaults.pdfFit,
      pdfContainerWidth: defaults.pdfContainerWidth,
    };
  }
  return {
    mode: defaults.mode,
    pageTurnAnimation: defaults.pageTurnAnimation,
    chineseScript: defaults.chineseScript,
    paperTheme: defaults.paperTheme,
    fontSize: defaults.fontSize,
    lineHeight: defaults.lineHeight,
    letterSpacing: defaults.letterSpacing,
    paragraphSpacing: defaults.paragraphSpacing,
    imageColorMode: defaults.imageColorMode,
    imageContrast: defaults.imageContrast,
    containerWidth: defaults.containerWidth,
  };
}

export interface EbookPaperColors {
  readonly background: string;
  readonly color: string;
  readonly dark: boolean;
}

/** 把应用设置转换为 SDK 的完整设置；SDK 省略字段会恢复默认值，因此每次都传完整对象。 */
export function toReaderSettings(
  settings: EbookSettings,
  paper: EbookPaperColors,
  layout?: EbookLayoutKind,
): ReaderSettings {
  const mode = ebookReadingMode(settings, layout);
  const imageColorMode =
    settings.imageColorMode === 'paper' ? (paper.dark ? 'dark' : 'paper') : settings.imageColorMode;
  const pdfColorMode =
    settings.pdfColorMode === 'paper' ? (paper.dark ? 'dark' : 'paper') : settings.pdfColorMode;
  return {
    mode,
    pageTurnAnimation: settings.pageTurnAnimation,
    chineseScript: settings.chineseScript,
    fontSize: settings.fontSize,
    lineHeight: settings.lineHeight,
    letterSpacing: settings.letterSpacing,
    paragraphSpacing: settings.paragraphSpacing,
    padding: 40,
    color: paper.color,
    background: paper.background,
    imageColorMode,
    imageContrast: settings.imageContrast,
    pdf: {
      colorMode: pdfColorMode,
      contrast: settings.pdfContrast,
      fit: layout === 'pdf' && mode === 'scroll' ? 'width' : settings.pdfFit,
    },
  };
}
