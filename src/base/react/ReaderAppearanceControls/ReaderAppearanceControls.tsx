import {
  AArrowDown,
  AArrowUp,
  FoldHorizontal,
  ListChevronsDownUp,
  ListChevronsUpDown,
  SunMoon,
  UnfoldHorizontal,
} from 'lucide-react';
import { useRef, type KeyboardEvent } from 'react';
import { localize } from '@/base/locales/nls';
import {
  READER_FONT_SIZE_LIMITS,
  READER_LINE_HEIGHTS,
  READER_PAGE_MARGINS,
  READER_PAPER_THEMES,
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
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { min, max } = READER_FONT_SIZE_LIMITS[device];
  const lineHeightIndex = READER_LINE_HEIGHTS.indexOf(value.lineHeight);
  const pageMarginIndex = READER_PAGE_MARGINS.indexOf(value.pageMargin);
  const prevLineHeight = READER_LINE_HEIGHTS[lineHeightIndex - 1];
  const nextLineHeight = READER_LINE_HEIGHTS[lineHeightIndex + 1];
  const prevPageMargin = READER_PAGE_MARGINS[pageMarginIndex - 1];
  const nextPageMargin = READER_PAGE_MARGINS[pageMarginIndex + 1];
  const iconSize = device === 'mobile' ? 18 : 16;
  const themeLabel = localize('reader.paperTheme');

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

  const handleThemeKeyDown = (event: KeyboardEvent<HTMLDivElement>, currentIndex: number) => {
    const total = READER_PAPER_THEMES.length;
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % total;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = total - 1;
    }
    const nextTheme = READER_PAPER_THEMES[nextIndex];
    if (!nextTheme) return;
    event.preventDefault();
    onChange({ paperTheme: nextTheme });
    tabRefs.current[nextIndex]?.focus();
  };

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
      <div className="hb-reader-theme-section" data-field="paperTheme">
        <span className="hb-reader-field-label">{themeLabel}</span>
        <div
          className="hb-reader-theme-grid"
          role="tablist"
          aria-label={themeLabel}
          onKeyDown={(event) => {
            const currentIndex = READER_PAPER_THEMES.indexOf(value.paperTheme);
            handleThemeKeyDown(event, currentIndex >= 0 ? currentIndex : 0);
          }}
        >
          {READER_PAPER_THEMES.map((theme, index) => {
            const selected = value.paperTheme === theme;
            const optionLabel = localize(`reader.${theme}`);
            return (
              <button
                key={theme}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                aria-label={optionLabel}
                title={optionLabel}
                className="hb-reader-theme-swatch"
                data-reader-theme={theme === 'app' ? undefined : theme}
                data-theme-option={theme}
                onClick={() => onChange({ paperTheme: theme })}
              >
                {theme === 'app' ? (
                  <SunMoon aria-hidden size={iconSize} strokeWidth={1.75} />
                ) : (
                  <span aria-hidden className="hb-reader-theme-sample">
                    Aa
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
