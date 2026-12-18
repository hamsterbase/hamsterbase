import {
  AArrowDown,
  AArrowUp,
  FoldHorizontal,
  ListChevronsDownUp,
  ListChevronsUpDown,
  UnfoldHorizontal,
} from 'lucide-react';
import { ReaderPaperThemePicker } from '../ReaderPaperThemePicker/ReaderPaperThemePicker';
import { localize } from '@/base/locales/nls';
import {
  READER_FONT_SIZE_LIMITS,
  READER_LINE_HEIGHTS,
  READER_PAGE_MARGINS,
  type ReaderAppearance,
  type ReaderDevice,
} from '@/base/webpage-reader/readerAppearance';
import './readerAppearanceControls.css';

/** 两端共用阅读外观控件：字号、行高与页面间距使用双图标步进，纸张主题使用成套色卡。 */
export function ReaderAppearanceControls({
  device,
  value,
  onChange,
}: {
  readonly device: ReaderDevice;
  readonly value: ReaderAppearance;
  readonly onChange: (change: Partial<ReaderAppearance>) => void;
}) {
  const { min, max } = READER_FONT_SIZE_LIMITS[device];
  const lineHeightIndex = READER_LINE_HEIGHTS.indexOf(value.lineHeight);
  const pageMarginIndex = READER_PAGE_MARGINS.indexOf(value.pageMargin);
  const prevLineHeight = READER_LINE_HEIGHTS[lineHeightIndex - 1];
  const nextLineHeight = READER_LINE_HEIGHTS[lineHeightIndex + 1];
  const prevPageMargin = READER_PAGE_MARGINS[pageMarginIndex - 1];
  const nextPageMargin = READER_PAGE_MARGINS[pageMarginIndex + 1];
  const iconSize = device === 'mobile' ? 18 : 16;

  const steppers = [
    {
      field: 'fontSize',
      label: localize('reader.fontSize'),
      decreaseLabel: localize('reader.decreaseFontSize'),
      increaseLabel: localize('reader.increaseFontSize'),
      DecreaseIcon: AArrowDown,
      IncreaseIcon: AArrowUp,
      canDecrease: value.fontSize > min,
      canIncrease: value.fontSize < max,
      onDecrease: () => onChange({ fontSize: value.fontSize - 1 }),
      onIncrease: () => onChange({ fontSize: value.fontSize + 1 }),
    },
    {
      field: 'lineHeight',
      label: localize('reader.lineHeight'),
      decreaseLabel: localize('reader.decreaseLineHeight'),
      increaseLabel: localize('reader.increaseLineHeight'),
      DecreaseIcon: ListChevronsDownUp,
      IncreaseIcon: ListChevronsUpDown,
      canDecrease: prevLineHeight !== undefined,
      canIncrease: nextLineHeight !== undefined,
      onDecrease: () => prevLineHeight && onChange({ lineHeight: prevLineHeight }),
      onIncrease: () => nextLineHeight && onChange({ lineHeight: nextLineHeight }),
    },
    {
      field: 'pageMargin',
      label: localize('reader.pageMargin'),
      decreaseLabel: localize('reader.decreasePageMargin'),
      increaseLabel: localize('reader.increasePageMargin'),
      DecreaseIcon: UnfoldHorizontal,
      IncreaseIcon: FoldHorizontal,
      canDecrease: prevPageMargin !== undefined,
      canIncrease: nextPageMargin !== undefined,
      onDecrease: () => prevPageMargin && onChange({ pageMargin: prevPageMargin }),
      onIncrease: () => nextPageMargin && onChange({ pageMargin: nextPageMargin }),
    },
  ] as const;

  return (
    <div className="hb-reader-appearance-fields" data-device={device}>
      {steppers.map(
        ({
          field,
          label,
          decreaseLabel,
          increaseLabel,
          DecreaseIcon,
          IncreaseIcon,
          canDecrease,
          canIncrease,
          onDecrease,
          onIncrease,
        }) => (
          <div key={field} className="hb-reader-stepper-row" data-field={field}>
            <span className="hb-reader-field-label">{label}</span>
            <div className="hb-reader-stepper" role="group" aria-label={label}>
              <button
                type="button"
                className="hb-reader-stepper-btn"
                disabled={!canDecrease}
                title={decreaseLabel}
                aria-label={decreaseLabel}
                onClick={onDecrease}
              >
                <DecreaseIcon aria-hidden size={iconSize} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="hb-reader-stepper-btn"
                disabled={!canIncrease}
                title={increaseLabel}
                aria-label={increaseLabel}
                onClick={onIncrease}
              >
                <IncreaseIcon aria-hidden size={iconSize} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        ),
      )}
      <ReaderPaperThemePicker
        device={device}
        theme={value.paperTheme}
        onChange={(paperTheme) => onChange({ paperTheme })}
      />
    </div>
  );
}
