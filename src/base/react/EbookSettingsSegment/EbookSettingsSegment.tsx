import type { ReactNode } from 'react';

export interface EbookSegmentedProps {
  readonly 'aria-label': string;
  readonly value: string;
  readonly items: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (value: string) => void;
}

/** 带标题的分段选择，分段控件由宿主传入。 */
export function EbookSettingsSegment<T extends string>({
  label,
  choices,
  value,
  optionLabel,
  onChange,
  Segmented,
}: {
  readonly label: string;
  readonly choices: readonly T[];
  readonly value: T;
  readonly optionLabel: (choice: T) => string;
  readonly onChange: (choice: T) => void;
  readonly Segmented: (props: EbookSegmentedProps) => ReactNode;
}) {
  return (
    <div className="hb-ebook-field" data-option-count={choices.length}>
      <span className="hb-reader-field-label">{label}</span>
      <Segmented
        aria-label={label}
        value={value}
        items={choices.map((choice) => ({ value: choice, label: optionLabel(choice) }))}
        onChange={(next) => onChange(choices.find((choice) => choice === next) ?? value)}
      />
    </div>
  );
}
