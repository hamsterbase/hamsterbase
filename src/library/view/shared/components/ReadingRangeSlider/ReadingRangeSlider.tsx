import { useId, type CSSProperties } from 'react';

export interface ReadingRangeSliderProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly displayValue: string;
  readonly testId?: string;
  readonly onChange: (next: number) => void;
}

/** 详细排版设置中的进度条滑块，实时显示当前数值并支持键盘步进。 */
export function ReadingRangeSlider({
  label,
  value,
  min,
  max,
  step,
  displayValue,
  testId,
  onChange,
}: ReadingRangeSliderProps) {
  const id = useId();
  const span = max - min;
  const pct = span > 0 ? Math.max(0, Math.min(100, ((value - min) / span) * 100)) : 0;
  return (
    <div className="hb-reading-slider">
      <div className="hb-reading-slider-head">
        <label htmlFor={id} className="hb-reading-slider-label">
          {label}
        </label>
        <span className="hb-reading-slider-value">{displayValue}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={displayValue}
        data-testid={testId}
        className="hb-reading-slider-input"
        style={{ '--hb-slider-pct': `${pct}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}
