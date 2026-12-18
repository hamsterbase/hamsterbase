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

/** 居中确认弹窗：操作在上、取消在下。打开时不聚焦任何按钮，避免回车误触危险操作。 */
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
