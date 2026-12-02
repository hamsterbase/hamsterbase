export interface MobileSwitchProps {
  readonly checked: boolean;
  readonly label: string;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly onChange: (checked: boolean) => void;
}

/** 移动端滑动开关。 */
export function MobileSwitch({
  checked,
  label,
  disabled = false,
  testId,
  onChange,
}: MobileSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="m-switch"
      data-testid={testId}
      onClick={() => onChange(!checked)}
    >
      <span className="m-switch-thumb" aria-hidden />
    </button>
  );
}
