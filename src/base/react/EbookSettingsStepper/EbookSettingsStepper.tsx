import type { LucideIcon } from 'lucide-react';
import { clampEbookSetting, type EbookRange } from '@/base/ebook-reader/ebookSettings';

export function EbookSettingsStepper({
  label,
  value,
  displayValue,
  range,
  decreaseLabel,
  increaseLabel,
  Decrease,
  Increase,
  iconSize,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly displayValue?: string;
  readonly range: EbookRange;
  readonly decreaseLabel: string;
  readonly increaseLabel: string;
  readonly Decrease: LucideIcon;
  readonly Increase: LucideIcon;
  readonly iconSize: number;
  readonly onChange: (value: number) => void;
}) {
  const step = (direction: -1 | 1) =>
    onChange(clampEbookSetting(range, value + direction * range.step, value));
  return (
    <div className="hb-reader-stepper-row">
      <span className="hb-reader-field-label">{label}</span>
      <div className="hb-reader-stepper" role="group" aria-label={label}>
        <button
          type="button"
          className="hb-reader-stepper-btn"
          disabled={value <= range.min}
          aria-label={decreaseLabel}
          title={decreaseLabel}
          onClick={() => step(-1)}
        >
          <Decrease aria-hidden size={iconSize} strokeWidth={1.75} />
        </button>
        {displayValue !== undefined && <output aria-label={label}>{displayValue}</output>}
        <button
          type="button"
          className="hb-reader-stepper-btn"
          disabled={value >= range.max}
          aria-label={increaseLabel}
          title={increaseLabel}
          onClick={() => step(1)}
        >
          <Increase aria-hidden size={iconSize} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
