import { Check } from 'lucide-react';

export interface MobileCheckboxProps {
  readonly checked: boolean;
  readonly label: string;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly onChange: (checked: boolean) => void;
}

/** 移动端复选框，带扩大触控热区。 */
export function MobileCheckbox({
  checked,
  label,
  disabled = false,
  testId,
  onChange,
}: MobileCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="m-check"
      data-testid={testId}
      onClick={() => onChange(!checked)}
    >
      {checked ? <Check aria-hidden size={13} strokeWidth={2.8} /> : null}
    </button>
  );
}
