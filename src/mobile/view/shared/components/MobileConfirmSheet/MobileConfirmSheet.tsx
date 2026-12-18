import { localize } from '@/base/locales/nls';
import { MobileSheet } from '../MobileSheet/MobileSheet';
import './mobileConfirmSheet.css';

export interface MobileConfirmSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly description?: string;
  readonly confirmLabel: string;
  readonly danger?: boolean;
  readonly busy?: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

/** showModal 按 autofocus 属性选择初始焦点，而 React 的 autoFocus 不写入该属性。 */
function focusOnOpen(button: HTMLButtonElement | null) {
  button?.setAttribute('autofocus', '');
}

/** 居中确认弹窗：操作在上、取消在下，打开时聚焦取消，避免回车误触危险操作。 */
export function MobileConfirmSheet({
  open,
  title,
  description,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: MobileConfirmSheetProps) {
  return (
    <MobileSheet
      open={open}
      placement="center"
      title={title}
      message={description}
      testId="mobile-confirm-sheet"
      closeDisabled={busy}
      onClose={onClose}
    >
      <div className="m-confirm-actions">
        <button
          type="button"
          className={danger ? 'm-button is-danger' : 'm-button is-primary'}
          disabled={busy}
          data-testid="mobile-confirm-accept"
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
        <button
          ref={focusOnOpen}
          type="button"
          className="m-button"
          disabled={busy}
          data-testid="mobile-confirm-cancel"
          onClick={onClose}
        >
          {localize('common.cancel')}
        </button>
      </div>
    </MobileSheet>
  );
}
