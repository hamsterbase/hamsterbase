import { useId, type ReactNode } from 'react';
import { localize } from '@/base/locales/nls';
import {
  READER_COLUMN_WIDTHS,
  READER_FONTS,
  READER_FONT_SIZE_LIMITS,
  READER_LINE_HEIGHTS,
  READER_PAPER_THEMES,
  type ReaderAppearance,
  type ReaderDevice,
} from '@/base/webpage-reader/readerAppearance';
import './readerAppearanceControls.css';

const groups = [
  { key: 'fontFamily', choices: READER_FONTS },
  { key: 'lineHeight', choices: READER_LINE_HEIGHTS },
  { key: 'columnWidth', choices: READER_COLUMN_WIDTHS },
  { key: 'paperTheme', choices: READER_PAPER_THEMES },
] as const;
type Choice = ReaderAppearance[(typeof groups)[number]['key']];

interface ChoiceControl {
  readonly label: string;
  readonly value: Choice;
  readonly options: readonly { value: Choice; label: string }[];
  readonly onChange: (value: Choice) => void;
}

/** 两端共用阅读选项及字号范围，由宿主提供适合鼠标或触屏的分段控件。 */
export function ReaderAppearanceControls({
  device,
  value,
  onChange,
  renderChoices,
}: {
  readonly device: ReaderDevice;
  readonly value: ReaderAppearance;
  readonly onChange: (change: Partial<ReaderAppearance>) => void;
  readonly renderChoices: (control: ChoiceControl) => ReactNode;
}) {
  const sizeId = useId();
  const { min, max } = READER_FONT_SIZE_LIMITS[device];
  return (
    <div className="hb-reader-appearance-fields">
      <div className="hb-reader-appearance-field">
        <div className="hb-reader-size-label">
          <label htmlFor={sizeId}>{localize('reader.fontSize')}</label>
          <output htmlFor={sizeId}>{value.fontSize} px</output>
        </div>
        <input
          id={sizeId}
          type="range"
          min={min}
          max={max}
          step={1}
          value={value.fontSize}
          aria-valuetext={`${value.fontSize} px`}
          onChange={(event) => onChange({ fontSize: event.currentTarget.valueAsNumber })}
        />
      </div>
      {groups.map(({ key, choices }) => {
        const label = localize(`reader.${key}`);
        return (
          <div key={key} className="hb-reader-appearance-field" data-field={key}>
            <span>{label}</span>
            {renderChoices({
              label,
              value: value[key],
              options: choices.map((choice) => ({
                value: choice,
                label: localize(`reader.${choice}`),
              })),
              onChange: (choice) => onChange({ [key]: choice }),
            })}
          </div>
        );
      })}
    </div>
  );
}
