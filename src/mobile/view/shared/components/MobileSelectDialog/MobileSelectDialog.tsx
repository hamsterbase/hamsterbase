import { ChevronsUpDown } from 'lucide-react';
import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { openMobileDialog } from '@/mobile/view/shared/utils/openMobileDialog';

export interface MobileSelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface MobileSelectDialogProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly MobileSelectOption<T>[];
  readonly variant?: 'button' | 'sheet-row';
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly dialogTestId?: string;
  readonly onChange: (value: T) => void;
}

/** 上下双三角选择触发器 + 无标题居中单选弹窗。 */
export function MobileSelectDialog<T extends string>({
  label,
  value,
  options,
  variant = 'button',
  disabled = false,
  testId,
  dialogTestId,
  onChange,
}: MobileSelectDialogProps<T>) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const activeOption = options.find((item) => item.value === value) ?? options[0];

  return (
    <>
      {variant === 'sheet-row' ? (
        <button
          type="button"
          className="m-sheet-action"
          disabled={disabled}
          aria-haspopup="dialog"
          data-testid={testId}
          onClick={() => openMobileDialog(dialogRef.current)}
        >
          <span>{label}</span>
          <span className="m-sheet-value">
            <span>{activeOption?.label ?? ''}</span>
            <ChevronsUpDown aria-hidden size={14} strokeWidth={1.8} className="m-sheet-chevrons" />
          </span>
        </button>
      ) : (
        <button
          type="button"
          className="m-select"
          disabled={disabled}
          aria-label={label}
          aria-haspopup="dialog"
          data-testid={testId}
          onClick={() => openMobileDialog(dialogRef.current)}
        >
          <span className="m-select-label">{activeOption?.label ?? ''}</span>
          <ChevronsUpDown aria-hidden size={13} strokeWidth={1.9} className="m-select-icon" />
        </button>
      )}
      {createPortal(
        <dialog
          ref={dialogRef}
          className="m-ref-dialog"
          aria-label={label}
          data-testid={dialogTestId}
          onCancel={(event) => {
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            if (event.target !== event.currentTarget) return;
            const rect = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < rect.left ||
              event.clientX > rect.right ||
              event.clientY < rect.top ||
              event.clientY > rect.bottom
            ) {
              event.currentTarget.close();
            }
          }}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className="m-ref-option"
              aria-pressed={option.value === value}
              onClick={() => {
                dialogRef.current?.close();
                if (option.value !== value) onChange(option.value);
              }}
            >
              <span>{option.label}</span>
            </button>
          ))}
        </dialog>,
        document.body,
      )}
    </>
  );
}
