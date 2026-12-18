import { Segmented } from '@hamsterbase-modules/ui-mobile';

const classNames = {
  Root: 'm-segmented',
  Thumb: 'm-segmented-thumb',
  Item: 'm-segmented-item',
  Label: '',
};

export interface MobileSegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface MobileSegmentedProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly MobileSegmentedOption<T>[];
  readonly testId?: string;
  readonly onChange: (value: T) => void;
}

/** 为移动端分段控件提供产品样式和测试定位。 */
export function MobileSegmented<T extends string>({
  label,
  value,
  options,
  testId,
  onChange,
}: MobileSegmentedProps<T>) {
  return (
    <Segmented
      aria-label={label}
      data-testid={testId}
      classNames={classNames}
      items={options.map((option) => ({
        ...option,
        'data-testid': `mobile-segment-${option.value}`,
      }))}
      value={value}
      onChange={onChange}
    />
  );
}
