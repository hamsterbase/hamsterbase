import { Dialog, Segmented } from '@hamsterbase-modules/ui';
import type { CSSProperties } from 'react';
import {
  EBOOK_CHINESE_SCRIPTS,
  EBOOK_IMAGE_COLOR_MODES,
  EBOOK_PAGE_TURN_ANIMATIONS,
  EBOOK_PDF_COLOR_MODES,
  EBOOK_PDF_FITS,
  EBOOK_SETTING_RANGES,
  ebookContainerWidth,
  ebookReadingMode,
  type EbookLayoutKind,
  type EbookSettings,
} from '@/base/ebook-reader/ebookSettings';
import { getCurrentLocale } from '@/base/locales/common/locale';
import { localize } from '@/base/locales/nls';
import { EbookSettingsSegment } from '@/base/react/EbookSettingsSegment/EbookSettingsSegment';
import {
  READER_FONT_SIZE_LIMITS,
  READER_LINE_HEIGHTS,
  resolveReaderPaperTheme,
  type ReaderAppearance,
  type ReaderLineHeight,
  type ReaderPageMargin,
  type ReaderPaperTheme,
} from '@/base/webpage-reader/readerAppearance';
import type { BrowserTheme } from '@/base/browser/browserPreferences';
import { ReadingRangeSlider } from '../ReadingRangeSlider/ReadingRangeSlider';
import '../ReadingAppearancePopover/readingAppearance.css';

const WEBPAGE_LINE_HEIGHT_VALUES: Record<ReaderLineHeight, number> = {
  tight: 1.4,
  compact: 1.55,
  comfortable: 1.75,
  loose: 1.95,
  relaxed: 2.1,
};

/** 网页页面宽度从窄到宽排列，与电子书「左窄右宽」完全一致。 */
const WEBPAGE_WIDTH_ORDER: readonly ReaderPageMargin[] = [
  'xlarge',
  'large',
  'medium',
  'small',
  'xsmall',
];

const WEBPAGE_WIDTH_PX: Record<ReaderPageMargin, number> = {
  xlarge: 560,
  large: 620,
  medium: 680,
  small: 780,
  xsmall: 860,
};

export type ReadingCustomizeDialogProps =
  | {
      readonly media: 'webpage';
      readonly open: boolean;
      readonly appTheme: BrowserTheme;
      readonly value: ReaderAppearance;
      readonly onChange: (change: Partial<ReaderAppearance>) => void;
      readonly onReset: () => void;
      readonly onClose: () => void;
    }
  | {
      readonly media: 'ebook';
      readonly layout: EbookLayoutKind;
      readonly open: boolean;
      readonly appTheme: BrowserTheme;
      readonly value: EbookSettings;
      readonly onChange: (change: Partial<EbookSettings>) => void;
      readonly onReset: () => void;
      readonly onClose: () => void;
    };

function previewImageStyle(
  mode: EbookSettings['imageColorMode'],
  contrast: number,
  darkPaper: boolean,
): CSSProperties {
  const effective = mode === 'paper' ? (darkPaper ? 'dark' : 'paper') : mode;
  const filters: string[] = [];
  if (effective === 'dark') filters.push('brightness(0.78) saturate(0.9)');
  if (contrast !== 1) filters.push(`contrast(${contrast})`);
  return {
    filter: filters.length > 0 ? filters.join(' ') : undefined,
    mixBlendMode: effective === 'paper' && !darkPaper ? 'multiply' : undefined,
  };
}

function previewPdfStyle(
  mode: EbookSettings['pdfColorMode'],
  contrast: number,
  darkPaper: boolean,
): CSSProperties {
  const effective = mode === 'paper' ? (darkPaper ? 'dark' : 'paper') : mode;
  const filters: string[] = [];
  if (effective === 'dark') filters.push('invert(0.88) hue-rotate(180deg) brightness(0.92)');
  if (contrast !== 1) filters.push(`contrast(${contrast})`);
  return {
    filter: filters.length > 0 ? filters.join(' ') : undefined,
    mixBlendMode: effective === 'paper' && !darkPaper ? 'multiply' : undefined,
  };
}

const SAMPLE_ILLUSTRATION_URL = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg viewBox="0 0 120 92" xmlns="http://www.w3.org/2000/svg"><rect width="120" height="92" fill="#f7f4ec"/><circle cx="88" cy="24" r="11" fill="#e2a856" opacity="0.88"/><path d="M0 64 Q30 42 58 58 T120 52 L120 92 L0 92 Z" fill="#5e8a7e" opacity="0.85"/><path d="M0 74 Q36 58 76 70 T120 66 L120 92 L0 92 Z" fill="#2d4c54" opacity="0.9"/><path d="M22 72 L36 62 L52 72 Z" fill="#c96b43"/><line x1="36" y1="62" x2="36" y2="54" stroke="#2a2d2b" stroke-width="1.5"/></svg>',
)}`;

/** 网页、EPUB 与 PDF 共用的「自定义阅读排版」大弹窗：顶部实时预览 + 下方两栏滑块与分段控件。 */
export function ReadingCustomizeDialog(props: ReadingCustomizeDialogProps) {
  const { open, appTheme, onReset, onClose } = props;
  const locale = getCurrentLocale();
  const isZh = locale === 'zh-CN';
  const paperTheme: ReaderPaperTheme = props.value.paperTheme;
  const resolvedTheme = resolveReaderPaperTheme(paperTheme, appTheme);
  const darkPaper = resolvedTheme === 'dark';
  const isPdf = props.media === 'ebook' && props.layout === 'pdf';
  const isReflowableEbook = props.media === 'ebook' && props.layout === 'reflowable';

  const previewStage = (() => {
    if (props.media === 'webpage') {
      const lh = WEBPAGE_LINE_HEIGHT_VALUES[props.value.lineHeight];
      const widthIndex = Math.max(0, WEBPAGE_WIDTH_ORDER.indexOf(props.value.pageMargin));
      const previewWidthPct = 76 + widthIndex * 6;
      return (
        <div
          className="hb-reading-dialog-preview"
          lang={locale}
          data-media="webpage"
          data-reader-theme={paperTheme === 'app' ? undefined : paperTheme}
          data-testid="reading-customize-preview"
        >
          <div style={{ maxWidth: `${previewWidthPct}%`, margin: '0 auto' }}>
            <div className="hb-reading-preview-header">
              <h3 className="hb-reading-preview-heading">{localize('reader.exampleTitle')}</h3>
              <span className="hb-reading-preview-badge">{localize('reader.livePreview')}</span>
            </div>
            <div
              className="hb-reading-preview-text"
              style={{ fontSize: props.value.fontSize, lineHeight: lh }}
            >
              <p style={{ margin: '0 0 8px' }}>{localize('reader.exampleLead')}</p>
              <blockquote className="hb-reading-preview-quote">
                {localize('reader.exampleBody')}
              </blockquote>
            </div>
          </div>
          <div aria-hidden className="hb-reading-dialog-preview-fade" />
        </div>
      );
    }

    if (isPdf) {
      const widthRatio =
        (props.value.pdfContainerWidth - EBOOK_SETTING_RANGES.containerWidth.min) /
        (EBOOK_SETTING_RANGES.containerWidth.max - EBOOK_SETTING_RANGES.containerWidth.min);
      const sheetScale = Number((0.8 + widthRatio * 0.28).toFixed(3));
      const sheetStyle: CSSProperties = {
        ...previewPdfStyle(props.value.pdfColorMode, props.value.pdfContrast, darkPaper),
        transform: 'scale(' + sheetScale + ')',
      };
      return (
        <div
          className="hb-reading-dialog-preview"
          data-media="pdf"
          data-reader-theme={paperTheme === 'app' ? undefined : paperTheme}
          data-testid="reading-customize-preview"
        >
          <div className="hb-reading-pdf-preview">
            <span
              className="hb-reading-preview-badge"
              style={{ position: 'absolute', top: -6, right: 0 }}
            >
              {localize('reader.livePreview')}
            </span>
            <div aria-hidden className="hb-reading-pdf-sheet" style={sheetStyle}>
              <div className="h-1.5 w-2/3 rounded-sm bg-[#33414c]" />
              <div className="hb-reading-pdf-lines" />
              <img
                alt=""
                className="h-12 w-full rounded-sm object-cover"
                src={SAMPLE_ILLUSTRATION_URL}
              />
              <div className="hb-reading-pdf-lines" />
            </div>
          </div>
        </div>
      );
    }

    const traditional = isZh && props.value.chineseScript === 'traditional';
    const widthRatio =
      (props.value.containerWidth - EBOOK_SETTING_RANGES.containerWidth.min) /
      (EBOOK_SETTING_RANGES.containerWidth.max - EBOOK_SETTING_RANGES.containerWidth.min);
    const textWidth = 68 + widthRatio * 32;
    const pStyle: CSSProperties = {
      margin: `0 0 ${props.value.paragraphSpacing}em`,
      fontSize: props.value.fontSize,
      lineHeight: props.value.lineHeight,
      letterSpacing: `${props.value.letterSpacing}px`,
      textIndent: isZh ? '2em' : locale === 'ja-JP' ? '1em' : undefined,
    };
    return (
      <div
        className="hb-reading-dialog-preview"
        lang={traditional ? 'zh-Hant' : locale}
        data-media="epub"
        data-reader-theme={paperTheme === 'app' ? undefined : paperTheme}
        data-testid="reading-customize-preview"
      >
        <div className="hb-reading-preview-columns">
          <div className="hb-reading-preview-text" style={{ width: `${textWidth}%` }}>
            <div className="hb-reading-preview-header">
              <h3 className="hb-reading-preview-heading">{localize('ebook.previewTitle')}</h3>
              <span className="hb-reading-preview-badge">{localize('reader.livePreview')}</span>
            </div>
            <p style={pStyle}>
              {traditional
                ? '到河邊的時候，渡船還沒來。風從蘆葦深處吹出來，帶著潮濕的泥土氣息，石階上留著幾行細小的爪印。'
                : localize('ebook.previewFirst')}
            </p>
            <p style={{ ...pStyle, marginBottom: 0 }}>
              {traditional
                ? '天剛亮，河的兩岸像兩張洇了水的紙。對岸先是亮起一盞燈，隨後才看得清屋頂和炊煙。'
                : localize('ebook.previewSecond')}
            </p>
          </div>
          {isReflowableEbook ? (
            <div className="hb-reading-preview-illust-wrap">
              <img
                src={SAMPLE_ILLUSTRATION_URL}
                alt=""
                aria-hidden
                className="hb-reading-preview-illust"
                style={previewImageStyle(
                  props.value.imageColorMode,
                  props.value.imageContrast,
                  darkPaper,
                )}
              />
              <span className="hb-reading-preview-caption">
                {localize('reader.previewImageLabel')}
              </span>
            </div>
          ) : null}
        </div>
        <div aria-hidden className="hb-reading-dialog-preview-fade" />
      </div>
    );
  })();

  const controls = (() => {
    if (props.media === 'webpage') {
      const fontLimits = READER_FONT_SIZE_LIMITS.desktop;
      const lineHeightIndex = Math.max(0, READER_LINE_HEIGHTS.indexOf(props.value.lineHeight));
      const widthIndex = Math.max(0, WEBPAGE_WIDTH_ORDER.indexOf(props.value.pageMargin));
      return (
        <div className="hb-reading-dialog-grid">
          <div className="hb-reading-dialog-col">
            <h4 className="hb-reading-dialog-section-title">
              {localize('reader.sectionTypography')}
            </h4>
            <ReadingRangeSlider
              label={localize('reader.fontSize')}
              value={props.value.fontSize}
              min={fontLimits.min}
              max={fontLimits.max}
              step={1}
              displayValue={`${props.value.fontSize}px`}
              testId="reading-slider-font-size"
              onChange={(fontSize) => props.onChange({ fontSize })}
            />
            <ReadingRangeSlider
              label={localize('reader.lineHeight')}
              value={lineHeightIndex}
              min={0}
              max={READER_LINE_HEIGHTS.length - 1}
              step={1}
              displayValue={String(WEBPAGE_LINE_HEIGHT_VALUES[props.value.lineHeight])}
              testId="reading-slider-line-height"
              onChange={(index) => {
                const next = READER_LINE_HEIGHTS[index];
                if (next) props.onChange({ lineHeight: next });
              }}
            />
          </div>
          <div className="hb-reading-dialog-col">
            <h4 className="hb-reading-dialog-section-title">{localize('reader.sectionWidth')}</h4>
            <ReadingRangeSlider
              label={localize('ebook.containerWidth')}
              value={widthIndex}
              min={0}
              max={WEBPAGE_WIDTH_ORDER.length - 1}
              step={1}
              displayValue={`${WEBPAGE_WIDTH_PX[props.value.pageMargin]}px`}
              testId="reading-slider-page-width"
              onChange={(index) => {
                const next = WEBPAGE_WIDTH_ORDER[index];
                if (next) props.onChange({ pageMargin: next });
              }}
            />
          </div>
        </div>
      );
    }

    const ranges = EBOOK_SETTING_RANGES;
    const readingMode = ebookReadingMode(props.value, props.layout);
    const width = ebookContainerWidth(props.value, props.layout);

    if (isPdf) {
      return (
        <div className="hb-reading-dialog-grid">
          <div className="hb-reading-dialog-col">
            <h4 className="hb-reading-dialog-section-title">
              {localize('reader.sectionPdfLayout')}
            </h4>
            <ReadingRangeSlider
              label={localize('ebook.containerWidth')}
              value={width}
              min={ranges.containerWidth.min}
              max={ranges.containerWidth.max}
              step={ranges.containerWidth.step}
              displayValue={`${width}px`}
              testId="reading-slider-page-width"
              onChange={(pdfContainerWidth) => props.onChange({ pdfContainerWidth })}
            />
            {readingMode !== 'scroll' ? (
              <>
                <EbookSettingsSegment
                  label={localize('ebook.pdfFit')}
                  choices={EBOOK_PDF_FITS}
                  value={props.value.pdfFit}
                  optionLabel={(fit) => localize(`ebook.pdfFit.${fit}`)}
                  onChange={(pdfFit) => props.onChange({ pdfFit })}
                  Segmented={Segmented}
                />
                <EbookSettingsSegment
                  label={localize('ebook.animation')}
                  choices={EBOOK_PAGE_TURN_ANIMATIONS}
                  value={props.value.pageTurnAnimation}
                  optionLabel={(animation) => localize(`ebook.animation.${animation}`)}
                  onChange={(pageTurnAnimation) => props.onChange({ pageTurnAnimation })}
                  Segmented={Segmented}
                />
              </>
            ) : null}
          </div>
          <div className="hb-reading-dialog-col">
            <h4 className="hb-reading-dialog-section-title">
              {localize('reader.sectionPdfColor')}
            </h4>
            <EbookSettingsSegment
              label={localize('ebook.pdfColorMode')}
              choices={EBOOK_PDF_COLOR_MODES}
              value={props.value.pdfColorMode}
              optionLabel={(mode) => localize(`ebook.pdfColorMode.${mode}`)}
              onChange={(pdfColorMode) => props.onChange({ pdfColorMode })}
              Segmented={Segmented}
            />
            <ReadingRangeSlider
              label={localize('ebook.pdfContrast')}
              value={props.value.pdfContrast}
              min={ranges.pdfContrast.min}
              max={ranges.pdfContrast.max}
              step={ranges.pdfContrast.step}
              displayValue={`${Math.round(props.value.pdfContrast * 100)}%`}
              testId="reading-slider-pdf-contrast"
              onChange={(pdfContrast) => props.onChange({ pdfContrast })}
            />
          </div>
        </div>
      );
    }

    return (
      <div className="hb-reading-dialog-grid">
        <div className="hb-reading-dialog-col">
          <h4 className="hb-reading-dialog-section-title">{localize('reader.sectionLayout')}</h4>
          {isReflowableEbook ? (
            <>
              <ReadingRangeSlider
                label={localize('reader.fontSize')}
                value={props.value.fontSize}
                min={ranges.fontSize.min}
                max={ranges.fontSize.max}
                step={ranges.fontSize.step}
                displayValue={`${props.value.fontSize}px`}
                testId="reading-slider-font-size"
                onChange={(fontSize) => props.onChange({ fontSize })}
              />
              <ReadingRangeSlider
                label={localize('reader.lineHeight')}
                value={props.value.lineHeight}
                min={ranges.lineHeight.min}
                max={ranges.lineHeight.max}
                step={ranges.lineHeight.step}
                displayValue={props.value.lineHeight.toFixed(1)}
                testId="reading-slider-line-height"
                onChange={(lineHeight) => props.onChange({ lineHeight })}
              />
            </>
          ) : null}
          <ReadingRangeSlider
            label={localize('ebook.containerWidth')}
            value={width}
            min={ranges.containerWidth.min}
            max={ranges.containerWidth.max}
            step={ranges.containerWidth.step}
            displayValue={`${width}px`}
            testId="reading-slider-page-width"
            onChange={(containerWidth) => props.onChange({ containerWidth })}
          />
          {isReflowableEbook ? (
            <>
              <ReadingRangeSlider
                label={localize('ebook.letterSpacing')}
                value={props.value.letterSpacing}
                min={ranges.letterSpacing.min}
                max={ranges.letterSpacing.max}
                step={ranges.letterSpacing.step}
                displayValue={`${props.value.letterSpacing}px`}
                testId="reading-slider-letter-spacing"
                onChange={(letterSpacing) => props.onChange({ letterSpacing })}
              />
              <ReadingRangeSlider
                label={localize('ebook.paragraphSpacing')}
                value={props.value.paragraphSpacing}
                min={ranges.paragraphSpacing.min}
                max={ranges.paragraphSpacing.max}
                step={ranges.paragraphSpacing.step}
                displayValue={`${props.value.paragraphSpacing.toFixed(1)}em`}
                testId="reading-slider-paragraph-spacing"
                onChange={(paragraphSpacing) => props.onChange({ paragraphSpacing })}
              />
            </>
          ) : null}
        </div>
        <div className="hb-reading-dialog-col">
          <h4 className="hb-reading-dialog-section-title">
            {localize('reader.sectionReadingAndImages')}
          </h4>
          {readingMode !== 'scroll' ? (
            <EbookSettingsSegment
              label={localize('ebook.animation')}
              choices={EBOOK_PAGE_TURN_ANIMATIONS}
              value={props.value.pageTurnAnimation}
              optionLabel={(animation) => localize(`ebook.animation.${animation}`)}
              onChange={(pageTurnAnimation) => props.onChange({ pageTurnAnimation })}
              Segmented={Segmented}
            />
          ) : null}
          {isReflowableEbook && isZh ? (
            <EbookSettingsSegment
              label={localize('ebook.chineseScript')}
              choices={EBOOK_CHINESE_SCRIPTS}
              value={props.value.chineseScript}
              optionLabel={(script) => localize(`ebook.chineseScript.${script}`)}
              onChange={(chineseScript) => props.onChange({ chineseScript })}
              Segmented={Segmented}
            />
          ) : null}
          {isReflowableEbook ? (
            <>
              <EbookSettingsSegment
                label={localize('ebook.imageColorMode')}
                choices={EBOOK_IMAGE_COLOR_MODES}
                value={props.value.imageColorMode}
                optionLabel={(mode) => localize(`ebook.imageColorMode.${mode}`)}
                onChange={(imageColorMode) => props.onChange({ imageColorMode })}
                Segmented={Segmented}
              />
              <ReadingRangeSlider
                label={localize('ebook.imageContrast')}
                value={props.value.imageContrast}
                min={ranges.imageContrast.min}
                max={ranges.imageContrast.max}
                step={ranges.imageContrast.step}
                displayValue={`${Math.round(props.value.imageContrast * 100)}%`}
                testId="reading-slider-image-contrast"
                onChange={(imageContrast) => props.onChange({ imageContrast })}
              />
            </>
          ) : null}
        </div>
      </div>
    );
  })();

  return (
    <Dialog
      open={open}
      width={640}
      dividers
      closeLabel={localize('common.close')}
      data-testid="reading-customize-dialog"
      onClose={onClose}
      title={
        <span className="hb-reading-dialog-title-row">
          <span>{localize('reader.customizeTitle')}</span>
          <button type="button" className="hb-reading-reset-btn" onClick={onReset}>
            {localize('ebook.resetSettings')}
          </button>
        </span>
      }
    >
      {previewStage}
      {controls}
    </Dialog>
  );
}
